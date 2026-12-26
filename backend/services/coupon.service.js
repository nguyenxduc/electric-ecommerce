// Kho voucher va luu voucher (kieu Shopee/Lazada): nguoi mua bam "Luu" de dua
// voucher cong khai vao kho cua minh.
//
// Hai loai voucher trong kho:
//   - "assigned": voucher ca nhan (quan he Coupon.users) - tang hang, doi diem.
//     Coupon.users khac rong nghia la CHI nhung nguoi do dung duoc, nen khong
//     ai luu duoc voucher nay.
//   - "claimed": voucher cong khai (Coupon.users rong) nguoi mua da luu
//     (bang coupon_claims).
//
// Quy tac hieu luc nam o pricing.service (couponStatus / resolveCouponDiscount);
// file nay chi doc/ghi DB va khong biet req/res.

import { prisma } from "../lib/db.js";
import { ORDER_STATUS, SHOP_STATUS } from "../constants/status.js";
import {
  couponStatus,
  pickBestCoupons,
  previewCart,
  resolveCheckoutCoupons,
  resolveCouponDiscount,
  round2,
} from "./pricing.service.js";

const shopSelect = { id: true, name: true, slug: true };

// Voucher cong khai con nhan luu: dang bat, chua het han, khong gioi han nguoi dung.
const publicLiveWhere = (now) => ({
  deleted_at: null,
  is_active: true,
  users: { none: {} },
  OR: [{ expires_at: null }, { expires_at: { gt: now } }],
});

/**
 * How often the buyer used each voucher. A platform voucher counts once per
 * checkout that still has a live order; a shop voucher counts once per live
 * order of that shop. Cancelling therefore gives the use back.
 * `client` is prisma, or tx to count inside the transaction that places the order.
 *
 * @returns {Promise<Map<string, number>>} couponId -> uses
 */
export const countUserCouponUses = async (client, userId, couponIds) => {
  const uses = new Map();
  if (!couponIds.length) return uses;
  const mine = {
    user_id: BigInt(userId),
    coupon_id: { in: couponIds.map((id) => BigInt(id)) },
  };
  const live = { status: { not: ORDER_STATUS.CANCELLED }, deleted_at: null };
  const perCoupon = { by: ["coupon_id"], _count: { _all: true } };
  const rows = [
    ...(await client.orderGroup.groupBy({
      ...perCoupon,
      where: { ...mine, orders: { some: live } },
    })),
    ...(await client.order.groupBy({ ...perCoupon, where: { ...mine, ...live } })),
  ];
  for (const r of rows) uses.set(r.coupon_id.toString(), r._count._all);
  return uses;
};

const MAX_CODES = 50;

/**
 * Voucher codes sent by the client: a list of texts without duplicates, or null
 * when it is anything else. Prisma reads an object inside `where` as a filter
 * ({ not: "" } matches every voucher), so nothing but texts may pass.
 */
export const parseCouponCodes = (value) => {
  if (!Array.isArray(value) || value.length > MAX_CODES) return null;
  if (value.some((code) => typeof code !== "string")) return null;
  return [...new Set(value.map((code) => code.trim()).filter(Boolean))];
};

/**
 * Loads vouchers by code, in the order given. `unknown` lists the codes that
 * match no voucher, in the shape of `rejected` in resolveCheckoutCoupons.
 */
export const loadCouponsByCode = async (codes) => {
  const rows = codes.length
    ? await prisma.coupon.findMany({
        where: { code: { in: codes }, deleted_at: null },
        include: { users: { select: { id: true } }, shop: { select: shopSelect } },
      })
    : [];
  const byCode = new Map(rows.map((c) => [c.code, c]));
  return {
    coupons: codes.filter((code) => byCode.has(code)).map((code) => byCode.get(code)),
    unknown: codes
      .filter((code) => !byCode.has(code))
      .map((code) => ({
        coupon: { code },
        code: "COUPON_NOT_FOUND",
        message: "Invalid coupon code",
      })),
  };
};

const byId = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Takes one use of every voucher of the checkout, inside the transaction that
 * places the order.
 *
 * usage_limit was checked BEFORE the transaction, so two buyers at the same
 * moment both read "one left" and both go on. Only this conditional update stops
 * them: PostgreSQL evaluates WHERE again after the first transaction commits, so
 * the second one matches nothing and gets count = 0. Stock is taken the same way.
 *
 * Vouchers are locked in id order, here and in releaseCouponUses, so checkouts
 * and cancellations that share vouchers never wait for each other in a circle.
 *
 * @throws COUPON_EXHAUSTED:<code> | COUPON_USED_BY_USER:<code>
 */
export const claimCouponUses = async (tx, userId, coupons) => {
  for (const coupon of [...coupons].sort((a, b) => byId(a.id, b.id))) {
    const claimWhere = { id: coupon.id, deleted_at: null };
    if (coupon.usage_limit != null) {
      // used_count may be null in the schema; null means 0
      claimWhere.OR = [{ used_count: null }, { used_count: { lt: coupon.usage_limit } }];
    }
    const claimed = await tx.coupon.updateMany({
      where: claimWhere,
      data: { used_count: { increment: 1 } },
    });
    if (claimed.count === 0) throw new Error(`COUPON_EXHAUSTED:${coupon.code}`);
    // The updateMany above keeps the voucher row locked until commit, so two
    // checkouts of one buyer with the same voucher queue up here. Counting again
    // (this checkout included) stops them from passing per_user_limit.
    if (coupon.per_user_limit != null) {
      const mine = await countUserCouponUses(tx, userId, [coupon.id]);
      if ((mine.get(coupon.id.toString()) ?? 0) > coupon.per_user_limit) {
        throw new Error(`COUPON_USED_BY_USER:${coupon.code}`);
      }
    }
  }
};

/** Gives back one use of each voucher, inside the transaction that cancels the order. */
export const releaseCouponUses = async (tx, couponIds) => {
  for (const id of [...couponIds].sort(byId)) {
    await tx.coupon.updateMany({
      where: { id, used_count: { gt: 0 } },
      data: { used_count: { decrement: 1 } },
    });
  }
};

const withStatus = (coupon, now, userUses = 0) => {
  const status = couponStatus(coupon, now, userUses);
  return {
    ...coupon,
    status,
    is_expired: status === "expired",
    is_exhausted: status === "used_up",
    is_usable: status === "active",
  };
};

/** Kho voucher cua nguoi mua: voucher ca nhan + voucher da luu, kem trang thai. */
export const listWarehouse = async (userId, now = new Date()) => {
  const uid = BigInt(userId);
  const coupons = await prisma.coupon.findMany({
    where: {
      deleted_at: null,
      OR: [{ users: { some: { id: uid } } }, { claims: { some: { user_id: uid } } }],
    },
    include: {
      shop: { select: shopSelect },
      claims: { where: { user_id: uid }, select: { claimed_at: true } },
    },
    orderBy: { created_at: "desc" },
  });
  const uses = await countUserCouponUses(
    prisma,
    userId,
    coupons.filter((c) => c.per_user_limit != null).map((c) => c.id)
  );
  return coupons.map(({ claims, ...c }) => ({
    ...withStatus(c, now, uses.get(c.id.toString()) ?? 0),
    source: claims.length ? "claimed" : "assigned",
    claimed_at: claims[0]?.claimed_at ?? null,
  }));
};

/**
 * Voucher cong khai nguoi mua luu duoc: cua san, cong voi cua cac shop trong
 * `shopIds` (shop phai dang hoat dong). Bo voucher da het luot.
 * `claimed` = nguoi goi da luu (khach chua dang nhap luon false).
 */
export const listClaimable = async ({ userId, shopIds = [], now = new Date() }) => {
  const ids = shopIds.map((id) => BigInt(id));
  const coupons = await prisma.coupon.findMany({
    where: {
      AND: [
        publicLiveWhere(now),
        {
          OR: [
            { shop_id: null },
            ...(ids.length
              ? [
                  {
                    shop_id: { in: ids },
                    shop: { status: SHOP_STATUS.ACTIVE, deleted_at: null },
                  },
                ]
              : []),
          ],
        },
      ],
    },
    include: {
      shop: { select: shopSelect },
      ...(userId && {
        claims: { where: { user_id: BigInt(userId) }, select: { id: true } },
      }),
    },
    orderBy: { created_at: "desc" },
  });
  return coupons
    .map(({ claims, ...c }) => ({ ...withStatus(c, now), claimed: !!claims?.length }))
    .filter((c) => c.status !== "used_up");
};

/** Voucher cong khai cua mot shop (trang shop/trang san pham), kem co `claimed`. */
export const listShopPublicCoupons = async ({ slug, userId, now = new Date() }) => {
  const coupons = await prisma.coupon.findMany({
    where: {
      ...publicLiveWhere(now),
      shop: { slug, status: SHOP_STATUS.ACTIVE, deleted_at: null },
    },
    include: userId
      ? { claims: { where: { user_id: BigInt(userId) }, select: { id: true } } }
      : undefined,
    orderBy: { created_at: "desc" },
    take: 10,
  });
  return coupons
    .map(({ claims, ...c }) => ({ ...withStatus(c, now), claimed: !!claims?.length }))
    .filter((c) => c.status !== "used_up");
};

/**
 * Luu voucher vao kho. Goi lai nhieu lan van chi co mot ban ghi (unique
 * user_id + coupon_id).
 *
 * @returns {{ok:true, claim:object} | {ok:false, code:string, message:string}}
 */
export const claimCoupon = async ({ userId, couponId, now = new Date() }) => {
  const coupon = await prisma.coupon.findFirst({
    where: {
      id: BigInt(couponId),
      deleted_at: null,
      // Voucher san hoac cua shop dang hoat dong; shop bi treo/xoa thi khong luu duoc
      OR: [{ shop_id: null }, { shop: { status: SHOP_STATUS.ACTIVE, deleted_at: null } }],
    },
    include: { users: { select: { id: true }, take: 1 } },
  });
  if (!coupon) {
    return { ok: false, code: "COUPON_NOT_FOUND", message: "Voucher not found" };
  }
  if (coupon.users.length) {
    return {
      ok: false,
      code: "COUPON_RESTRICTED",
      message: "This voucher is reserved for specific users",
    };
  }
  const status = couponStatus(coupon, now);
  // Voucher sap dien ra van luu truoc duoc, giong Shopee.
  if (status !== "active" && status !== "scheduled") {
    return { ok: false, code: "COUPON_UNAVAILABLE", message: "Voucher is no longer available" };
  }
  const uid = BigInt(userId);
  const claim = await prisma.couponClaim.upsert({
    where: { user_id_coupon_id: { user_id: uid, coupon_id: coupon.id } },
    create: { user_id: uid, coupon_id: coupon.id },
    update: {},
  });
  return { ok: true, claim };
};

/** Bo voucher da luu khoi kho (khong anh huong voucher ca nhan). */
export const unclaimCoupon = ({ userId, couponId }) =>
  prisma.couponClaim.deleteMany({
    where: { user_id: BigInt(userId), coupon_id: BigInt(couponId) },
  });

/** Tim voucher trong kho theo ma (voucher ca nhan hoac da luu). */
export const findWarehouseCouponByCode = (userId, code) => {
  const uid = BigInt(userId);
  return prisma.coupon.findFirst({
    where: {
      code,
      deleted_at: null,
      OR: [{ users: { some: { id: uid } } }, { claims: { some: { user_id: uid } } }],
    },
    include: { shop: { select: shopSelect }, users: { select: { id: true } } },
  });
};

/** Voucher co the dung cho gio hang: kho + voucher cong khai cua san va cac shop trong gio. */
export const listCheckoutCandidates = async ({ userId, shopIds, now = new Date() }) => {
  const [warehouse, claimable] = await Promise.all([
    listWarehouse(userId, now),
    listClaimable({ userId, shopIds, now }),
  ]);
  const seen = new Set(warehouse.map((c) => c.id.toString()));
  return [
    ...warehouse.map((c) => ({ ...c, claimed: true })),
    ...claimable.filter((c) => !seen.has(c.id.toString())),
  ];
};

/**
 * Vouchers for the checkout page: the list to choose from, and what the chosen
 * ones save together. Same rules as placing the order, so the numbers match.
 *
 * @param {object} cart
 * @param {number} cart.amount goods after the member discount
 * @param {Record<string, number>} cart.shopAmounts the same amount per shop
 * @param {string[]|null} cart.codes chosen vouchers; null = pick the best ones
 *   from the buyer's warehouse
 */
export const quoteCart = async ({ userId, amount, shopAmounts, codes, now = new Date() }) => {
  const shopIds = Object.keys(shopAmounts).filter((id) => /^\d+$/.test(id));
  const [listed, chosen] = await Promise.all([
    listCheckoutCandidates({ userId, shopIds, now }),
    loadCouponsByCode(codes ?? []),
  ]);
  const uses = await countUserCouponUses(
    prisma,
    userId,
    [...listed, ...chosen.coupons].filter((c) => c.per_user_limit != null).map((c) => c.id)
  );
  const cart = {
    ...previewCart({ amount, shopAmounts }),
    usesOf: (c) => uses.get(c.id.toString()) ?? 0,
    userId,
    now,
  };
  const used = resolveCheckoutCoupons({
    ...cart,
    coupons: codes
      ? chosen.coupons
      : pickBestCoupons({ ...cart, coupons: listed.filter((c) => c.claimed) }),
  });
  const shopDiscountTotal = round2(used.couponDiscount - used.platformDiscount);

  return {
    coupons: listed.map((coupon) => {
      const outcome = resolveCouponDiscount({
        ...cart,
        coupon,
        userUses: cart.usesOf(coupon),
        shopDiscountTotal,
      });
      return {
        ...coupon,
        applicable: outcome.ok,
        discount: outcome.ok ? outcome.couponDiscount : 0,
        reason: outcome.ok ? null : outcome.message,
        reason_code: outcome.ok ? null : outcome.code,
      };
    }),
    selection: {
      codes: used.applied.map(({ coupon }) => coupon.code),
      items: describeApplied(used.applied),
      discount: used.couponDiscount,
      shop_discount: shopDiscountTotal,
      platform_discount: used.platformDiscount,
      rejected: [...chosen.unknown, ...used.rejected].map((r) => ({
        code: r.coupon.code,
        reason: r.message,
        reason_code: r.code,
      })),
    },
  };
};

/** Applied vouchers for the client: code, shop (null = platform) and amount. */
export const describeApplied = (applied) =>
  applied.map(({ coupon, discount }) => ({
    code: coupon.code,
    shop: coupon.shop ?? null,
    discount,
  }));
