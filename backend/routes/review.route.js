import express from "express";
import {
  createReview,
  getReviewsByProduct,
  getReviewsByUser,
  getReviewById,
  updateReview,
  deleteReview,
  getAllReviews,
  getProductReviewStats,
  getShopReviews,
  replyReview,
  deleteReviewReply,
} from "../controllers/review.controller.js";
import { protectRoute, adminRoute, sellerRoute } from "../middleware/auth.middleware.js";

import { imageUpload } from "../middleware/upload.middleware.js";
import { registerIdParams } from "../middleware/validateId.middleware.js";

const router = express.Router();
registerIdParams(router);

// Public routes (legacy)
router.get("/product/:productId", getReviewsByProduct);
router.get("/product/:productId/stats", getProductReviewStats);
router.get("/:id", getReviewById);

// Protected routes
router.post("/", protectRoute, imageUpload, createReview);
router.get("/user/reviews", protectRoute, getReviewsByUser);
router.put("/:id", protectRoute, imageUpload, updateReview);

// Seller: danh gia san pham cua shop minh + tra loi cong khai
router.get("/shop/mine", protectRoute, sellerRoute, getShopReviews);
router.put("/:id/reply", protectRoute, sellerRoute, replyReview);
router.delete("/:id/reply", protectRoute, sellerRoute, deleteReviewReply);
router.delete("/:id", protectRoute, deleteReview);

// Admin routes
router.get("/", protectRoute, adminRoute, getAllReviews);

export default router;
