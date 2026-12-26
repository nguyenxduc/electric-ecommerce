import express from "express";
import { protectRoute } from "../middleware/auth.middleware.js";
import { completeMock, shuftiCallback } from "../controllers/kyc.controller.js";

const router = express.Router();

router.post("/mock/complete", protectRoute, completeMock);
router.post("/shufti/callback", shuftiCallback);

export default router;
