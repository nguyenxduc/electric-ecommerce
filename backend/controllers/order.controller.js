import { randomInt } from "node:crypto";
import { prisma } from "../lib/db.js";
import { availablePaymentMethods } from "../services/paymentMethod.service.js";
import { emailBuyer } from "../lib/mailer.js";
import { writeAuditLog } from "../services/audit.service.js";
import { notifyUser } from "../lib/notify.js";
import { ROLES } from "../constants/roles.js";
import {
  SHOP_STATUS,
  ORDER_STATUS,
  ORDER_STATUS_FLOW,
  FINAL_ORDER_STATUSES,
  BUYER_CANCELLABLE_STATUSES,
  CARRIER_ORDER_STATUSES,
  REFUND_STATUS,
  PAYMENT_METHODS,
} from "../constants/status.js";
import { getSettingNumber } from "../lib/settings.js";
import { INCOME_SUM, getCommissionRate, platformFee, shopGross } from "../services/finance.service.js";
import {
  actorFromReq,
  cancelInTx,
  logRefundOwed,
  transitionOrderStatus,
} from "../services/orderLifecycle.service.js";
import { validateReceiver } from "../services/address.service.js";
import { returnUntil } from "../services/return.service.js";
import { BANK_TRANSFER_PREFIX } from "../services/refund.service.js";
import { normalizeShippingAddress, quoteShippingForGroups } from "../services/shipping/index.js";
import {
  assessCheckoutRisk,
  recordCheckoutRisk,
} from "../services/fraud.service.js";

// Quy tac tinh tien nam o services/pricing.service.js. Controller nay chi con
// lo phan doc du lieu, kiem tra quyen, ghi don va tra ve HTTP.
import {
  round2,
  TIER_AUTO_DISCOUNT_RATE,
  getTierFromPoints,
  groupItemsByShop,
  computeTierDiscount,
  resolveCheckoutCoupons,
  allocateMerchandise,
  merchandiseTotalAfterDiscounts,
} from "../services/pricing.service.js";
import {
  claimCouponUses,
  countUserCouponUses,
  describeApplied,
  loadCouponsByCode,
  parseCouponCodes,
} from "../services/coupon.service.js";
import { parsePagination } from "../lib/pagination.js";
import { applyOrderListFilters } from "../lib/orderFilters.js";
import { toCsv } from "../lib/csv.js";
import { asyncHandler } from "../middleware/error.middleware.js";
import { effectiveDiscount } from "../lib/productQuery.js";
import { isTxConflict, withTxConflictRetry } from "../lib/transaction.js";
import { stockLockKey, compareStockLockKey } from "../lib/stockLock.js";
import { formatVnd, toDisplayVnd } from "../lib/gatewayAmount.js";

const HTTP_BY_CODE = { NOT_FOUND: 404, INVALID_TRANSITION: 400, CONFLICT: 409, SHIPMENT_ACTIVE: 409 };

// Khoa sap xep cho buoc tru kho trong createOrder - cung thu tu voi hoan kho.
const stockKeyOf = (item) =>
  stockLockKey({
    productId: item.data.product_id,
    variantId: item.data.variant_id,
    color: item.color,
  });

// Yeu cau hoa don cong ty tu checkout: chi giu cac truong chuoi da biet, cat
// do dai - day la du lieu nguoi dung go, se in len hoa don.
const sanitizeInvoiceRequest = (raw) => {
  if (!raw || typeof raw !== "object") return null;
  const out = {};
  for (const key of ["company_name", "tax_code", "address", "email"]) {
    if (typeof raw[key] === "string" && raw[key].trim()) {
      out[key] = raw[key].trim().slice(0, 255);
    }
  }
  return out.company_name && out.tax_code ? out : null;
};

export const createOrder = async (req, res) => {
  try {
    const userId = req.user.id;
    const {
      items,
      shipping_address,
      payment_method,
      // One platform voucher and one per shop; coupon_code = a single voucher
      coupon_codes,
      coupon_code,
      invoice_request,
      expected_total,
    } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: "No order items provided" });
    }
    if (!PAYMENT_METHODS.includes(payment_method)) {
      return res
        .status(400)
        .json({ message: `payment_method must be one of: ${PAYMENT_METHODS.join(", ")}` });
    }
    if (!(await availablePaymentMethods()).includes(payment_method)) {
      return res.status(400).json({
        code: "PAYMENT_METHOD_UNAVAILABLE",
        message: "This payment method is not available right now. Please choose another one.",
      });
    }
    const expectedTotal =
      expected_total == null || expected_total === "" ? null : Number(expected_total);
    if (expectedTotal !== null && !Number.isFinite(expectedTotal)) {
      return res.status(400).json({ message: "expected_total must be a number" });
    }
    const couponCodes = parseCouponCodes(coupon_codes ?? (coupon_code ? [coupon_code] : []));
    if (!couponCodes) {
      return res.status(400).json({ message: "coupon_codes must be a list of voucher codes" });
    }

    let totalAmount = 0;
    // One entry per cart item: { data (OrderItem row), color, shopId }
    const preparedItems = [];
    for (const it of items) {
      // So luong am/le se lam am tien hang va cong nguoc ton kho khi tru kho.
      if (!Number.isInteger(Number(it?.quantity)) || Number(it.quantity) < 1) {
        return res.status(400).json({ message: "Item quantity must be a positive integer" });
      }
      it.quantity = Number(it.quantity);
      // product_id rac nem loi BigInt -> 500; chan o day de tra 400
      if (!/^\d{1,18}$/.test(String(it.product_id))) {
        return res.status(400).json({ message: `Product ${it.product_id} not found` });
      }
      const product = await prisma.product.findFirst({
        where: { id: BigInt(it.product_id), deleted_at: null },
        include: {
          product_colors: true,
          variants: { where: { deleted_at: null } },
          shop: {
            select: {
              id: true,
              name: true,
              status: true,
              owner_id: true,
              shipping_fee_override: true,
              free_shipping_threshold_override: true,
            },
          },
        },
      });
      if (!product)
        return res
          .status(400)
          .json({ message: `Product ${it.product_id} not found` });

      if (product.shop?.status !== SHOP_STATUS.ACTIVE || product.is_active === false) {
        return res.status(400).json({
          message: `"${product.name}" is no longer available`,
        });
      }

      // Sellers cannot buy from their own shop (points/voucher farming)
      if (product.shop.owner_id.toString() === userId) {
        return res.status(400).json({
          message: `You cannot buy "${product.name}" from your own shop`,
        });
      }

      const colorVal =
        typeof it.color === "string"
          ? (() => {
              try {
                return JSON.parse(it.color);
              } catch {
                return { name: it.color, code: "" };
              }
            })()
          : it.color || null;

      // San pham co bien the thi bat buoc chon bien the, ton kho tinh theo bien the.
      let variant = null;
      if (product.variants.length > 0) {
        variant = product.variants.find(
          (v) => it.variant_id != null && v.id.toString() === String(it.variant_id)
        );
        if (!variant) {
          return res.status(400).json({
            message: `Valid variant required for product ${product.name}`,
          });
        }
        if (variant.quantity < it.quantity) {
          return res.status(400).json({
            message: `Insufficient stock for ${product.name} (${variant.name})`,
          });
        }
      }

      let productColor = null;
      if (colorVal && (colorVal.code || colorVal.name)) {
        productColor = product.product_colors.find(
          (c) =>
            (colorVal.code && c.code === colorVal.code) ||
            (colorVal.name && c.name === colorVal.name)
        );
        if (!productColor) {
          return res.status(400).json({
            message: `Color not available for product ${product.name}`,
          });
        }
        if (productColor.quantity < it.quantity) {
          return res.status(400).json({
            message: `Insufficient stock for color ${
              productColor.name || productColor.code
            }`,
          });
        }
      } else if (product.product_colors.length > 0 && !variant) {
        return res.status(400).json({
          message: `Color required for product ${product.name}`,
        });
      } else if (!variant) {
        if (product.quantity < it.quantity) {
          return res.status(400).json({
            message: `Insufficient stock for ${product.name}`,
          });
        }
      }

      // Charge the discounted price - matches what the cart displays
      const unitPrice = round2(
        Number(product.price) -
          effectiveDiscount(product) +
          Number(variant?.price_delta || 0)
      );
      // Chan gia <= 0: mot dong am (bien the price_delta am) se bu tru tien hang
      // cua shop khac trong cung checkout -> mua hang shop khac gan nhu mien phi.
      if (!(unitPrice > 0)) {
        return res.status(400).json({ message: `Invalid price for ${product.name}` });
      }
      const totalPrice = Number(unitPrice) * Number(it.quantity);
      totalAmount += totalPrice;
      preparedItems.push({
        data: {
          product_id: BigInt(it.product_id),
          variant_id: variant?.id ?? null,
          quantity: it.quantity,
          unit_price: unitPrice,
          total_price: totalPrice,
          color: colorVal ? JSON.stringify(colorVal) : null,
        },
        color: colorVal,
        productName: product.name,
        shop: product.shop,
        weightGrams: (product.weight_grams || 0) * Number(it.quantity),
      });
    }

    // Chan gia tang giua luc xem gio va luc dat (flash sale het, shop doi gia).
    // So sanh tien hang sau giam gia san pham, truoc tier/voucher/ship - dung con so gio hang hien.
    // Chay truoc moi thao tac ghi nen khong can rollback. Gia giam thi cu tinh gia thap.
    if (expectedTotal !== null && round2(totalAmount) - expectedTotal > 0.01) {
      return res.status(409).json({
        code: "PRICE_CHANGED",
        message: "Prices changed. Please review your order.",
        expected: expectedTotal,
        actual: round2(totalAmount),
      });
    }

    // Gom hang theo gian hang: moi shop se thanh mot don con doc lap.
    const shopGroups = groupItemsByShop(preparedItems);
    for (const group of shopGroups.values()) {
      group.weightGrams = group.items.reduce((s, it) => s + (it.weightGrams || 0), 0);
    }

    // Parse chuoi JSON + kiem/chuan hoa ma tinh/phuong (dia chi cu khong ma giu nguyen)
    const normalizedAddress = normalizeShippingAddress(shipping_address);
    if (!normalizedAddress.ok) {
      return res.status(400).json({ message: normalizedAddress.message });
    }
    const receiver = validateReceiver(normalizedAddress.data);
    if (!receiver.ok) return res.status(400).json({ message: receiver.message });
    const parsedShippingAddress = receiver.data;

    // Phi van chuyen tinh rieng tung gian hang, mac dinh lay tu cau hinh san.
    const [platformShippingFee, platformFreeThreshold, commissionRate] = await Promise.all([
      getSettingNumber("shipping_fee", 9.99),
      getSettingNumber("free_shipping_threshold", 199),
      getCommissionRate(),
    ]);
    // Che do "flat" (mac dinh) giu nguyen applyShopShipping; che do "carrier"
    // bao gia theo can nang + dia chi qua don vi van chuyen.
    const shippingTotal = await quoteShippingForGroups(shopGroups, {
      address: parsedShippingAddress,
      platformShippingFee,
      platformFreeThreshold,
    });

    const user = await prisma.user.findUnique({
      where: { id: BigInt(userId) },
      select: { segment: true, loyalty_points: true },
    });
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const userTier = user.segment || getTierFromPoints(user.loyalty_points || 0);
    const tierDiscountRate = TIER_AUTO_DISCOUNT_RATE[userTier] || 0;
    const tierResult = computeTierDiscount(shopGroups, tierDiscountRate);
    totalAmount = tierResult.totalAmount;
    const tierDiscount = tierResult.tierDiscount;
    const amountAfterTierDiscount = tierResult.amountAfterTierDiscount;

    // Voucher: quy tac tinh nam o service, tang nay chi doc DB va anh xa
    // ma loi cua service sang ma trang thai HTTP.
    const { coupons, unknown } = await loadCouponsByCode(couponCodes);
    const uses = await countUserCouponUses(prisma, userId, coupons.map((c) => c.id));
    const used = resolveCheckoutCoupons({
      coupons,
      usesOf: (c) => uses.get(c.id.toString()) ?? 0,
      shopGroups,
      tierDiscountRate,
      amountAfterTierDiscount,
      userId,
    });
    const refused = [...unknown, ...used.rejected][0];
    if (refused) {
      return res.status(refused.code === "COUPON_NOT_OWNED" ? 403 : 400).json({
        message: refused.message,
        code: refused.code,
        coupon_code: refused.coupon.code,
      });
    }
    const { couponDiscount, platformDiscount } = used;
    const platformCoupon = coupons.find((c) => !c.shop_id);
    const couponIdOfShop = (shopId) => coupons.find((c) => c.shop_id === shopId)?.id ?? null;

    // Tien hang sau moi khoan giam; phi ship cong o tren cung, khong bi giam.
    const merchandiseTotal = merchandiseTotalAfterDiscounts(
      amountAfterTierDiscount,
      couponDiscount
    );
    const finalAmount = round2(merchandiseTotal + shippingTotal);

    const riskCtx = {
      userId,
      paymentMethod: payment_method ?? null,
      receiverPhone: parsedShippingAddress?.phone || null,
      address: parsedShippingAddress ?? null,
      coupons,
      clientIp: req.ip || null,
      deviceId: String(req.headers["x-device-id"] || "").slice(0, 100) || null,
      finalAmount,
      shopOwnerIds: [...shopGroups.values()].map((g) => g.shopOwnerId),
    };
    const risk = await assessCheckoutRisk(riskCtx);
    if (risk.block || risk.couponBlocked) {
      return res.status(403).json({
        message:
          risk.message ||
          (risk.couponBlocked
            ? "This voucher cannot be used with this account."
            : "This order cannot be placed. Please contact support."),
        code: risk.code || (risk.couponBlocked ? "COUPON_ABUSE" : "ORDER_BLOCKED"),
        coupon_code: risk.couponCode,
      });
    }

    // Phan bo tien hang cho tung don con. Bat bien: tong cac don con phai
    // bang dung finalAmount. Quy tac va phan hap thu sai so lam tron nam o
    // services/pricing.service.js, kiem thu rieng o tests/15-pricing.
    const groups = allocateMerchandise(shopGroups, used);

    const created = await withTxConflictRetry(() => prisma.$transaction(async (tx) => {
      const orderGroup = await tx.orderGroup.create({
        data: {
          user_id: BigInt(userId),
          // Hau to ngau nhien: hai checkout cung mili giay trung so -> P2002 -> 500.
          group_number: `GRP-${Date.now()}-${randomInt(1e6)}`,
          subtotal_amount: round2(totalAmount),
          tier_discount: round2(tierDiscount),
          coupon_discount: round2(couponDiscount),
          shipping_fee: round2(shippingTotal),
          total_amount: round2(finalAmount),
          coupon_id: platformCoupon?.id ?? null,
          payment_method: payment_method ?? null,
          shipping_address: parsedShippingAddress ?? null,
          receiver_name: parsedShippingAddress?.name || null,
          receiver_phone: parsedShippingAddress?.phone || null,
          invoice_request: sanitizeInvoiceRequest(invoice_request),
          client_ip: riskCtx.clientIp,
          device_id: riskCtx.deviceId,
          risk_score: risk.score || 0,
        },
      });

      // Tru kho + tang sold cho MOI mon cua ca checkout, theo mot thu tu co dinh.
      //
      // Cap nhat co dieu kien (quantity >= can) chan ban vuot kho: giao dich
      // cham hon nhan count = 0 va bi huy. Moi UPDATE khoa dong toi cuoi giao
      // dich, nen neu hai gio {X, Y} va {Y, X} khoa theo thu tu trong gio thi
      // moi ben giu mot dong va cho dong kia -> deadlock. Sap theo
      // (product_id, variant_id, mau) thi moi giao dich khoa cung mot thu tu.
      // Lam mot lan cho ca checkout chu khong theo tung shop, vi thu tu shop
      // cung la thu tu trong gio.
      const stockLines = groups
        .flatMap((group) => group.items)
        .sort((a, b) => compareStockLockKey(stockKeyOf(a), stockKeyOf(b)));
      for (const item of stockLines) {
        const it = item.data;
        const colorObj = item.color;
        if (it.variant_id) {
          const variantHit = await tx.productVariant.updateMany({
            where: { id: it.variant_id, quantity: { gte: it.quantity } },
            data: { quantity: { decrement: it.quantity } },
          });
          if (variantHit.count === 0) {
            throw new Error(`OUT_OF_STOCK:${item.productName}`);
          }
        }
        if (colorObj && (colorObj.code || colorObj.name)) {
          const colorHit = await tx.productColor.updateMany({
            where: {
              product_id: it.product_id,
              quantity: { gte: it.quantity },
              OR: [
                colorObj.code ? { code: colorObj.code } : undefined,
                colorObj.name ? { name: colorObj.name } : undefined,
              ].filter(Boolean),
            },
            data: { quantity: { decrement: it.quantity } },
          });
          if (colorHit.count === 0) {
            throw new Error(`OUT_OF_STOCK:${item.productName}`);
          }
        }
        const stockHit = await tx.product.updateMany({
          where: { id: it.product_id, quantity: { gte: it.quantity } },
          data: {
            quantity: { decrement: it.quantity },
            sold: { increment: it.quantity },
          },
        });
        if (stockHit.count === 0) {
          throw new Error(`OUT_OF_STOCK:${item.productName}`);
        }
      }

      const createdOrders = [];
      for (const group of groups) {
        const createdOrder = await tx.order.create({
          data: {
            user_id: BigInt(userId),
            shop_id: group.shopId,
            order_group_id: orderGroup.id,
            order_number: `ORD-${Date.now()}-${group.shopId}-${randomInt(1e6)}`,
            total_amount: group.finalTotal,
            shipping_fee: group.shipping,
            status: ORDER_STATUS.PENDING,
            shipping_address: parsedShippingAddress ?? null,
            receiver_name: parsedShippingAddress?.name || null,
            receiver_phone: parsedShippingAddress?.phone || null,
            payment_method: payment_method ?? null,
            coupon_id: couponIdOfShop(group.shopId),
            shop_discount: group.shopDiscount,
            platform_discount: group.platformDiscount,
            platform_fee: platformFee(
              shopGross({ total_amount: group.finalTotal, platform_discount: group.platformDiscount }),
              commissionRate
            ),
            order_items: {
              createMany: { data: group.items.map((it) => it.data) },
            },
          },
          include: {
            order_items: true,
            shop: { select: { id: true, name: true, slug: true } },
          },
        });

        createdOrders.push(createdOrder);
      }

      // After the orders exist: the per-buyer check counts this checkout too
      await claimCouponUses(tx, userId, coupons);

      return { orderGroup, orders: createdOrders };
    }));

    // Ghi co nghi van (neu co) ngoai giao dich: loi o day khong lam hong don.
    recordCheckoutRisk(created.orderGroup, risk, riskCtx).catch((err) =>
      console.error("[fraud] recordCheckoutRisk failed:", err?.message || err)
    );

    // Audit log + seller notifications per suborder
    for (const order of created.orders) {
      writeAuditLog({
        userId,
        action: "ORDER_CREATE",
        resource: "order",
        resourceId: order.id,
        ip: req.ip,
        userAgent: req.headers["user-agent"],
        metadata: {
          orderGroupId: created.orderGroup.id.toString(),
          groupNumber: created.orderGroup.group_number,
          shopId: order.shop_id.toString(),
          orderTotal: Number(order.total_amount),
          checkoutSubtotal: totalAmount,
          userTier,
          tierDiscountRate,
          tierDiscount,
          couponCodes,
          couponDiscount,
          finalAmount,
        },
      });
    }
    // created.orders cung thu tu voi groups (moi group tao dung mot don con)
    groups.forEach((group, i) => {
      const order = created.orders[i];
      notifyUser({
        userId: group.shopOwnerId,
        title: "New order 🛒",
        message: `${group.shopName} received a new order (${group.items.length} item${
          group.items.length > 1 ? "s" : ""
        }).`,
        type: "ORDER",
        link: `/seller/orders/${order.id}`,
      });
      notifyUser({
        userId,
        title: "Order placed",
        message: `Order ${order.order_number || `#${order.id}`} from ${group.shopName} has been placed.`,
        type: "ORDER",
        link: `/profile?tab=orders&order=${order.id}`,
      });
    });

    emailBuyer({
      user: req.user,
      subject: `Order placed: ${created.orderGroup.group_number}`,
      lines: [
        ...groups.map((group, i) => `Order ${created.orders[i].order_number} from ${group.shopName}: ${formatVnd(group.finalTotal)}`),
        `Total: ${formatVnd(created.orderGroup.total_amount)}`,
        payment_method === "cod"
          ? "Please pay in cash when your order arrives."
          : "The shops start on your order as soon as your online payment is confirmed.",
      ],
      path: "/profile?tab=orders",
    });

    res.status(201).json({
      message: "Order created successfully",
      order_group: created.orderGroup,
      orders: created.orders,
      subtotal: Number(totalAmount),
      amountAfterTierDiscount,
      tierDiscount,
      tierDiscountRate,
      discount: couponDiscount,
      shopDiscount: round2(couponDiscount - platformDiscount),
      platformDiscount,
      vouchers: describeApplied(used.applied),
      shippingFee: round2(shippingTotal),
      finalAmount,
    });
  } catch (error) {
    // Raised by the conditional stock decrement when a concurrent checkout
    // took the last unit first
    if (String(error?.message || "").startsWith("OUT_OF_STOCK:")) {
      const name = error.message.slice("OUT_OF_STOCK:".length);
      return res.status(400).json({
        message: `"${name}" just sold out. Please review your cart.`,
      });
    }
    // Raised by the conditional voucher claim when a concurrent checkout took
    // the last remaining use first.
    if (String(error?.message || "").startsWith("COUPON_USED_BY_USER:")) {
      return res.status(400).json({
        message: "You have already used this voucher",
        coupon_code: error.message.slice("COUPON_USED_BY_USER:".length),
      });
    }
    if (String(error?.message || "").startsWith("COUPON_EXHAUSTED:")) {
      const code = error.message.slice("COUPON_EXHAUSTED:".length);
      return res.status(400).json({
        message: `Voucher "${code}" has reached its usage limit.`,
        coupon_code: code,
      });
    }
    // Van xung dot sau khi da chay lai: hang khong thieu, chi la qua dong.
    if (isTxConflict(error)) {
      return res.status(409).json({
        code: "CHECKOUT_BUSY",
        message: "Checkout is busy right now. Please try again.",
      });
    }
    // Khong tra error.message: thong bao goc cua Prisma/Postgres lo ten bang,
    // cau truy van va process id ra ngoai.
    console.error("[createOrder]", error);
    res.status(500).json({ message: "Failed to create order" });
  }
};

export const getOrderById = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const order = await prisma.order.findFirst({
    where: { id: BigInt(id), deleted_at: null },
    include: {
      user: { select: { id: true, name: true, email: true } },
      shop: { select: { id: true, name: true, slug: true, owner_id: true } },
      order_group: {
        select: {
          id: true,
          group_number: true,
          total_amount: true,
          coupon: { select: { code: true } }, // platform voucher
          // Trang chi tiet seller/admin can biet don online da tra tien chua
          payments: { select: { status: true } },
        },
      },
      shipment: { select: { tracking_code: true } },
      coupon: { select: { code: true } }, // voucher of this order's shop
      order_items: {
        include: {
          product: { select: { id: true, name: true, img: true } },
          variant: { select: { id: true, sku: true, name: true } },
        },
      },
    },
  });

  if (!order) {
    return res.status(404).json({ message: "Order not found" });
  }

  // Only the buyer, the selling shop's owner, or an admin may view an order
  const isBuyer = order.user_id.toString() === req.user.id;
  const isAdmin = req.user.role === ROLES.ADMIN;
  const isShopOwner = order.shop?.owner_id?.toString() === req.user.id;
  if (!isBuyer && !isAdmin && !isShopOwner) {
    return res.status(403).json({ message: "Not authorized" });
  }

  // owner_id was only needed for the authorization check above
  if (order.shop) {
    const { owner_id, ...publicShop } = order.shop;
    order.shop = publicShop;
  }

  res.json(order);
});

export const getUserOrders = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const orders = await prisma.order.findMany({
    where: { user_id: BigInt(userId), deleted_at: null },
    orderBy: { created_at: "desc" },
    include: {
      shop: { select: { id: true, name: true, slug: true } },
      coupon: { select: { code: true } }, // voucher of this order's shop
      order_group: {
        select: {
          id: true,
          group_number: true,
          coupon: { select: { code: true } }, // platform voucher
        },
      },
      return_request: {
        select: {
          id: true,
          status: true,
          reason: true,
          images: true,
          resolution_note: true,
          resolved_at: true,
          dispute_reason: true,
          disputed_at: true,
        },
      },
      refund: {
        select: {
          id: true,
          amount: true,
          status: true,
          reference: true,
          completed_at: true,
          payment_id: true,
          gateway_error: true,
          gateway_request_id: true,
          bank_bin: true,
          bank_name: true,
          bank_account_no: true,
          bank_account_name: true,
        },
      },
      // Kem hoa don de trang chi tiet khong phai goi GET /invoices/orders/:id (404 khi chua co)
      invoice: { select: { id: true, invoice_number: true } },
      order_items: {
        include: {
          product: true,
          variant: { select: { id: true, sku: true, name: true } },
        },
      },
    },
  });
  res.json(
    orders.map((o) => {
      if (!o.refund) return { ...o, return_until: returnUntil(o) };
      const { payment_id, gateway_error, gateway_request_id, ...refund } = o.refund;
      // Cash, or the gateway did not take the refund: the money goes by bank transfer
      const needs_bank =
        refund.status === REFUND_STATUS.PENDING &&
        (!payment_id || Boolean(gateway_error)) &&
        !gateway_request_id?.startsWith(BANK_TRANSFER_PREFIX); // being sent to the account on file
      return { ...o, return_until: returnUntil(o), refund: { ...refund, needs_bank } };
    })
  );
});

export const getAllOrders = asyncHandler(async (req, res) => {
  const { page = 1, limit = 20, status, shop_id } = req.query;

  const where = { deleted_at: null };
  if (status) where.status = String(status);
  if (typeof shop_id === "string" && /^\d+$/.test(shop_id)) where.shop_id = BigInt(shop_id);
  applyOrderListFilters(where, req.query);

  const { skip, take } = parsePagination(page, limit);

  const [total, orders] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where,
      orderBy: { created_at: "desc" },
      include: {
        order_items: true,
        user: { select: { id: true, name: true, email: true } },
        shop: { select: { id: true, name: true, slug: true } },
        order_group: { select: { id: true, group_number: true } },
      },
      skip,
      take,
    }),
  ]);

  res.json({
    orders,
    pagination: {
      current_page: Number(page),
      per_page: Number(limit),
      total_count: total,
      total_pages: Math.max(1, Math.ceil(total / Number(limit))),
    },
  });
});

// GET /api/orders/shop/mine — seller dashboard: own shop's orders only
export const getShopOrders = asyncHandler(async (req, res) => {
  const { page = 1, limit = 20, status } = req.query;

  if (!req.shop) {
    return res.status(400).json({
      message: "No shop attached to this account; use admin list instead",
    });
  }

  const where = { shop_id: req.shop.id, deleted_at: null };
  if (status) where.status = String(status);
  applyOrderListFilters(where, req.query);

  const { skip, take } = parsePagination(page, limit);

  const [total, orders] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where,
      orderBy: { created_at: "desc" },
      include: {
        order_items: {
          include: {
            product: { select: { id: true, name: true, img: true } },
          },
        },
        user: { select: { id: true, name: true, email: true } },
        order_group: { select: { id: true, group_number: true } },
      },
      skip,
      take,
    }),
  ]);

  res.json({
    orders,
    pagination: {
      current_page: Number(page),
      per_page: Number(limit),
      total_count: total,
      total_pages: Math.max(1, Math.ceil(total / Number(limit))),
    },
  });
});

// POST /api/orders/shop/bulk-status — xac nhan hang loat don cua shop minh.
// Moi don di qua transitionOrderStatus nhu xac nhan le (khoa compare-and-set,
// chan don online chua tra tien); don khong hop le bi bo qua kem ly do.
const BULK_STATUS_MAX = 100;
export const bulkUpdateShopOrderStatus = asyncHandler(async (req, res) => {
  if (!req.shop) {
    return res.status(400).json({ message: "No shop attached to this account" });
  }
  const { order_ids, status } = req.body || {};
  // Chi ho tro "Confirm" (pending -> processing); cac buoc sau can van don rieng tung don
  if (status !== ORDER_STATUS.PROCESSING) {
    return res.status(400).json({ message: "Only status 'processing' is supported" });
  }
  if (!Array.isArray(order_ids) || order_ids.length === 0 || order_ids.length > BULK_STATUS_MAX) {
    return res
      .status(400)
      .json({ message: `order_ids must be a non-empty array (max ${BULK_STATUS_MAX})` });
  }
  const ids = [...new Set(order_ids.map((v) => String(v)))];
  if (ids.some((id) => !/^\d{1,18}$/.test(id))) {
    return res.status(400).json({ message: "Invalid order id" });
  }

  // Loc theo shop truoc: id cua shop khac bao "not found", khong lo ton tai
  const own = await prisma.order.findMany({
    where: { id: { in: ids.map(BigInt) }, shop_id: req.shop.id, deleted_at: null },
    select: { id: true },
  });
  const ownIds = new Set(own.map((o) => o.id.toString()));

  const updated = [];
  const skipped = [];
  // Tuan tu: moi don mot transaction ngan, tranh giu nhieu khoa cung luc
  for (const id of ids) {
    if (!ownIds.has(id)) {
      skipped.push({ id, reason: "Order not found" });
      continue;
    }
    const result = await transitionOrderStatus({
      orderId: id,
      status,
      allowedFrom: [ORDER_STATUS.PENDING],
      actor: actorFromReq(req),
      auditMetadata: { bulk: true },
    });
    if (result.ok) updated.push(id);
    else skipped.push({ id, reason: result.message });
  }
  res.json({ updated, skipped });
});

// GET /api/orders/shop/export.csv — xuat don cua shop minh, cung bo loc voi danh sach
// shortcut: gioi han 5000 dong, can stream theo trang neu shop lon hon.
const EXPORT_MAX_ROWS = 5000;
export const exportShopOrdersCsv = asyncHandler(async (req, res) => {
  if (!req.shop) {
    return res.status(400).json({ message: "No shop attached to this account" });
  }
  const where = { shop_id: req.shop.id, deleted_at: null };
  if (req.query.status) where.status = String(req.query.status);
  applyOrderListFilters(where, req.query);

  const orders = await prisma.order.findMany({
    where,
    orderBy: { created_at: "desc" },
    take: EXPORT_MAX_ROWS,
    include: {
      order_items: { include: { product: { select: { name: true } } } },
      user: { select: { name: true } },
    },
  });

  // Gio Viet Nam nhu file xuat cua cac san (khong de ISO UTC)
  const vnTime = (d) => d.toLocaleString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" });
  const addressOf = (a) =>
    a && typeof a === "object"
      ? [a.address, a.ward, a.district, a.province].filter(Boolean).join(", ")
      : String(a ?? "");
  const csv = toCsv(
    // Tien xuat bang VND nhu giao dien seller (DB luu USD)
    ["order_number", "date", "buyer", "phone", "shipping_address", "items", "shipping_fee_vnd", "total_vnd", "status", "payment_method"],
    orders.map((o) => [
      o.order_number || o.id.toString(),
      vnTime(o.created_at),
      o.receiver_name || o.user?.name || "",
      o.receiver_phone || "",
      addressOf(o.shipping_address),
      o.order_items.map((i) => `${i.product?.name || "Product"} x${i.quantity ?? 1}`).join("; "),
      toDisplayVnd(o.shipping_fee),
      toDisplayVnd(o.total_amount),
      o.status || "",
      o.payment_method || "",
    ])
  );
  const day = new Date().toISOString().slice(0, 10);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="orders-${day}.csv"`);
  res.send(csv);
});

export const updateOrderStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  // Ly do (tuy chon, bat buoc o UI khi huy) chi luu vao audit log, khong doi schema
  const reason =
    typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 200) : "";

  // "returned" khong nam trong danh sach: chi luong tra hang moi dat duoc.
  const validStatuses = [
    ORDER_STATUS.PENDING,
    ORDER_STATUS.PROCESSING,
    ORDER_STATUS.SHIPPED,
    ORDER_STATUS.DELIVERED,
    ORDER_STATUS.CANCELLED,
  ];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ message: "Invalid status" });
  }
  if (req.user.role !== ROLES.ADMIN && CARRIER_ORDER_STATUSES.includes(status)) {
    return res.status(409).json({
      message: `"${status}" is set by the carrier. Create a shipment for this order instead.`,
    });
  }

  const result = await transitionOrderStatus({
    orderId: id,
    status,
    actor: actorFromReq(req),
    auditMetadata: reason ? { reason } : {},
  });
  if (!result.ok) {
    return res.status(HTTP_BY_CODE[result.code] || 400).json({ message: result.message });
  }

  res.json({
    message: "Order status updated successfully",
    order: result.order,
  });
});

export const deleteOrder = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const order = await prisma.order.findFirst({
    where: { id: BigInt(id), deleted_at: null },
    include: { order_items: true },
  });
  if (!order) {
    return res.status(404).json({ message: "Order not found" });
  }

  if (order.status !== ORDER_STATUS.PENDING) {
    return res
      .status(400)
      .json({ message: "Cannot delete order in current status" });
  }

  let refundOwed = null;
  try {
    await withTxConflictRetry(() => prisma.$transaction(async (tx) => {
      // Re-check status atomically - closes the gap between the read
      // above and this write so two concurrent deletes can't both
      // restock/revert points for the same order.
      const claimed = await tx.order.updateMany({
        where: {
          id: BigInt(id),
          status: ORDER_STATUS.PENDING,
          deleted_at: null,
        },
        data: { deleted_at: new Date() },
      });
      if (claimed.count === 0) {
        throw new Error("ORDER_ALREADY_RESOLVED");
      }
      refundOwed = await cancelInTx(tx, order);
    }));
  } catch (err) {
    if (err.message === "ORDER_ALREADY_RESOLVED") {
      return res
        .status(409)
        .json({ message: "Order was already updated by another request" });
    }
    if (isTxConflict(err)) {
      return res
        .status(409)
        .json({ message: "Order is busy right now. Please try again." });
    }
    throw err;
  }

  logRefundOwed(actorFromReq(req), order, refundOwed);

  res.json({ message: "Order deleted successfully" });
});

export const cancelOrder = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;
  const order = await prisma.order.findFirst({
    where: { id: BigInt(id), deleted_at: null },
    include: {
      order_items: true,
      shop: { select: { owner_id: true, name: true } },
    },
  });
  if (!order)
    return res
      .status(404)
      .json({ success: false, message: "Order not found" });
  if (order.user_id.toString() !== userId && req.user.role !== ROLES.ADMIN)
    return res
      .status(403)
      .json({ success: false, message: "Not authorized" });
  // Final states are never cancellable - delivered orders go through the
  // return flow instead (which restocks and refunds properly).
  if (FINAL_ORDER_STATUSES.includes(order.status || ""))
    return res
      .status(400)
      .json({ success: false, message: "Cannot cancel in current status" });
  const cancellableStatuses =
    req.user.role === ROLES.ADMIN
      ? Object.values(ORDER_STATUS).filter(
          (s) => !FINAL_ORDER_STATUSES.includes(s)
        )
      : BUYER_CANCELLABLE_STATUSES;
  if (!cancellableStatuses.includes(order.status || ""))
    return res
      .status(400)
      .json({ success: false, message: "Cannot cancel in current status" });

  // Ly do huy (tuy chon) chi luu vao audit log + bao cho seller, khong doi schema.
  const reason =
    typeof req.body?.reason === "string"
      ? req.body.reason.trim().slice(0, 200)
      : "";

  const result = await transitionOrderStatus({
    orderId: id,
    status: ORDER_STATUS.CANCELLED,
    allowedFrom: cancellableStatuses,
    actor: actorFromReq(req),
    auditAction: "ORDER_CANCEL",
    auditMetadata: reason ? { reason } : {},
    // Nguoi mua tu huy thi khong can bao lai cho chinh ho.
    notifyBuyer: order.user_id.toString() !== userId,
  });
  if (!result.ok) {
    return res.status(result.code === "NOT_FOUND" ? 404 : 409).json({
      success: false,
      message:
        result.code === "NOT_FOUND"
          ? "Order not found"
          : result.code === "SHIPMENT_ACTIVE"
            ? result.message
            : "Order status already changed",
    });
  }
  const updated = result.order;

  // Let the seller know the buyer cancelled
  if (order.user_id.toString() === userId) {
    notifyUser({
      userId: order.shop?.owner_id,
      title: "Order cancelled",
      message: `Buyer cancelled order ${order.order_number || `#${order.id}`}.${
        reason ? ` Reason: ${reason}` : ""
      }`,
      type: "ORDER",
      link: `/seller/orders/${order.id}`,
    });
  }

  res.json({ success: true, message: "Order cancelled", order: updated });
});

export const getOrderStats = asyncHandler(async (_req, res) => {
  const whereActive = { deleted_at: null };
  const [total_orders, pending_orders, revenueRows, recent_orders] =
    await Promise.all([
      prisma.order.count({ where: whereActive }),
      prisma.order.count({
        where: { status: ORDER_STATUS.PENDING, deleted_at: null },
      }),
      prisma.order.aggregate({
        _sum: { total_amount: true },
        where: whereActive,
      }),
      prisma.order.findMany({
        orderBy: { created_at: "desc" },
        take: 10,
        where: whereActive,
        include: {
          user: { select: { id: true, name: true } },
          shop: { select: { id: true, name: true } },
        },
      }),
    ]);
  const revenue = Number(revenueRows._sum.total_amount || 0);
  res.json({ total_orders, pending_orders, revenue, recent_orders });
});

// GET /api/orders/shop/stats — seller dashboard stats (own shop only)
export const getShopOrderStats = asyncHandler(async (req, res) => {
  if (!req.shop) {
    return res.status(400).json({ message: "No shop attached to this account" });
  }
  const whereActive = { shop_id: req.shop.id, deleted_at: null };
  const [total_orders, pending_orders, revenueRows, recent_orders] =
    await Promise.all([
      prisma.order.count({ where: whereActive }),
      prisma.order.count({
        where: { ...whereActive, status: ORDER_STATUS.PENDING },
      }),
      // Doanh thu khong tinh don da huy/tra hang (cung quy tac voi dashboard)
      prisma.order.aggregate({
        _sum: INCOME_SUM,
        where: {
          ...whereActive,
          status: { notIn: [ORDER_STATUS.CANCELLED, ORDER_STATUS.RETURNED] },
        },
      }),
      prisma.order.findMany({
        orderBy: { created_at: "desc" },
        take: 10,
        where: whereActive,
        include: { user: { select: { id: true, name: true } } },
      }),
    ]);
  const revenue = shopGross(revenueRows._sum);
  res.json({ total_orders, pending_orders, revenue, recent_orders });
});
