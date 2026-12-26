// Quy tac tinh tien cho mot lan thanh toan da gian hang.
//
// Toan bo file nay la ham thuan: khong doc DB, khong biet req/res, khong mo
// giao dich. Nguoi goi nap du lieu vao, nhan ket qua ra.
//
// Vi sao tach: truoc day toan bo phan nay nam trong createOrder, mot ham dai
// 483 dong lam ca sau viec cung luc - doc san pham, kiem tra ton kho, tinh
// tien, ghi don, cong diem, ghi log. Bat bien dong tien la thu quan trong nhat
// cua ca he thong nhung lai khong kiem thu duoc rieng, phai dung ca mot don
// hang that qua HTTP moi cham toi duoc no.
//
// Tach ra roi thi bat bien kiem tra truc tiep duoc bang hang tram bo so ngau
// nhien trong vai mili giay, xem tests/15-pricing.test.mjs.

/** Lam tron ve 2 chu so thap phan. Moi phep lam tron trong file deu di qua day. */
export const round2 = (n) => Math.round(Number(n) * 100) / 100;

/** Uu dai tu dong theo hang thanh vien, ap vao toan bo gio hang. */
export const TIER_AUTO_DISCOUNT_RATE = {
  BRONZE: 0,
  SILVER: 0.02,
  GOLD: 0.05,
  PLATINUM: 0.08,
};

export const getTierFromPoints = (points = 0) => {
  const p = Number(points) || 0;
  if (p >= 5000) return "PLATINUM";
  if (p >= 2000) return "GOLD";
  if (p >= 500) return "SILVER";
  return "BRONZE";
};

/**
 * Gom cac mon hang theo gian hang. Moi gian hang se thanh mot don con rieng.
 *
 * @param {Array<{shop:object, data:{total_price:number}}>} preparedItems
 * @returns {Map<string, object>} khoa la shopId dang chuoi
 */
export const groupItemsByShop = (preparedItems) => {
  const shopGroups = new Map();
  for (const item of preparedItems) {
    const key = item.shop.id.toString();
    if (!shopGroups.has(key)) {
      shopGroups.set(key, {
        shopId: item.shop.id,
        shopName: item.shop.name,
        shopOwnerId: item.shop.owner_id,
        shippingFeeOverride: item.shop.shipping_fee_override,
        freeShippingThresholdOverride:
          item.shop.free_shipping_threshold_override,
        items: [],
        subtotal: 0,
      });
    }
    const group = shopGroups.get(key);
    group.items.push(item);
    group.subtotal += Number(item.data.total_price);
  }
  return shopGroups;
};

/**
 * Phi van chuyen tinh rieng cho tung gian hang: dung muc cua shop neu shop tu
 * dat, khong thi lay muc mac dinh cua san. Nguong mien phi cung vay.
 *
 * Ham nay GHI vao group.shipping va tra ve tong phi.
 */
export const applyShopShipping = (
  shopGroups,
  { platformShippingFee, platformFreeThreshold }
) => {
  let shippingTotal = 0;
  for (const group of shopGroups.values()) {
    const fee =
      group.shippingFeeOverride != null
        ? Number(group.shippingFeeOverride)
        : platformShippingFee;
    const threshold =
      group.freeShippingThresholdOverride != null
        ? Number(group.freeShippingThresholdOverride)
        : platformFreeThreshold;
    group.shipping = group.subtotal >= threshold ? 0 : round2(fee);
    shippingTotal += group.shipping;
  }
  return shippingTotal;
};

const sum = (amounts) => amounts.reduce((total, n) => total + n, 0);

const afterTier = (group, tierDiscountRate) =>
  round2(group.subtotal * (1 - tierDiscountRate));

/**
 * Member discount, taken off before any voucher. Rounded once per shop, and the
 * checkout is the sum of its shops: checkout and the voucher preview then start
 * from exactly the same amounts.
 *
 * Writes group.afterTier.
 */
export const computeTierDiscount = (shopGroups, tierDiscountRate) => {
  const groups = [...shopGroups.values()];
  for (const group of groups) group.afterTier = afterTier(group, tierDiscountRate);
  const totalAmount = round2(sum(groups.map((g) => g.subtotal)));
  const amountAfterTierDiscount = round2(sum(groups.map((g) => g.afterTier)));
  return {
    totalAmount,
    tierDiscount: round2(totalAmount - amountAfterTierDiscount),
    amountAfterTierDiscount,
  };
};

/**
 * Trang thai hieu luc cua voucher tai thoi diem `now`, khong xet gio hang.
 * Mot nguon cho checkout, validate, kho voucher, trang seller va admin.
 *
 * @returns {"paused"|"scheduled"|"expired"|"used_up"|"active"}
 */
export const couponStatus = (coupon, now = new Date(), userUses = 0) => {
  if (coupon.is_active === false) return "paused";
  if (coupon.starts_at && now < new Date(coupon.starts_at)) return "scheduled";
  if (coupon.expires_at && now > new Date(coupon.expires_at)) return "expired";
  if (
    coupon.usage_limit != null &&
    coupon.used_count != null &&
    coupon.used_count >= coupon.usage_limit
  ) {
    return "used_up";
  }
  // Moi nguoi mua chi dung duoc per_user_limit lan (userUses = so checkout chua huy)
  if (coupon.per_user_limit != null && userUses >= coupon.per_user_limit) {
    return "used_by_you";
  }
  return "active";
};

const STATUS_ERRORS = {
  paused: { code: "COUPON_PAUSED", message: "Voucher is paused" },
  scheduled: { code: "COUPON_NOT_STARTED", message: "Voucher is not active yet" },
  expired: { code: "COUPON_EXPIRED", message: "Coupon has expired" },
  used_up: { code: "COUPON_LIMIT_REACHED", message: "Coupon usage limit reached" },
  used_by_you: {
    code: "COUPON_ALREADY_USED",
    message: "You have already used this voucher",
  },
};

/** Muc giam tho tren `base`, ap tran max_discount cho voucher phan tram. */
const rawCouponDiscount = (coupon, base) => {
  if (coupon.discount_type !== "percent") return Number(coupon.discount_value);
  const raw = (Number(base) * Number(coupon.discount_value)) / 100;
  return coupon.max_discount != null
    ? Math.min(raw, Number(coupon.max_discount))
    : raw;
};

/**
 * Tinh muc giam cua voucher.
 *
 * Tra ve ket qua co cau truc thay vi nem loi hay tra res.status(400): tang HTTP
 * la noi duy nhat biet ma trang thai la gi. Nho vay quy tac voucher kiem thu
 * duoc ma khong can dung request.
 *
 * Day la noi DUY NHAT quyet dinh voucher co dung duoc hay khong: createOrder,
 * /coupons/validate, /coupons/validate-my va /coupons/quote deu goi vao day.
 *
 * `shopDiscountTotal`: what the shop vouchers of the same checkout already took
 * off. A platform voucher applies to the rest, but its minimum still looks at
 * the full amount, so choosing a shop voucher never makes it unusable.
 *
 * @returns {{ok:true, couponDiscount:number, couponShopKey:string|null}
 *          | {ok:false, code:string, message:string}}
 */
export const resolveCouponDiscount = ({
  coupon,
  shopGroups,
  tierDiscountRate,
  amountAfterTierDiscount,
  shopDiscountTotal = 0,
  userId,
  userUses = 0,
  now = new Date(),
}) => {
  if (!coupon) {
    return { ok: false, code: "COUPON_NOT_FOUND", message: "Invalid coupon code" };
  }
  const status = couponStatus(coupon, now, userUses);
  if (status !== "active") return { ok: false, ...STATUS_ERRORS[status] };
  // Voucher ca nhan: phai thuoc dung nguoi dang dat.
  if (
    Array.isArray(coupon.users) &&
    coupon.users.length > 0 &&
    !coupon.users.some((u) => u.id.toString() === String(userId))
  ) {
    return {
      ok: false,
      code: "COUPON_NOT_OWNED",
      message: "Voucher does not belong to this user",
    };
  }

  if (coupon.shop_id) {
    // Voucher cua shop: chi giam tren phan hang cua chinh shop do.
    const couponShopKey = coupon.shop_id.toString();
    const targetGroup = shopGroups.get(couponShopKey);
    if (!targetGroup) {
      return {
        ok: false,
        code: "COUPON_SHOP_MISSING",
        message: `Voucher only applies to items from ${
          coupon.shop?.name || "its shop"
        }`,
      };
    }
    const groupAfterTier = afterTier(targetGroup, tierDiscountRate);
    if (coupon.min_order && groupAfterTier < Number(coupon.min_order)) {
      return {
        ok: false,
        code: "COUPON_MIN_ORDER",
        message: `${coupon.shop?.name || "Shop"} items do not meet the voucher minimum`,
      };
    }
    const raw = rawCouponDiscount(coupon, groupAfterTier);
    return {
      ok: true,
      couponShopKey,
      couponDiscount: round2(Math.min(raw, groupAfterTier)),
    };
  }

  // Voucher cua san: giam tren toan gio hang.
  if (
    coupon.min_order &&
    Number(amountAfterTierDiscount) < Number(coupon.min_order)
  ) {
    return {
      ok: false,
      code: "COUPON_MIN_ORDER",
      message: "Order does not meet minimum amount",
    };
  }
  const base = round2(amountAfterTierDiscount - shopDiscountTotal);
  const raw = rawCouponDiscount(coupon, base);
  return {
    ok: true,
    couponShopKey: null,
    couponDiscount: round2(Math.min(raw, base)),
  };
};

/**
 * All vouchers of one checkout: at most one platform voucher, plus at most one
 * voucher per shop. Shop vouchers come off first.
 *
 * A voucher that cannot be used is listed in `rejected` and left out of the
 * sums. Checkout refuses the order then; the preview shows the reason.
 *
 * @param {object} cart what resolveCouponDiscount needs, without the voucher
 * @param {object[]} cart.coupons vouchers to use, with `users` and `shop`
 * @param {(coupon:object) => number} [cart.usesOf] earlier uses by this buyer
 * @returns {{applied:Array<{coupon:object, discount:number}>,
 *   rejected:Array<{coupon:object, code:string, message:string}>,
 *   shopDiscounts:Map<string,number>, platformDiscount:number, couponDiscount:number}}
 */
export const resolveCheckoutCoupons = ({ coupons, usesOf = () => 0, ...cart }) => {
  const applied = [];
  const rejected = [];
  const shopDiscounts = new Map();
  let platformDiscount = null;

  const shopFirst = [
    ...coupons.filter((c) => c.shop_id),
    ...coupons.filter((c) => !c.shop_id),
  ];
  for (const coupon of shopFirst) {
    const outcome = resolveCouponDiscount({
      ...cart,
      coupon,
      userUses: usesOf(coupon),
      shopDiscountTotal: sum([...shopDiscounts.values()]),
    });
    const { ok, couponShopKey: shopKey, couponDiscount: discount } = outcome;
    if (!ok) {
      rejected.push({ coupon, code: outcome.code, message: outcome.message });
    } else if (shopKey ? shopDiscounts.has(shopKey) : platformDiscount !== null) {
      rejected.push({
        coupon,
        code: "COUPON_LEVEL_TAKEN",
        message: shopKey
          ? `Only one voucher from ${coupon.shop?.name || "the same shop"} can be used per order`
          : "Only one platform voucher can be used per order",
      });
    } else {
      applied.push({ coupon, discount });
      if (shopKey) shopDiscounts.set(shopKey, discount);
      else platformDiscount = discount;
    }
  }

  return {
    applied,
    rejected,
    shopDiscounts,
    platformDiscount: platformDiscount ?? 0,
    couponDiscount: round2(sum([...shopDiscounts.values()]) + (platformDiscount ?? 0)),
  };
};

/**
 * The vouchers that save the most: the best one of every shop, then the best
 * platform voucher for what is left. No other combination saves more, because a
 * bigger shop discount never lowers the platform discount by more than itself.
 */
export const pickBestCoupons = ({ coupons, usesOf = () => 0, ...cart }) => {
  const best = (candidates, shopDiscountTotal = 0) =>
    candidates.reduce(
      (top, coupon) => {
        const r = resolveCouponDiscount({
          ...cart,
          coupon,
          userUses: usesOf(coupon),
          shopDiscountTotal,
        });
        return r.ok && r.couponDiscount > top.discount
          ? { coupon, discount: r.couponDiscount }
          : top;
      },
      { coupon: null, discount: 0 }
    );

  const shopIds = [...new Set(coupons.filter((c) => c.shop_id).map((c) => String(c.shop_id)))];
  const picks = shopIds.map((id) => best(coupons.filter((c) => String(c.shop_id) === id)));
  picks.push(
    best(
      coupons.filter((c) => !c.shop_id),
      sum(picks.map((p) => p.discount))
    )
  );
  return picks.map((p) => p.coupon).filter(Boolean);
};

/**
 * Cart for a voucher preview, before there is an order. `amount` = goods after
 * the member discount; `shopAmounts` = the same per shop ({shopId: amount}), so a
 * shop voucher only looks at the goods of its own shop.
 */
export const previewCart = ({ amount, shopAmounts }) => ({
  shopGroups: new Map(
    Object.entries(shopAmounts).map(([shopId, subtotal]) => [
      shopId,
      { subtotal: Number(subtotal) || 0 },
    ])
  ),
  tierDiscountRate: 0,
  amountAfterTierDiscount: Number(amount) || 0,
});

/**
 * Preview of one voucher. Without shopAmounts the whole `amount` counts as goods
 * of the shop that owns the voucher (what /coupons/validate has always done).
 */
export const previewCouponDiscount = ({ coupon, amount, shopAmounts, userId, userUses, now }) => {
  const amounts =
    shopAmounts && typeof shopAmounts === "object"
      ? shopAmounts
      : coupon?.shop_id
        ? { [coupon.shop_id]: amount }
        : {};
  return resolveCouponDiscount({
    ...previewCart({ amount, shopAmounts: amounts }),
    coupon,
    userId,
    userUses,
    now,
  });
};

/**
 * Splits `amount` in proportion to `weights`, in whole cents.
 *
 * Each share is the rounded running total minus what was already given, so the
 * last one takes exactly what is left. The shares always add up to `amount`, and
 * none is negative or above its own weight (as long as `amount` is not above the
 * sum of the weights). Rounding every share on its own guarantees neither.
 */
const splitByWeight = (amount, weights) => {
  const total = sum(weights);
  let weighed = 0;
  let given = 0;
  return weights.map((weight) => {
    weighed += weight;
    const upToHere = total > 0 ? round2((amount * weighed) / total) : 0;
    const share = round2(upToHere - given);
    given = upToHere;
    return share;
  });
};

/**
 * Shares the discounts of the checkout between its orders.
 *
 * THE RULE THAT MUST HOLD: the orders add up to EXACTLY the amount of the
 * checkout. One cent off means a wrong payment, and wrong income for a seller.
 *
 *   - the member discount already came off per shop (computeTierDiscount)
 *   - a shop voucher stays entirely with the order of that shop
 *   - the platform voucher is shared in proportion to what is left per shop
 *   - **the last order takes the whole rounding difference** (splitByWeight)
 *
 * The last point is the key one: rounding every order on its own and adding them
 * up is almost sure to miss the total by a few cents. Taking exactly what is left
 * makes the sum match every time.
 *
 * Writes group.shopDiscount, group.platformDiscount, group.merchTotal and
 * group.finalTotal. Call it after computeTierDiscount.
 */
export const allocateMerchandise = (
  shopGroups,
  { shopDiscounts = new Map(), platformDiscount = 0 } = {}
) => {
  const groups = [...shopGroups.values()];
  for (const group of groups) {
    group.shopDiscount = shopDiscounts.get(group.shopId.toString()) ?? 0;
  }
  const left = groups.map((g) => round2(g.afterTier - g.shopDiscount));
  const platformShares = splitByWeight(platformDiscount, left);
  groups.forEach((group, i) => {
    group.platformDiscount = platformShares[i];
    group.merchTotal = round2(left[i] - platformShares[i]);
    group.finalTotal = round2(group.merchTotal + group.shipping);
  });
  return groups;
};

/**
 * Tien hang sau moi khoan giam, chua cong phi ship.
 * Phi ship cong o tren cung chu khong bi giam gia.
 */
export const merchandiseTotalAfterDiscounts = (
  amountAfterTierDiscount,
  couponDiscount
) => Math.max(0, round2(Number(amountAfterTierDiscount) - couponDiscount));
