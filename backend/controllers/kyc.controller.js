// Xac minh danh tinh chu shop (KYC). Logic nam o services/kyc.
import { asyncHandler } from "../middleware/error.middleware.js";
import {
  getMyVerification,
  startMyVerification,
  completeMockVerification,
  handleShuftiCallback,
} from "../services/kyc/index.js";

const frontendUrl = () => (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/$/, "");

// GET /api/shops/me/verification
export const getMyShopVerification = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await getMyVerification(req.user.id) });
});

// POST /api/shops/me/verification
export const startMyShopVerification = asyncHandler(async (req, res) => {
  const data = await startMyVerification(req.user, {
    redirectUrl: `${frontendUrl()}/profile?tab=seller&kyc=done`,
  });
  res.status(201).json({ success: true, data });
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
