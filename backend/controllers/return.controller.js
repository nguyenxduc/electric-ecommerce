import { prisma } from "../lib/db.js";
import { writeAuditLog } from "../services/audit.service.js";
import { notifyAdmins, notifyUser } from "../lib/notify.js";
import { uploadImages } from "../lib/cloudinary.js";
import { buildPaginationMeta, parsePagination } from "../lib/pagination.js";
import { restockOrderItems } from "../lib/restock.js";
import { revertPointsForOrder } from "../services/loyalty.service.js";
import { onOrderReturned } from "../services/invoice.service.js";
import { oweRefund } from "../services/refund.service.js";
import { DISPUTE_WINDOW_DAYS, RETURN_WINDOW_DAYS, returnUntil } from "../services/return.service.js";
import { ROLES } from "../constants/roles.js";
import { ORDER_STATUS, PAYMENT_STATUS, RETURN_STATUS } from "../constants/status.js";
import { asyncHandler } from "../middleware/error.middleware.js";
import { isTxConflict, withTxConflictRetry } from "../lib/transaction.js";

const MAX_TEXT = 1000;
const textOf = (v) => (typeof v === "string" ? v.trim().slice(0, MAX_TEXT) : "");

// POST /api/returns — buyer requests a return on their delivered order.
// JSON, or multipart with up to 5 photos in "images".
export const createReturnRequest = asyncHandler(async (req, res) => {
  const { order_id } = req.body || {};
  const reason = textOf(req.body?.reason);
  if (!/^\d{1,18}$/.test(String(order_id ?? "")) || !reason) {
    return res
      .status(400)
      .json({ success: false, message: "order_id and reason are required" });
  }

  const order = await prisma.order.findFirst({
    where: { id: BigInt(order_id), deleted_at: null },
    include: { return_request: true, shop: { select: { owner_id: true, name: true } } },
  });
  if (!order || order.user_id.toString() !== req.user.id) {
    return res.status(404).json({ success: false, message: "Order not found" });
  }
  if (order.status !== ORDER_STATUS.DELIVERED) {
    return res.status(400).json({
      success: false,
      message: "Only delivered orders can be returned",
    });
  }
  if (order.return_request) {
    return res.status(400).json({
      success: false,
      message: "A return request already exists for this order",
    });
  }
  if (new Date() > returnUntil(order)) {
    return res.status(400).json({
      success: false,
      message: `Returns are accepted for ${RETURN_WINDOW_DAYS} days after delivery`,
    });
  }

  const images = await uploadImages(req.files, "returns");
  const request = await prisma.returnRequest.create({
    data: {
      order_id: order.id,
      user_id: order.user_id,
      shop_id: order.shop_id,
      reason,
      images,
    },
  });

  writeAuditLog({
    userId: req.user.id,
    action: "RETURN_REQUEST",
    resource: "order",
    resourceId: order.id,
    ip: req.ip,
    userAgent: req.headers["user-agent"],
    metadata: { reason: request.reason },
  });

  notifyUser({
    userId: order.shop?.owner_id,
    title: "Return request ↩️",
    message: `Order ${order.order_number} has a return request: "${request.reason}"`,
    type: "ORDER",
    link: "/seller/returns",
  });

  return res.status(201).json({ success: true, data: request });
});

// GET /api/returns/shop/mine — seller: return requests for own shop
export const listShopReturns = asyncHandler(async (req, res) => {
  if (!req.shop) {
    return res
      .status(400)
      .json({ success: false, message: "No shop attached to this account" });
  }
  const { status } = req.query;
  const requests = await prisma.returnRequest.findMany({
    where: {
      shop_id: req.shop.id,
      ...(status && { status: String(status) }),
    },
    include: {
      order: {
        select: {
          id: true,
          order_number: true,
          total_amount: true,
          created_at: true,
        },
      },
      user: { select: { id: true, name: true, email: true } },
    },
    orderBy: { created_at: "desc" },
  });
  return res.json({ success: true, data: { requests } });
});

// GET /api/returns?status=&page=&limit= — admin: return requests of every shop
export const listAllReturns = asyncHandler(async (req, res) => {
  const { currentPage, perPage, skip, take } = parsePagination(req.query.page, req.query.limit);
  const where = req.query.status ? { status: String(req.query.status) } : {};
  const [total, requests] = await Promise.all([
    prisma.returnRequest.count({ where }),
    prisma.returnRequest.findMany({
      where,
      include: {
        order: { select: { id: true, order_number: true, total_amount: true, delivered_at: true } },
        user: { select: { id: true, name: true, email: true } },
        shop: { select: { id: true, name: true, slug: true } },
      },
      orderBy: { created_at: "desc" },
      skip,
      take,
    }),
  ]);
  return res.json({
    success: true,
    data: { requests, pagination: buildPaginationMeta(currentPage, perPage, total) },
  });
});

// POST /api/returns/:id/dispute — the buyer asks the marketplace to review a
// shop's refusal. Once, and only for a few days.
export const disputeReturnRequest = asyncHandler(async (req, res) => {
  const reason = textOf(req.body?.reason);
  const request = await prisma.returnRequest.findUnique({
    where: { id: BigInt(req.params.id) },
    include: { order: { select: { order_number: true } } },
  });
  if (!request || request.user_id.toString() !== req.user.id) {
    return res.status(404).json({ success: false, message: "Return request not found" });
  }
  if (!reason) {
    return res.status(400).json({ success: false, message: "reason is required" });
  }

  const claimed = await prisma.returnRequest.updateMany({
    where: {
      id: request.id,
      status: RETURN_STATUS.REJECTED,
      disputed_at: null,
      resolved_at: { gte: new Date(Date.now() - DISPUTE_WINDOW_DAYS * 86_400_000) },
    },
    data: { status: RETURN_STATUS.DISPUTED, dispute_reason: reason, disputed_at: new Date() },
  });
  if (claimed.count === 0) {
    return res.status(409).json({
      success: false,
      message: `Only a refused return can be disputed, once, within ${DISPUTE_WINDOW_DAYS} days`,
    });
  }

  writeAuditLog({
    userId: req.user.id,
    action: "RETURN_DISPUTE",
    resource: "order",
    resourceId: request.order_id,
    ip: req.ip,
    userAgent: req.headers["user-agent"],
    metadata: { reason },
  });
  notifyAdmins({
    title: "Return disputed",
    message: `The buyer disputes the refused return of order ${request.order.order_number}: "${reason}"`,
    type: "ORDER",
  });
  return res.json({
    success: true,
    data: await prisma.returnRequest.findUnique({ where: { id: request.id } }),
  });
});

// PATCH /api/returns/:id/resolve — seller (own shop) or admin approves/rejects.
// Approving restocks the items, marks the order "returned" and owes the buyer a refund.
// A disputed request is decided by an admin only, and that decision is final.
export const resolveReturnRequest = asyncHandler(async (req, res) => {
  const { action } = req.body || {};
  const note = textOf(req.body?.note);
  if (!["approve", "reject"].includes(action)) {
    return res
      .status(400)
      .json({ success: false, message: "action must be approve or reject" });
  }
  if (action === "reject" && !note) {
    return res
      .status(400)
      .json({ success: false, message: "A reason is required to reject a return" });
  }

  const request = await prisma.returnRequest.findUnique({
    where: { id: BigInt(req.params.id) },
    include: { order: { include: { order_items: true } } },
  });
  if (!request) {
    return res
      .status(404)
      .json({ success: false, message: "Return request not found" });
  }
  const isAdmin = req.user.role === ROLES.ADMIN;
  if (!isAdmin && request.shop_id.toString() !== req.shop?.id?.toString()) {
    return res.status(403).json({ success: false, message: "Not authorized" });
  }
  if (request.status === RETURN_STATUS.DISPUTED && !isAdmin) {
    return res
      .status(403)
      .json({ success: false, message: "The marketplace is reviewing this return" });
  }
  if (![RETURN_STATUS.PENDING, RETURN_STATUS.DISPUTED].includes(request.status)) {
    return res
      .status(400)
      .json({ success: false, message: "Request already resolved" });
  }

  let updated;
  try {
    updated = await withTxConflictRetry(() => prisma.$transaction(async (tx) => {
      // Re-check status atomically - closes the gap between the read
      // above and this write so two concurrent resolutions of the same
      // request (e.g. a seller double-clicking Approve) can't both
      // restock/revert points for the same order.
      const claimed = await tx.returnRequest.updateMany({
        where: { id: request.id, status: request.status },
        data: {
          status:
            action === "approve"
              ? RETURN_STATUS.APPROVED
              : RETURN_STATUS.REJECTED,
          resolution_note: note || null,
          resolved_at: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw new Error("RETURN_ALREADY_RESOLVED");
      }
      if (action === "approve") {
        await restockOrderItems(tx, request.order.order_items);
        // Returned goods also claw back the loyalty points they earned
        await revertPointsForOrder(tx, request.user_id, request.order_id);
        await tx.order.update({
          where: { id: request.order_id },
          data: { status: ORDER_STATUS.RETURNED },
        });
        await onOrderReturned(tx, request.order);
        // Cash orders too: the buyer paid the carrier
        const payment = await tx.payment.findFirst({
          where: { order_group_id: request.order.order_group_id, status: PAYMENT_STATUS.PAID },
          select: { id: true },
        });
        await oweRefund(tx, {
          orderGroupId: request.order.order_group_id,
          orderId: request.order_id,
          paymentId: payment?.id,
          userId: request.user_id,
          amount: request.order.total_amount,
          reason: "returned",
        });
      }
      return tx.returnRequest.findUniqueOrThrow({ where: { id: request.id } });
    }));
  } catch (err) {
    if (err.message === "RETURN_ALREADY_RESOLVED") {
      return res
        .status(409)
        .json({ success: false, message: "Request already resolved" });
    }
    if (isTxConflict(err)) {
      return res
        .status(409)
        .json({ success: false, message: "Busy right now. Please try again." });
    }
    throw err;
  }

  writeAuditLog({
    userId: req.user.id,
    action: action === "approve" ? "RETURN_APPROVE" : "RETURN_REJECT",
    resource: "order",
    resourceId: request.order_id,
    ip: req.ip,
    userAgent: req.headers["user-agent"],
    metadata: { note: note || null },
  });

  notifyUser({
    userId: request.user_id,
    title:
      action === "approve" ? "Return approved ✅" : "Return rejected",
    message:
      action === "approve"
        ? `Your return for order ${request.order.order_number} was approved. ${
            request.order.payment_method === "cod"
              ? "Open the order and tell us which bank account should receive your refund."
              : "We will send your refund and let you know."
          }`
        : `Your return for order ${request.order.order_number} was rejected${
            note ? `: ${note}` : "."
          }`,
    type: "ORDER",
    link: `/profile?tab=orders&order=${request.order_id}`,
  });

  return res.json({ success: true, data: updated });
});
