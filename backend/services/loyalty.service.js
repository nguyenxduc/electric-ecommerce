// Quy tac khach hang than thiet: hang thanh vien, tich diem, thu hoi diem,
// va voucher tang khi len hang.
//
// Truoc day toan bo phan nay nam trong controllers/loyalty.controller.js.
// order.controller va return.controller phai import nguoc ra tu do moi cong
// va tru duoc diem - controller phu thuoc controller la huong phu thuoc sai,
// va keo ca tang HTTP vao nhung cho khong can den no.
//
// Cac ham nhan tham so `tx` chu khong tu mo giao dich: nguoi goi quyet dinh
// ranh gioi giao dich, nho vay cong diem va tao don nam tron trong cung mot
// giao dich, khong the xay ra canh don tao xong ma diem thi khong cong.

import { prisma } from "../lib/db.js";

// Earn rule: POINTS_PER_UNIT per UNIT_AMOUNT spent (USD, same as order totals)
export const POINTS_PER_UNIT = Number(process.env.LOYALTY_POINTS_PER_UNIT || 1);
export const UNIT_AMOUNT = Number(process.env.LOYALTY_UNIT_AMOUNT || 100); // đơn vị tiền (cùng currency với order.total_amount)
export const MIN_REDEEM_POINTS = Number(process.env.LOYALTY_MIN_REDEEM_POINTS || 100);

export const TIERS = [
  {
    key: "BRONZE",
    label: "Bronze",
    min: 0,
    max: 499,
    multiplier: 1,
    benefits: ["Basic point earning", "Birthday offer"],
  },
  {
    key: "SILVER",
    label: "Silver",
    min: 500,
    max: 1999,
    multiplier: 1.1,
    benefits: ["+10% earning rate", "Priority support", "Seasonal vouchers"],
  },
  {
    key: "GOLD",
    label: "Gold",
    min: 2000,
    max: 4999,
    multiplier: 1.25,
    benefits: ["+25% earning rate", "Higher-value vouchers", "Faster shipping priority"],
  },
  {
    key: "PLATINUM",
    label: "Platinum",
    min: 5000,
    max: Infinity,
    multiplier: 1.5,
    benefits: ["+50% earning rate", "Highest priority support", "Exclusive gifts"],
  },
];

export const getTierByPoints = (points) =>
  TIERS.find((tier) => points >= tier.min && points <= tier.max) || TIERS[0];

const getTierIndex = (tierKey) => TIERS.findIndex((tier) => tier.key === tierKey);

/** Min order uses same currency as catalog/checkout (USD in seed). */
export const UPGRADE_VOUCHERS = {
  SILVER: { discount_type: "percent", discount_value: 5, min_order: 300, expires_in_days: 30 },
  GOLD: { discount_type: "percent", discount_value: 10, min_order: 500, expires_in_days: 45 },
  PLATINUM: { discount_type: "percent", discount_value: 15, min_order: 700, expires_in_days: 60 },
};

export const grantUpgradeVouchers = async (tx, userIdBigInt, fromTierKey, toTierKey) => {
  const fromIdx = Math.max(0, getTierIndex(fromTierKey));
  const toIdx = getTierIndex(toTierKey);
  if (toIdx <= fromIdx) return [];

  const granted = [];
  const userIdText = userIdBigInt.toString();

  for (let idx = fromIdx + 1; idx <= toIdx; idx += 1) {
    const tier = TIERS[idx];
    const rewardCfg = UPGRADE_VOUCHERS[tier.key];
    if (!rewardCfg) continue;

    const code = `UP-${tier.key}-U${userIdText}`;
    const existingCoupon = await tx.coupon.findFirst({
      where: { code, deleted_at: null },
      select: { id: true },
    });

    let couponId = existingCoupon?.id;
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + rewardCfg.expires_in_days);

    if (!couponId) {
      const created = await tx.coupon.create({
        data: {
          code,
          description: `Tier upgrade reward - ${tier.label}`,
          discount_type: rewardCfg.discount_type,
          discount_value: rewardCfg.discount_value,
          min_order: rewardCfg.min_order,
          usage_limit: 1,
          expires_at: expiresAt,
        },
      });
      couponId = created.id;
    } else {
      await tx.coupon.update({
        where: { id: couponId },
        data: {
          discount_type: rewardCfg.discount_type,
          discount_value: rewardCfg.discount_value,
          min_order: rewardCfg.min_order,
          expires_at: expiresAt,
        },
      });
    }

    await tx.user.update({
      where: { id: userIdBigInt },
      data: {
        coupons: {
          connect: { id: couponId },
        },
      },
    });

    granted.push({
      tier: tier.key,
      code,
      discount_type: rewardCfg.discount_type,
      discount_value: rewardCfg.discount_value,
    });
  }

  return granted;
};

export const REDEEM_POINTS_PER_DOLLAR = Number(process.env.LOYALTY_REDEEM_POINTS_PER_DOLLAR || 100);

// Khoa dong user trong giao dich roi doc so diem: hai giao dich cong/tru diem cung
// mot nguoi chay tuan tu, khong ghi de mat lan cua nhau. Tra ve so diem hien tai,
// null neu khong co user.
// Dung FOR NO KEY UPDATE (cung muc khoa voi mot UPDATE thuong), KHONG dung FOR
// UPDATE: tao don/giao dich diem tro toi users giu khoa KEY SHARE tren dong user
// toi het giao dich, FOR UPDATE xung dot voi khoa do nen moi checkout va huy don
// cua cung nguoi phai xep hang, qua 5s thi giao dich bi huy (test 53).
export const lockUserPoints = async (tx, userIdBigInt) => {
  const rows = await tx.$queryRaw`SELECT loyalty_points FROM users WHERE id = ${userIdBigInt} FOR NO KEY UPDATE`;
  return rows.length ? Number(rows[0].loyalty_points || 0) : null;
};

// Adds the points of one suborder when it is delivered. At most once per order: orders placed
// before 2027-01-02 already got theirs at checkout.
export const earnPointsForOrder = async (tx, userIdBigInt, orderIdBigInt, amountDecimal) => {
  const amount = Number(amountDecimal || 0);
  if (amount <= 0 || !UNIT_AMOUNT || !POINTS_PER_UNIT) return;

  const currentPoints = await lockUserPoints(tx, userIdBigInt);
  if (currentPoints === null) return;
  const alreadyEarned = await tx.loyaltyPointTransaction.findFirst({
    where: { order_id: orderIdBigInt, type: "EARN" },
    select: { id: true },
  });
  if (alreadyEarned) return;
  const currentTier = getTierByPoints(currentPoints);
  const basePoints = Math.floor((amount / UNIT_AMOUNT) * POINTS_PER_UNIT);
  const points = Math.floor(basePoints * currentTier.multiplier);
  if (points <= 0) return;

  const nextPoints = currentPoints + points;
  const nextTier = getTierByPoints(nextPoints);
  await grantUpgradeVouchers(tx, userIdBigInt, currentTier.key, nextTier.key);

  await tx.loyaltyPointTransaction.create({
    data: {
      user_id: userIdBigInt,
      order_id: orderIdBigInt,
      points,
      type: "EARN",
      description: `Earn points from order (${currentTier.label} x${currentTier.multiplier})`,
    },
  });

  await tx.user.update({
    where: { id: userIdBigInt },
    data: {
      loyalty_points: { increment: points },
      segment: nextTier.key,
    },
  });
};

// Hàm dùng nội bộ: thu hồi điểm đã cộng khi đơn bị hủy/trả hàng.
// Idempotent: nếu đơn đã bị thu hồi điểm rồi thì bỏ qua.
// (Voucher thăng hạng đã tặng thì không thu hồi - chấp nhận được.)
export const revertPointsForOrder = async (tx, userIdBigInt, orderIdBigInt) => {
  const earned = await tx.loyaltyPointTransaction.aggregate({
    _sum: { points: true },
    where: { order_id: orderIdBigInt, user_id: userIdBigInt, type: "EARN" },
  });
  const earnedPoints = earned._sum.points || 0;
  // Don khong duoc cong diem (vd. tien hang qua nho): khong co gi thu hoi, khong khoa
  if (earnedPoints <= 0) return;

  // Khoa roi moi kiem "da thu hoi chua": hai lan thu hoi cung mot don chay song
  // song khong cung lot qua buoc kiem roi tru hai lan
  const currentPoints = await lockUserPoints(tx, userIdBigInt);
  if (currentPoints === null) return;

  const alreadyReverted = await tx.loyaltyPointTransaction.findFirst({
    where: { order_id: orderIdBigInt, user_id: userIdBigInt, type: "ADJUST" },
  });
  if (alreadyReverted) return;

  const deduct = Math.min(earnedPoints, currentPoints);
  const nextPoints = currentPoints - deduct;

  await tx.loyaltyPointTransaction.create({
    data: {
      user_id: userIdBigInt,
      order_id: orderIdBigInt,
      points: -deduct,
      type: "ADJUST",
      description: "Revert points from cancelled/returned order",
    },
  });

  await tx.user.update({
    where: { id: userIdBigInt },
    data: {
      loyalty_points: nextPoints,
      segment: getTierByPoints(nextPoints).key,
    },
  });
};

