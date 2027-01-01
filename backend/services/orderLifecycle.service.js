// Vong doi don con: mot cho duy nhat lo viec chuyen trang thai va moi hieu ung
// di kem (tra kho, thu hoi diem, huy thanh toan, xuat hoa don/khau tru thue).
//
// Truoc day logic nay nam trong 3 handler cua order.controller.js. Gio con co
// webhook don vi van chuyen va job huy don qua han cung phai chuyen trang thai,
// chep them 2 ban nua thi moi lan sua quy tac phai sua 5 cho.

import { prisma } from "../lib/db.js";
import { releaseCouponUses } from "./coupon.service.js";
import { earnPointsForOrder, revertPointsForOrder } from "./loyalty.service.js";
import { writeAuditLog } from "./audit.service.js";
import { notifyUser } from "../lib/notify.js";
import { emailBuyer } from "../lib/mailer.js";
import { restockOrderItems } from "../lib/restock.js";
import { isTxConflict, withTxConflictRetry } from "../lib/transaction.js";
import {
  ORDER_STATUS,
  ORDER_STATUS_FLOW,
  PAYMENT_STATUS,
} from "../constants/status.js";
import { onOrderDelivered } from "./invoice.service.js";
import { oweRefund } from "./refund.service.js";

// Housekeeping after a suborder is cancelled/deleted:
// 1. Void the checkout's un-paid payments - their amount no longer matches,
//    so the buyer must re-initiate payment (recomputed from active orders).
// 2. Give the use of this order's shop voucher back. The platform voucher belongs
//    to the whole checkout: its use comes back when EVERY suborder is gone.
// 3. If the checkout was already PAID, cancelling this suborder means the
//    buyer is now owed a partial refund: a row in the refund ledger, closed by
//    an admin, and an audit log written by the caller.
export const onSuborderCancelled = async (tx, order) => {
  // One cancellation per checkout at a time. Two at once would each count the
  // other order as active, and the platform voucher use would never come back.
  await tx.$queryRaw`SELECT id FROM order_groups WHERE id = ${order.order_group_id} FOR NO KEY UPDATE`;

  await tx.payment.updateMany({
    where: { order_group_id: order.order_group_id, status: PAYMENT_STATUS.PENDING },
    data: {
      status: PAYMENT_STATUS.CANCELED,
      message: "Voided: an order in this checkout was cancelled",
    },
  });

  const paidPayment = await tx.payment.findFirst({
    where: { order_group_id: order.order_group_id, status: PAYMENT_STATUS.PAID },
  });

  const activeCount = await tx.order.count({
    where: {
      order_group_id: order.order_group_id,
      status: { not: ORDER_STATUS.CANCELLED },
      deleted_at: null,
    },
  });
  const group =
    activeCount === 0
      ? await tx.orderGroup.findUnique({
          where: { id: order.order_group_id },
          select: { coupon_id: true },
        })
      : null;
  await releaseCouponUses(tx, [order.coupon_id, group?.coupon_id].filter(Boolean));
  if (paidPayment) {
    await oweRefund(tx, {
      orderGroupId: order.order_group_id,
      orderId: order.id,
      paymentId: paidPayment.id,
      userId: order.user_id,
      amount: order.total_amount,
      reason: "cancelled",
    });
  }

  return paidPayment
    ? {
        refundOwed: {
          amount: order.total_amount,
          paymentId: paidPayment.id,
          orderGroupId: order.order_group_id,
        },
      }
    : null;
};

export const logRefundOwed = ({ actorUserId, ip, userAgent }, order, refundOwed, reason) => {
  if (!refundOwed) return;
  writeAuditLog({
    userId: actorUserId,
    action: "REFUND_OWED",
    resource: "order",
    resourceId: order.id,
    ip,
    userAgent,
    metadata: {
      order_group_id: refundOwed.orderGroupId.toString(),
      payment_id: refundOwed.paymentId.toString(),
      amount: refundOwed.amount?.toString?.() ?? refundOwed.amount,
      reason: reason || "Suborder cancelled after checkout was already paid",
    },
  });
};

/** Huy don trong giao dich: tra kho, thu hoi diem, don dep thanh toan/voucher. */
export const cancelInTx = async (tx, order) => {
  await restockOrderItems(tx, order.order_items);
  await revertPointsForOrder(tx, order.user_id, order.id);
  const result = await onSuborderCancelled(tx, order);
  return result?.refundOwed || null;
};

const STATUS_LABEL = {
  processing: "is being prepared 📦",
  shipped: "is on the way 🚚",
  delivered: "has been delivered ✅",
  cancelled: "was cancelled ❌",
};

// "processing" is only worth a notification in the app
const MAILED_STATUSES = [ORDER_STATUS.SHIPPED, ORDER_STATUS.DELIVERED, ORDER_STATUS.CANCELLED];

/**
 * Chuyen trang thai mot don con.
 *
 * @param {object} opts
 * @param {bigint|string} opts.orderId
 * @param {string} opts.status trang thai dich
 * @param {string[]} [opts.allowedFrom] ghi de tap trang thai nguon hop le
 *   (mac dinh: suy tu ORDER_STATUS_FLOW)
 * @param {object} [opts.actor] { actorUserId, ip, userAgent } cho audit log;
 *   actorUserId null = he thong (webhook, job)
 * @param {string} [opts.auditAction] mac dinh ORDER_STATUS_UPDATE
 * @param {boolean} [opts.notifyBuyer] mac dinh true
 * @param {string} [opts.buyerNote] why, added to the notification and the mail of the buyer
 * @param {boolean} [opts.skipShipmentCheck] chi webhook/van don dat true: ho
 *   biet van don da ket thuc (hoan hang) nen huy don la dung
 * @returns {Promise<{ok:true, order:object, previous:string}
 *   | {ok:false, code:"NOT_FOUND"|"INVALID_TRANSITION"|"CONFLICT"|"SHIPMENT_ACTIVE", message:string}>}
 */
export const transitionOrderStatus = async ({
  orderId,
  status,
  allowedFrom = null,
  actor = {},
  auditAction = "ORDER_STATUS_UPDATE",
  notifyBuyer = true,
  buyerNote = "",
  auditMetadata = {},
  skipShipmentCheck = false,
}) => {
  const order = await prisma.order.findFirst({
    where: { id: BigInt(orderId), deleted_at: null },
    include: { order_items: true },
  });
  if (!order) return { ok: false, code: "NOT_FOUND", message: "Order not found" };

  const currentStatus = order.status || ORDER_STATUS.PENDING;
  // Statuses this transition may legally start from - re-checked atomically
  // inside the transaction so two concurrent requests can't both pass this
  // check and both restock/revert points (check-then-act race).
  const fromStatuses =
    allowedFrom ||
    Object.entries(ORDER_STATUS_FLOW)
      .filter(([, nexts]) => nexts.includes(status))
      .map(([from]) => from);
  if (!fromStatuses.includes(currentStatus)) {
    return {
      ok: false,
      code: "INVALID_TRANSITION",
      message: `Cannot change order status from "${currentStatus}" to "${status}"`,
    };
  }

  // Huy don khi van don con song: kho duoc tra lai nhung hang van di, nha van
  // chuyen van giao va thu COD cho mot don da huy. Phai huy van don truoc.
  if (status === ORDER_STATUS.CANCELLED && !skipShipmentCheck) {
    const live = await prisma.shipment.findFirst({
      where: { order_id: order.id, status: { notIn: ["cancelled", "returned"] } },
      select: { status: true },
    });
    if (live) {
      return {
        ok: false,
        code: "SHIPMENT_ACTIVE",
        message: "This order is already with the carrier. Cancel the shipment first.",
      };
    }
  }

  // Don online chua tra tien chi duoc huy: callback MoMo tu day pending ->
  // processing khi da tra. Neu seller day ra khoi pending, job huy don qua han
  // (chi quet pending) khong con thay va don ket mai ma khong ai tra tien.
  if (
    currentStatus === ORDER_STATUS.PENDING &&
    status !== ORDER_STATUS.CANCELLED &&
    order.payment_method &&
    order.payment_method !== "cod"
  ) {
    const paid = await prisma.payment.findFirst({
      where: { order_group_id: order.order_group_id, status: PAYMENT_STATUS.PAID },
      select: { id: true },
    });
    if (!paid) {
      return { ok: false, code: "UNPAID", message: "This online order has not been paid yet" };
    }
  }

  let refundOwed = null;
  let updated;
  try {
    // Huy don hoan kho, khoa cung dong voi checkout: bi Postgres chon lam nan
    // nhan deadlock thi chay lai thay vi nem 500.
    updated = await withTxConflictRetry(() => prisma.$transaction(async (tx) => {
      const claimed = await tx.order.updateMany({
        where: { id: order.id, status: { in: fromStatuses }, deleted_at: null },
        data: {
          status,
          ...(status === ORDER_STATUS.DELIVERED && { delivered_at: new Date() }),
        },
      });
      if (claimed.count === 0) throw new Error("ORDER_STATUS_CONFLICT");

      const fresh = await tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { user: { select: { id: true, name: true, email: true } } },
      });
      if (status === ORDER_STATUS.CANCELLED) {
        refundOwed = await cancelInTx(tx, { ...fresh, order_items: order.order_items });
      }
      if (status === ORDER_STATUS.DELIVERED) {
        await onOrderDelivered(tx, { ...fresh, order_items: order.order_items });
        // On the goods, without shipping
        await earnPointsForOrder(tx, fresh.user_id, fresh.id, fresh.total_amount - fresh.shipping_fee);
      }
      return fresh;
    }));
  } catch (err) {
    if (err.message === "ORDER_STATUS_CONFLICT") {
      return {
        ok: false,
        code: "CONFLICT",
        message: "Order status was already changed by another request",
      };
    }
    if (isTxConflict(err)) {
      return {
        ok: false,
        code: "CONFLICT",
        message: "Order is busy right now. Please try again.",
      };
    }
    throw err;
  }

  logRefundOwed(actor, updated, refundOwed);
  writeAuditLog({
    userId: actor.actorUserId ?? null,
    action: auditAction,
    resource: "order",
    resourceId: order.id,
    ip: actor.ip,
    userAgent: actor.userAgent,
    metadata: { status, previous: currentStatus, ...auditMetadata },
  });

  if (notifyBuyer) {
    const text = `Order ${order.order_number || `#${order.id}`} ${
      STATUS_LABEL[status] || `status changed to ${status}`
    }`;
    const link = `/profile?tab=orders&order=${order.id}`;
    notifyUser({
      userId: order.user_id,
      title: "Order update",
      message: [text, buyerNote].filter(Boolean).join(" "),
      type: "ORDER",
      link,
    });
    if (MAILED_STATUSES.includes(status)) {
      emailBuyer({ user: updated.user, subject: text, lines: [text, buyerNote].filter(Boolean), path: link });
    }
  }

  return { ok: true, order: updated, previous: currentStatus };
};

export const actorFromReq = (req) => ({
  actorUserId: req.user?.id ?? null,
  ip: req.ip,
  userAgent: req.headers?.["user-agent"],
});
