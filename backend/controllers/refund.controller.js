import { asyncHandler } from "../middleware/error.middleware.js";
import { parseBankAccount } from "../lib/bankAccount.js";
import { writeAuditLog } from "../services/audit.service.js";
import {
  completeRefund,
  listRefunds,
  refundThroughGateway,
  reopenRefund,
  setRefundBankAccount,
} from "../services/refund.service.js";
import { sendBankTransfer } from "../services/bankTransfer.service.js";

const audit = (req, action, refund, metadata = {}) =>
  writeAuditLog({
    userId: req.user.id,
    action,
    resource: refund.order_id ? "order" : "order_group",
    resourceId: refund.order_id ?? refund.order_group_id,
    ip: req.ip,
    userAgent: req.headers["user-agent"],
    metadata: { refund_id: refund.id.toString(), amount: refund.amount.toString(), ...metadata },
  });

// GET /api/refunds?status=&page=&limit= — admin
export const getRefunds = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await listRefunds(req.query) });
});

// PATCH /api/refunds/:id/complete — admin confirms the transfer was made
export const closeRefund = asyncHandler(async (req, res) => {
  const reference =
    typeof req.body?.reference === "string" ? req.body.reference.trim().slice(0, 100) : "";
  if (!reference) {
    return res.status(400).json({ success: false, message: "reference is required" });
  }
  const refund = await completeRefund({ id: req.params.id, reference, adminId: req.user.id });
  if (!refund) {
    return res
      .status(409)
      .json({ success: false, message: "This refund does not exist, is being sent, or is already done" });
  }
  audit(req, "REFUND_DONE", refund, { reference });
  res.json({ success: true, data: refund });
});

// POST /api/refunds/:id/gateway — admin sends the money back through MoMo or VNPay
const GATEWAY_STATUS = { done: 200, unknown: 202, refused: 502 };
export const sendRefund = asyncHandler(async (req, res) => {
  const { outcome, message, refund } = await refundThroughGateway({
    id: req.params.id,
    adminId: req.user.id,
  });
  audit(req, "REFUND_GATEWAY", refund, { outcome, reference: refund.reference, message });
  res.status(GATEWAY_STATUS[outcome]).json({
    success: outcome === "done",
    message: message ?? undefined,
    data: { outcome, refund },
  });
});

// POST /api/refunds/:id/transfer — admin sends the money to the buyer's bank account through payOS
export const transferRefund = asyncHandler(async (req, res) => {
  const { outcome, message, row } = await sendBankTransfer({ kind: "refund", id: req.params.id, adminId: req.user.id });
  audit(req, "REFUND_TRANSFER", row, { outcome, message });
  res.status(GATEWAY_STATUS[outcome]).json({ success: outcome !== "refused", message: message ?? undefined, data: { outcome } });
});

// PATCH /api/refunds/:id/reopen — admin checked the portal: the gateway sent nothing
export const retryRefund = asyncHandler(async (req, res) => {
  const refund = await reopenRefund(req.params.id);
  audit(req, "REFUND_REOPEN", refund);
  res.json({ success: true, data: refund });
});

// PUT /api/refunds/:id/bank-account — the buyer says where to send the money
export const saveRefundBankAccount = asyncHandler(async (req, res) => {
  const bank = parseBankAccount(req.body);
  await setRefundBankAccount({ id: req.params.id, userId: req.user.id, bank });
  res.json({ success: true, data: bank });
});
