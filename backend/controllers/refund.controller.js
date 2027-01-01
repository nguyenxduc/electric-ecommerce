import { asyncHandler } from "../middleware/error.middleware.js";
import { writeAuditLog } from "../services/audit.service.js";
import { completeRefund, listRefunds } from "../services/refund.service.js";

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
      .json({ success: false, message: "This refund does not exist or is already done" });
  }
  writeAuditLog({
    userId: req.user.id,
    action: "REFUND_DONE",
    resource: refund.order_id ? "order" : "order_group",
    resourceId: refund.order_id ?? refund.order_group_id,
    ip: req.ip,
    userAgent: req.headers["user-agent"],
    metadata: { refund_id: refund.id.toString(), amount: refund.amount.toString(), reference },
  });
  res.json({ success: true, data: refund });
});
