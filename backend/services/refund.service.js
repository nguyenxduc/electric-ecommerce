// Refund ledger: what the marketplace owes buyers. An admin sends the money back through the
// gateway that took it, or by bank transfer and then closes the row with its reference.
import { prisma } from "../lib/db.js";
import { REFUND_STATUS } from "../constants/status.js";
import { buildPaginationMeta, parsePagination } from "../lib/pagination.js";
import { notifyUser } from "../lib/notify.js";
import { emailBuyer } from "../lib/mailer.js";
import { formatVnd, expectedGatewayVnd } from "../lib/gatewayAmount.js";
import { gatewayRefundProblem, sendGatewayRefund } from "../lib/gatewayRefund.js";
import { transferDetails } from "../lib/vietqr.js";
import { payosReady } from "../lib/payos.js";
import { AppError } from "../middleware/error.middleware.js";

/** Records a debt inside the transaction that caused it. orderId: one refund per order. */
export const oweRefund = async (tx, { orderGroupId, orderId = null, paymentId = null, userId, amount, reason }) => {
  if (!(Number(amount) > 0)) return;
  await tx.refund.create({
    data: {
      order_group_id: orderGroupId,
      order_id: orderId,
      payment_id: paymentId,
      user_id: userId,
      amount,
      reason,
    },
  });
};

export const listRefunds = async ({ status, page, limit }) => {
  const { currentPage, perPage, skip, take } = parsePagination(page, limit);
  // "pending" is the admin's to-do list: a refund whose result is unknown belongs there too
  const where = !status
    ? {}
    : { status: status === REFUND_STATUS.PENDING ? { not: REFUND_STATUS.DONE } : String(status) };
  const [total, refunds] = await Promise.all([
    prisma.refund.count({ where }),
    prisma.refund.findMany({
      where,
      include: {
        order: { select: { id: true, order_number: true, payment_method: true } },
        order_group: { select: { group_number: true, payment_method: true } },
        payment: { select: { provider: true, txn_ref: true, momo_trans_id: true } },
        user: { select: { id: true, name: true, email: true, phone: true } },
      },
      // Longest waiting first
      orderBy: [{ created_at: status === REFUND_STATUS.PENDING ? "asc" : "desc" }, { id: "asc" }],
      skip,
      take,
    }),
  ]);
  return {
    refunds: refunds.map((r) => ({ ...r, transfer: r.status === REFUND_STATUS.DONE ? null : transferDetails(r, "REFUND") })),
    can_transfer: payosReady(),
    pagination: buildPaginationMeta(currentPage, perPage, total),
  };
};

// Starts gateway_request_id of a row sent by bank transfer (services/bankTransfer.service.js)
export const BANK_TRANSFER_PREFIX = "BT";
// Long enough for a gateway request to have ended, whatever its answer
const GATEWAY_SETTLED_MS = 2 * 60_000;
// Sent to MoMo or VNPay with no clear answer: a person looks in the portal and decides. Never a payOS
// transfer: the job asks payOS how it ended, and paying it by hand as well would pay twice.
const gatewayUnclear = () => ({
  status: REFUND_STATUS.PROCESSING,
  updated_at: { lt: new Date(Date.now() - GATEWAY_SETTLED_MS) },
  NOT: { gateway_request_id: { startsWith: BANK_TRANSFER_PREFIX } },
});

/** Closes a refund and tells the buyer. Null when no row matches `where`. */
export const closeRefund = async (id, where, { reference, adminId }) => {
  const claimed = await prisma.refund.updateMany({
    where: { id, ...where },
    data: {
      status: REFUND_STATUS.DONE,
      reference,
      gateway_error: null,
      // A bank transfer already has the admin who sent it
      ...(adminId && { completed_by: BigInt(adminId) }),
      completed_at: new Date(),
    },
  });
  if (claimed.count === 0) return null;
  const refund = await prisma.refund.findUniqueOrThrow({
    where: { id },
    include: {
      order: { select: { id: true, order_number: true } },
      order_group: { select: { group_number: true } },
      user: { select: { name: true, email: true } },
    },
  });
  const message = `We sent ${formatVnd(refund.amount)} for order ${
    refund.order?.order_number ?? refund.order_group.group_number
  }. Transfer reference: ${reference}`;
  const link = refund.order ? `/profile?tab=orders&order=${refund.order.id}` : "/profile?tab=orders";
  await notifyUser({ userId: refund.user_id, title: "Refund sent", message, type: "ORDER", link });
  emailBuyer({ user: refund.user, subject: "Refund sent", lines: [message], path: link });
  return refund;
};

/** The admin sent the money by hand. Null when the refund does not exist or is already closed. */
export const completeRefund = ({ id, reference, adminId }) =>
  closeRefund(BigInt(id), { OR: [{ status: REFUND_STATUS.PENDING }, gatewayUnclear()] }, { reference, adminId });

/**
 * Sends a refund back through MoMo or VNPay. Returns { outcome, message, refund }:
 * done = closed; refused = waiting again, nothing was sent; unknown = stays "processing"
 * until an admin has looked in the gateway portal.
 */
export const refundThroughGateway = async ({ id, adminId }) => {
  const refund = await prisma.refund.findUnique({
    where: { id: BigInt(id) },
    include: { payment: true, order_group: { select: { group_number: true } } },
  });
  if (!refund) throw new AppError("Refund not found", 404);
  const { payment } = refund;
  const problem = gatewayRefundProblem(payment);
  if (problem) throw new AppError(problem, 409);

  const isFull = Number(refund.amount) === Number(payment.amount);
  const paidVnd = expectedGatewayVnd(payment);
  const amountVnd = isFull
    ? paidVnd
    : Math.floor((paidVnd * Number(refund.amount)) / Number(payment.amount)); // parts never add up to more than was paid
  const requestId = `RF${refund.id}T${Date.now()}`;
  const claimed = await prisma.refund.updateMany({
    where: { id: refund.id, status: REFUND_STATUS.PENDING },
    data: { status: REFUND_STATUS.PROCESSING, gateway_request_id: requestId, gateway_error: null },
  });
  if (claimed.count === 0) throw new AppError("This refund is already being sent or is done", 409);

  const { outcome, reference, message } = await sendGatewayRefund({
    payment,
    amountVnd,
    isFull,
    requestId,
    adminId,
    description: `Refund ${refund.order_group.group_number}`,
  });
  const mine = { status: REFUND_STATUS.PROCESSING, gateway_request_id: requestId };
  if (outcome === "done") {
    return { outcome, message: null, refund: await closeRefund(refund.id, mine, { reference, adminId }) };
  }
  await prisma.refund.updateMany({
    where: { id: refund.id, ...mine },
    data: { gateway_error: message, ...(outcome === "refused" && { status: REFUND_STATUS.PENDING }) },
  });
  return { outcome, message, refund: await prisma.refund.findUnique({ where: { id: refund.id } }) };
};

/** The admin checked the portal: the gateway did not refund, so it may be tried again. */
export const reopenRefund = async (id) => {
  const { count } = await prisma.refund.updateMany({
    where: { id: BigInt(id), ...gatewayUnclear() },
    data: { status: REFUND_STATUS.PENDING },
  });
  if (count === 0) {
    throw new AppError("Only a refund whose result has been unknown for 2 minutes can be reopened", 409);
  }
  return prisma.refund.findUniqueOrThrow({ where: { id: BigInt(id) } });
};

/** The buyer says where to send the money. Only their own refund, only before it is sent. */
export const setRefundBankAccount = async ({ id, userId, bank }) => {
  const { count } = await prisma.refund.updateMany({
    where: {
      id: BigInt(id),
      user_id: BigInt(userId),
      status: REFUND_STATUS.PENDING,
      // A lost transfer is sent again to the account it was first ordered for
      OR: [{ gateway_request_id: null }, { NOT: { gateway_request_id: { startsWith: BANK_TRANSFER_PREFIX } } }],
    },
    data: bank,
  });
  if (count === 0) throw new AppError("No refund is waiting for a bank account", 404);
};
