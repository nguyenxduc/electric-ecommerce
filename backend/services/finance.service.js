import { prisma } from "../lib/db.js";
import { ORDER_STATUS } from "../constants/status.js";
import { COMMISSION_RATE_KEY, getSettingNumber } from "../lib/settings.js";
import { applyOrderListFilters } from "../lib/orderFilters.js";
import { round2 } from "./pricing.service.js";

// Who gets the money of an order:
//   shop     = what the buyer paid + the platform voucher share - platform fee
//   platform = platform fee - the platform voucher share
// The platform pays for its own vouchers, so a shop earns the same with or without one.

/** Rate for new orders. Placed orders keep their own fee in orders.platform_fee. */
export const getCommissionRate = () => getSettingNumber(COMMISSION_RATE_KEY, 0.05);

export const platformFee = (shopGross, rate) => round2(shopGross * rate);

/** Sums that shopGross, shopIncome and platformIncome can read. */
export const INCOME_SUM = { total_amount: true, platform_discount: true, platform_fee: true };

/** What a shop sold, before the platform fee. Takes an order or the `_sum` of several. */
export const shopGross = (o) => round2(Number(o.total_amount || 0) + Number(o.platform_discount || 0));

export const shopIncome = (o) => {
  const gross = shopGross(o);
  const fee = Number(o.platform_fee || 0);
  return { gross, fee, net: round2(gross - fee) };
};

const platformIncome = (o) => {
  const fees = Number(o.platform_fee || 0);
  const vouchers = Number(o.platform_discount || 0);
  return { fees, vouchers, profit: round2(fees - vouchers) };
};

const PENDING_STATUSES = [ORDER_STATUS.PROCESSING, ORDER_STATUS.SHIPPED];

// Released = delivered orders (a returned order has status "returned", so it drops out),
// pending = confirmed orders on their way
const sumByStage = async (where) => {
  const sum = (status) =>
    prisma.order.aggregate({ _sum: INCOME_SUM, _count: { _all: true }, where: { ...where, status } });
  const [released, pending] = await Promise.all([
    sum(ORDER_STATUS.DELIVERED),
    sum({ in: PENDING_STATUSES }),
  ]);
  return { released, pending };
};

/** Income of one shop, optionally for orders placed from/to a day. */
const RECENT_LIMIT = 50;
export const getShopFinance = async (shopId, { from, to } = {}) => {
  const base = applyOrderListFilters({ shop_id: shopId, deleted_at: null }, { from, to });
  const [{ released, pending }, rate, recent] = await Promise.all([
    sumByStage(base),
    getCommissionRate(),
    prisma.order.findMany({
      where: { ...base, status: { in: [ORDER_STATUS.DELIVERED, ...PENDING_STATUSES] } },
      orderBy: { created_at: "desc" },
      take: RECENT_LIMIT,
      select: { id: true, order_number: true, created_at: true, status: true, ...INCOME_SUM },
    }),
  ]);
  const { gross, fee, net } = shopIncome(released._sum);
  return {
    rate,
    released: { amount: gross, count: released._count._all },
    pending: { amount: shopGross(pending._sum), count: pending._count._all },
    fee,
    net,
    orders: recent.map((o) => ({
      id: o.id,
      order_number: o.order_number,
      created_at: o.created_at,
      status: o.status,
      platform_voucher: Number(o.platform_discount),
      ...shopIncome(o),
    })),
  };
};

/** Income of the platform over all shops: fees earned, vouchers paid and what is left. */
export const getPlatformIncome = async () => {
  const [{ released, pending }, rate] = await Promise.all([
    sumByStage({ deleted_at: null }),
    getCommissionRate(),
  ]);
  return {
    rate,
    ...platformIncome(released._sum),
    count: released._count._all,
    pending: { ...platformIncome(pending._sum), count: pending._count._all },
  };
};
