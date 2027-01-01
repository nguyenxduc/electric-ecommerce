import express from "express";
import { closeRefund, getRefunds } from "../controllers/refund.controller.js";
import { adminRoute, protectRoute } from "../middleware/auth.middleware.js";
import { registerIdParams } from "../middleware/validateId.middleware.js";

const router = express.Router();
registerIdParams(router);
router.use(protectRoute, adminRoute);

router.get("/", getRefunds);
router.patch("/:id/complete", closeRefund);

export default router;
