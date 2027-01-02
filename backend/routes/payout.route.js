import express from "express";
import {
  completePayout,
  createMyPayout,
  getMyPayouts,
  getPayouts,
  rejectPayout,
  requireOwnShop,
  transferPayout,
} from "../controllers/payout.controller.js";
import { adminRoute, protectRoute, sellerRoute } from "../middleware/auth.middleware.js";
import { registerIdParams } from "../middleware/validateId.middleware.js";

const router = express.Router();
registerIdParams(router);
router.use(protectRoute);

// Seller: own shop
router.get("/mine", sellerRoute, requireOwnShop, getMyPayouts);
router.post("/mine", sellerRoute, requireOwnShop, createMyPayout);

router.get("/", adminRoute, getPayouts);
router.post("/:id/transfer", adminRoute, transferPayout);
router.patch("/:id/complete", adminRoute, completePayout);
router.patch("/:id/reject", adminRoute, rejectPayout);

export default router;
