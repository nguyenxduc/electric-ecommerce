import { prisma } from "../lib/db.js";
import { allocateMerchandise, resolveCouponDiscount, round2 } from "../services/pricing.service.js";

// Sample checkouts that used a platform voucher, so the admin dashboard has a voucher cost to show.
// Vouchers without a per-buyer limit only: a sample use must not lock a demo account out of one.
const CODES = ["FREESHIP", "NEW100", "STUDENT15"];
const USES = { delivered: 15, shipped: 3 };

/**
 * Puts platform vouchers on sample orders that have none, the way a checkout would: the voucher is
 * shared between the orders, what the shops sold and the platform fee stay the same.
 * Does nothing when a sample order already has one, so it can also run on a seeded database.
 */
export async function seedPlatformVoucherUses() {
  const sample = { group_number: { startsWith: "GRP-" }, payments: { none: {} } };
  if (await prisma.orderGroup.count({ where: { ...sample, coupon_id: { not: null } } })) return 0;

  const coupons = await prisma.coupon.findMany({
    where: { code: { in: CODES }, shop_id: null, deleted_at: null },
  });
  coupons.sort((a, b) => CODES.indexOf(a.code) - CODES.indexOf(b.code));

  let uses = 0;
  for (const [status, wanted] of Object.entries(USES)) {
    const checkouts = await prisma.orderGroup.findMany({
      where: { ...sample, orders: { some: {}, every: { status, shop_discount: 0, shipping_fee: 0, invoice: null } } },
      include: { orders: { orderBy: { id: "asc" } } },
      orderBy: { id: "desc" },
    });
    let left = wanted;
    for (const checkout of checkouts) {
      if (left === 0) break;
      const goods = round2(checkout.orders.reduce((sum, o) => sum + Number(o.total_amount), 0));
      const groups = new Map(
        checkout.orders.map((o) => [o.id, { shopId: o.shop_id, afterTier: Number(o.total_amount), shipping: 0 }])
      );
      // Take turns, and skip a voucher that this checkout is too small for
      const turn = coupons.map((_, i) => coupons[(uses + i) % coupons.length]);
      const [use] = turn
        .map((coupon) => ({
          coupon,
          ...resolveCouponDiscount({ coupon, shopGroups: groups, tierDiscountRate: 0, amountAfterTierDiscount: goods }),
        }))
        .filter((r) => r.ok && r.couponDiscount > 0);
      if (!use) continue;

      allocateMerchandise(groups, { platformDiscount: use.couponDiscount });
      await prisma.$transaction([
        ...checkout.orders.map((o) => {
          const { platformDiscount, finalTotal } = groups.get(o.id);
          return prisma.order.update({
            where: { id: o.id },
            data: { platform_discount: platformDiscount, total_amount: finalTotal },
          });
        }),
        prisma.orderGroup.update({
          where: { id: checkout.id },
          data: {
            coupon_id: use.coupon.id,
            coupon_discount: use.couponDiscount,
            subtotal_amount: goods,
            total_amount: round2(goods - use.couponDiscount),
          },
        }),
        prisma.coupon.update({ where: { id: use.coupon.id }, data: { used_count: { increment: 1 } } }),
      ]);
      uses += 1;
      left -= 1;
    }
  }
  return uses;
}
