// Refund ledger: what the marketplace owes buyers. Money is sent by hand; an
// admin closes the row with the reference of the transfer.
import { prisma } from "../lib/db.js";
import { REFUND_STATUS } from "../constants/status.js";
import { buildPaginationMeta, parsePagination } from "../lib/pagination.js";
import { notifyUser } from "../lib/notify.js";
import { formatVnd } from "../lib/gatewayAmount.js";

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
  const where = status ? { status: String(status) } : {};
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
  return { refunds, pagination: buildPaginationMeta(currentPage, perPage, total) };
};

/** Returns the closed refund, or null when it does not exist or is already closed. */
export const completeRefund = async ({ id, reference, adminId }) => {
  const claimed = await prisma.refund.updateMany({
    where: { id: BigInt(id), status: REFUND_STATUS.PENDING },
    data: {
      status: REFUND_STATUS.DONE,
      reference,
      completed_by: BigInt(adminId),
      completed_at: new Date(),
    },
  });
  if (claimed.count === 0) return null;
  const refund = await prisma.refund.findUniqueOrThrow({
    where: { id: BigInt(id) },
    include: {
      order: { select: { id: true, order_number: true } },
      order_group: { select: { group_number: true } },
    },
  });
  await notifyUser({
    userId: refund.user_id,
    title: "Refund sent",
    message: `We sent ${formatVnd(refund.amount)} for order ${
      refund.order?.order_number ?? refund.order_group.group_number
    }. Transfer reference: ${reference}`,
    type: "ORDER",
    link: refund.order ? `/profile?tab=orders&order=${refund.order.id}` : "/profile?tab=orders",
  });
  return refund;
};
