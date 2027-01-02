import { asyncHandler } from "../middleware/error.middleware.js";
import { parseBankAccount } from "../lib/bankAccount.js";
import { writeAuditLog } from "../services/audit.service.js";
import { getShopPayouts, listPayouts, requestPayout, resolvePayout } from "../services/payout.service.js";
import { sendBankTransfer } from "../services/bankTransfer.service.js";

const textOf = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const audit = (req, action, payout, metadata = {}) =>
  writeAuditLog({
    userId: req.user.id,
    action,
    resource: "shop",
    resourceId: payout.shop_id,
    ip: req.ip,
    userAgent: req.headers["user-agent"],
    metadata: { payout_id: payout.id.toString(), amount: payout.amount.toString(), ...metadata },
  });

// Admins pass sellerRoute without a shop
export const requireOwnShop = (req, res, next) =>
  req.shop
    ? next()
    : res.status(400).json({ success: false, message: "No shop attached to this account" });

// GET /api/payouts/mine?page=&limit= — seller
export const getMyPayouts = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await getShopPayouts(req.shop.id, req.query) });
});

// POST /api/payouts/mine { bank_bin, bank_account_no, bank_account_name } — seller
export const createMyPayout = asyncHandler(async (req, res) => {
  const payout = await requestPayout(req.shop, parseBankAccount(req.body));
  audit(req, "PAYOUT_REQUEST", payout);
  res.status(201).json({ success: true, data: payout });
});

// GET /api/payouts?status=&page=&limit= — admin
export const getPayouts = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await listPayouts(req.query) });
});

// PATCH /api/payouts/:id/complete { reference } — admin made the transfer
export const completePayout = asyncHandler(async (req, res) => {
  const reference = textOf(req.body?.reference, 100);
  if (!reference) return res.status(400).json({ success: false, message: "reference is required" });
  const payout = await resolvePayout({ id: req.params.id, adminId: req.user.id, reference });
  audit(req, "PAYOUT_PAID", payout, { reference });
  res.json({ success: true, data: payout });
});

// POST /api/payouts/:id/transfer — admin sends the money through payOS
const TRANSFER_STATUS = { done: 200, unknown: 202, refused: 502 };
export const transferPayout = asyncHandler(async (req, res) => {
  const { outcome, message, row } = await sendBankTransfer({ kind: "payout", id: req.params.id, adminId: req.user.id });
  audit(req, "PAYOUT_TRANSFER", row, { outcome, message });
  res.status(TRANSFER_STATUS[outcome]).json({ success: outcome !== "refused", message: message ?? undefined, data: { outcome } });
});

// PATCH /api/payouts/:id/reject { note } — admin refuses, the balance is available again
export const rejectPayout = asyncHandler(async (req, res) => {
  const note = textOf(req.body?.note, 500);
  if (!note) return res.status(400).json({ success: false, message: "note is required" });
  const payout = await resolvePayout({ id: req.params.id, adminId: req.user.id, note });
  audit(req, "PAYOUT_REJECT", payout, { note });
  res.json({ success: true, data: payout });
});
