// Xac minh danh tinh chu shop (KYC). Logic nam o services/kyc.
import { asyncHandler } from "../middleware/error.middleware.js";
import {
  getMyVerification,
  startMyVerification,
  completeMockVerification,
  handleShuftiCallback,
  submitMyDocuments,
} from "../services/kyc/index.js";
import { DOCUMENT_KINDS, getShopDocuments } from "../services/kyc/documents.js";

// GET /api/shops/me/verification
export const getMyShopVerification = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await getMyVerification(req.user.id) });
});

// POST /api/shops/me/verification
export const startMyShopVerification = asyncHandler(async (req, res) => {
  const data = await startMyVerification(req.user);
  res.status(201).json({ success: true, data });
});

// POST /api/shops/me/verification/documents  multipart: front, back (optional), selfie
export const submitMyShopDocuments = asyncHandler(async (req, res) => {
  const files = Object.fromEntries(DOCUMENT_KINDS.map((k) => [k, req.files?.[k]?.[0]?.path]));
  res.status(201).json({ success: true, data: await submitMyDocuments(req.user, files) });
});

// GET /api/shops/admin/:id/identity - admin looks at the photos
export const getShopIdentity = asyncHandler(async (req, res) => {
  const audit = { userId: req.user.id, ip: req.ip, userAgent: req.headers["user-agent"] };
  res.set("Cache-Control", "no-store").json({ success: true, data: await getShopDocuments(req.params.id, audit) });
});

// POST /api/kyc/mock/complete  { reference, outcome, reason? }
export const completeMock = asyncHandler(async (req, res) => {
  const { reference, outcome, reason } = req.body || {};
  res.json({ success: true, data: await completeMockVerification(req.user.id, { reference, outcome, reason }) });
});

// POST /api/kyc/shufti/callback (public, xac thuc bang header Signature)
export const shuftiCallback = asyncHandler(async (req, res) => {
  const data = await handleShuftiCallback(req.rawBody, req.get("signature"));
  res.json({ success: true, data });
});
