import { Router } from "express";
import {
  getBanks,
  getPaymentMethods,
  createVnpayPayment,
  createBankTransferQR,
  createMomoPayment,
  retryMomoPayment,
  momoIpnHandler,
  vnpayIpnHandler,
  vnpayReturnHandler,
} from "../controllers/payment.controller.js";
import { protectRoute } from "../middleware/auth.middleware.js";

const router = Router();

router.get("/methods", getPaymentMethods);
router.get("/banks", getBanks);
router.post("/vnpay", protectRoute, createVnpayPayment);
router.post("/momo", protectRoute, createMomoPayment);
router.post("/momo/retry", protectRoute, retryMomoPayment);
// MoMo's server calls this callback directly - must stay public (no user JWT).
router.post("/momo-ipn", momoIpnHandler);
// VNPay goi IPN bang GET tu may chu cua ho; trang /payment-result goi return kem
// query VNPay tra ve. Ca hai public: xac thuc bang chu ky HMAC, khong bang JWT.
router.get("/vnpay-ipn", vnpayIpnHandler);
router.get("/vnpay-return", vnpayReturnHandler);
router.post("/bank-transfer-qr", protectRoute, createBankTransferQR);

export default router;
