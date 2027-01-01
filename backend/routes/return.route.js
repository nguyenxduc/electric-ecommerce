import express from "express";
import {
  createReturnRequest,
  disputeReturnRequest,
  listAllReturns,
  listShopReturns,
  resolveReturnRequest,
} from "../controllers/return.controller.js";
import {
  adminRoute,
  protectRoute,
  sellerRoute,
} from "../middleware/auth.middleware.js";

import { imageUpload } from "../middleware/upload.middleware.js";
import { registerIdParams } from "../middleware/validateId.middleware.js";

const router = express.Router();
registerIdParams(router);

// Buyer requests a return on a delivered order
router.post("/", protectRoute, imageUpload, createReturnRequest);
router.post("/:id/dispute", protectRoute, disputeReturnRequest);

// Admin: requests of every shop
router.get("/", protectRoute, adminRoute, listAllReturns);

// Seller inbox (own shop); admins pass sellerRoute too
router.get("/shop/mine", protectRoute, sellerRoute, listShopReturns);

// Seller (own shop) or admin resolves
router.patch("/:id/resolve", protectRoute, sellerRoute, resolveReturnRequest);

export default router;
