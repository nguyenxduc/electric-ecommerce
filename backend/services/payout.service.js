// Seller payouts. A shop takes out its whole available balance; an admin sends it through payOS, or
// makes the bank transfer by hand and closes the request with its reference.
//
// Available = settled orders (net of fee and withheld tax) - payouts already asked for or paid.
// An order is settled when nobody can return or dispute it any more, no "not received" report is
// open, and the carrier has handed over the cash it collected. So money paid out is never owed back.
import { prisma } from "../lib/db.js";
import { ORDER_STATUS, PAYOUT_STATUS, RETURN_STATUS, SHOP_STATUS } from "../constants/status.js";
import { AppError } from "../middleware/error.middleware.js";
import { notifyAdmins, notifyUser } from "../lib/notify.js";
import { formatVnd } from "../lib/gatewayAmount.js";
import { transferDetails } from "../lib/vietqr.js";
import { payosReady } from "../lib/payos.js";
import { buildPaginationMeta, parsePagination } from "../lib/pagination.js";
import { INCOME_SUM, shopIncome } from "./finance.service.js";
import { SHIPPER_FLAG } from "./shipperFraud.service.js";
import { round2 } from "./pricing.service.js";
import { DISPUTE_WINDOW_DAYS, RETURN_WINDOW_DAYS } from "./return.service.js";

const daysAgo = (days) => new Date(Date.now() - days * 86_400_000);
// One day more than the return window: a return filed in its last seconds must be seen here
const HOLD_DAYS = RETURN_WINDOW_DAYS + 1;
const BANK_FIELDS = { bank_bin: true, bank_name: true, bank_account_no: true, bank_account_name: true };
// Asked for, money not with the shop yet
const OPEN = [PAYOUT_STATUS.PENDING, PAYOUT_STATUS.PROCESSING];

const settledOrders = async (db) => {
  const notReceived = await db.fraudFlag.findMany({
    where: {
      type: SHIPPER_FLAG,
      subject: "shipment",
      status: { not: "dismissed" },
      reasons: { array_contains: ["BUYER_NOT_RECEIVED"] },
    },
    select: { subject_id: true },
  });
  return {
    delivered_at: { lt: daysAgo(HOLD_DAYS) },
    AND: [
      {
        OR: [
          { return_request: null },
          {
            return_request: {
              status: RETURN_STATUS.REJECTED,
              OR: [{ disputed_at: { not: null } }, { resolved_at: { lt: daysAgo(DISPUTE_WINDOW_DAYS + 1) } }],
            },
          },
        ],
      },
      {
        OR: [
          { shipment: null },
          {
            shipment: {
              id: { notIn: notReceived.map((f) => f.subject_id) },
              OR: [{ cod_amount_vnd: 0 }, { cod_settlement_id: { not: null } }],
            },
          },
        ],
      },
    ],
  };
};

/** Delivered income of a shop matching `where`, after fee and withheld tax. */
const netIncome = async (db, shopId, where = {}) => {
  const order = { shop_id: shopId, status: ORDER_STATUS.DELIVERED, deleted_at: null, ...where };
  const [sum, tax] = await Promise.all([
    db.order.aggregate({ where: order, _sum: INCOME_SUM }),
    db.taxWithholding.aggregate({
      where: { shop_id: shopId, reversed_at: null, order },
      _sum: { vat_amount: true, pit_amount: true },
    }),
  ]);
  return round2(
    shopIncome(sum._sum).net - Number(tax._sum.vat_amount || 0) - Number(tax._sum.pit_amount || 0)
  );
};

const balanceOf = async (db, shopId) => {
  const [settled, delivered, taken] = await Promise.all([
    settledOrders(db).then((where) => netIncome(db, shopId, where)),
    netIncome(db, shopId),
    db.payout.groupBy({
      by: ["status"],
      where: { shop_id: shopId, status: { not: PAYOUT_STATUS.REJECTED } },
      _sum: { amount: true },
    }),
  ]);
  const sumOf = (status) => Number(taken.find((t) => t.status === status)?._sum.amount || 0);
  const requested = OPEN.reduce((sum, status) => sum + sumOf(status), 0);
  const paid = sumOf(PAYOUT_STATUS.PAID);
  return {
    available: Math.max(0, round2(settled - requested - paid)),
    on_hold: round2(delivered - settled),
    requested,
    paid,
  };
};

/** Balance, history and the bank account used last time (to prefill the form). */
export const getShopPayouts = async (shopId, { page, limit } = {}) => {
  const { currentPage, perPage, skip, take } = parsePagination(page, limit);
  const where = { shop_id: shopId };
  const orderBy = [{ created_at: "desc" }, { id: "desc" }];
  const [balance, total, payouts, last_bank] = await Promise.all([
    balanceOf(prisma, shopId),
    prisma.payout.count({ where }),
    prisma.payout.findMany({ where, orderBy, skip, take, omit: { completed_by: true, gateway_request_id: true, gateway_error: true } }),
    prisma.payout.findFirst({ where, orderBy, select: BANK_FIELDS }),
  ]);
  return {
    balance,
    hold_days: HOLD_DAYS,
    last_bank,
    payouts,
    pagination: buildPaginationMeta(currentPage, perPage, total),
  };
};

/** Asks for the whole available balance. One open request per shop. */
export const requestPayout = async (shop, bank) => {
  const payout = await prisma.$transaction(async (tx) => {
    // Two clicks at once: the second one waits here, then sees the first request
    const [locked] = await tx.$queryRaw`SELECT status FROM shops WHERE id = ${shop.id} FOR NO KEY UPDATE`;
    if (locked?.status !== SHOP_STATUS.ACTIVE) throw new AppError("Only an active shop can withdraw", 403);
    const open = await tx.payout.count({ where: { shop_id: shop.id, status: { in: OPEN } } });
    if (open) throw new AppError("A withdrawal is already waiting for the marketplace", 409);
    const { available } = await balanceOf(tx, shop.id);
    if (available <= 0) throw new AppError("There is nothing to withdraw yet", 409);
    return tx.payout.create({ data: { shop_id: shop.id, amount: available, ...bank } });
  });
  notifyAdmins({
    title: "Withdrawal requested",
    message: `Shop "${shop.name}" asks for ${formatVnd(payout.amount)}.`,
    type: "SHOP",
  });
  return payout;
};

export const listPayouts = async ({ status, page, limit }) => {
  const { currentPage, perPage, skip, take } = parsePagination(page, limit);
  // "pending" is the admin's to-do list: a transfer on its way belongs there too
  const where = !status ? {} : { status: status === PAYOUT_STATUS.PENDING ? { in: OPEN } : String(status) };
  const [total, payouts] = await Promise.all([
    prisma.payout.count({ where }),
    prisma.payout.findMany({
      where,
      include: { shop: { select: { id: true, name: true, slug: true, status: true } } },
      // Longest waiting first
      orderBy: [{ created_at: status === PAYOUT_STATUS.PENDING ? "asc" : "desc" }, { id: "asc" }],
      skip,
      take,
    }),
  ]);
  return {
    payouts: payouts.map((p) => ({ ...p, transfer: OPEN.includes(p.status) ? transferDetails(p, "PAYOUT") : null })),
    can_transfer: payosReady(),
    pagination: buildPaginationMeta(currentPage, perPage, total),
  };
};

/** Closes a payout and tells the shop. Null when no row matches `where`. */
export const closePayout = async (id, where, { adminId, reference = null, note = null }) => {
  const paid = Boolean(reference);
  const { count } = await prisma.payout.updateMany({
    where: { id, ...where },
    data: {
      status: paid ? PAYOUT_STATUS.PAID : PAYOUT_STATUS.REJECTED,
      reference,
      note,
      gateway_error: null,
      // A bank transfer already has the admin who sent it
      ...(adminId && { completed_by: BigInt(adminId) }),
      completed_at: new Date(),
    },
  });
  if (count === 0) return null;
  const payout = await prisma.payout.findUniqueOrThrow({
    where: { id },
    include: { shop: { select: { owner_id: true } } },
  });
  await notifyUser({
    userId: payout.shop.owner_id,
    title: paid ? "Withdrawal sent" : "Withdrawal refused",
    message: paid
      ? `We sent ${formatVnd(payout.amount)} to your bank account. Transfer reference: ${reference}`
      : `Your withdrawal of ${formatVnd(payout.amount)} was refused: ${note}`,
    type: "SHOP",
    link: "/seller/finance",
  });
  return payout;
};

/** reference = the transfer was made; note = the request is refused and the money is available again. */
export const resolvePayout = async ({ id, adminId, reference = null, note = null }) => {
  // Not while payOS is sending it: paying it by hand as well would pay twice
  const payout = await closePayout(BigInt(id), { status: PAYOUT_STATUS.PENDING }, { adminId, reference, note });
  if (!payout) throw new AppError("This withdrawal does not exist, is being sent, or is already closed", 409);
  return payout;
};
