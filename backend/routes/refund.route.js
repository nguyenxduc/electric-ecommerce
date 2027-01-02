import express from "express";
import {
  closeRefund,
  getRefunds,
  retryRefund,
  saveRefundBankAccount,
  sendRefund,
  transferRefund,
} from "../controllers/refund.controller.js";
import { adminRoute, protectRoute } from "../middleware/auth.middleware.js";
import { registerIdParams } from "../middleware/validateId.middleware.js";

const router = express.Router();
registerIdParams(router);
router.use(protectRoute);

// Buyer: own refund only (checked in the service)
router.put("/:id/bank-account", saveRefundBankAccount);

router.use(adminRoute);
router.get("/", getRefunds);
router.patch("/:id/complete", closeRefund);
router.post("/:id/gateway", sendRefund);
router.post("/:id/transfer", transferRefund);
router.patch("/:id/reopen", retryRefund);

export default router;
