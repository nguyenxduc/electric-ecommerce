import express from "express";
import fs from "node:fs";
import {
  applyForShop,
  getMyShop,
  updateMyShop,
  listShops,
  getShopBySlug,
  adminListShops,
  approveShop,
  rejectShop,
  suspendShop,
  adminUpdateShopTax,
} from "../controllers/shop.controller.js";
import { follow, unfollow, myFollowedShops } from "../controllers/shopFollow.controller.js";
import { getProductsByShop } from "../controllers/product.controller.js";
import { protectRoute, adminRoute } from "../middleware/auth.middleware.js";
import {
  getMyShopVerification,
  getShopIdentity,
  startMyShopVerification,
  submitMyShopDocuments,
} from "../controllers/kyc.controller.js";
import { DOCUMENT_KINDS } from "../services/kyc/documents.js";
import { optionalAuth } from "../middleware/optionalAuth.middleware.js";
import multer from "multer";
import { registerIdParams } from "../middleware/validateId.middleware.js";

const router = express.Router();
registerIdParams(router);

// One jpg/png/webp per field; multer errors answer 400, not 500
const namedImages = (names, maxMb, label) => {
  const upload = multer({
    storage: multer.diskStorage({}),
    limits: { fileSize: maxMb * 1024 * 1024 },
    fileFilter: (_req, file, cb) =>
      /^image\/(jpeg|png|webp)$/.test(file.mimetype)
        ? cb(null, true)
        : cb(new multer.MulterError("LIMIT_UNEXPECTED_FILE", file.fieldname)),
  }).fields(names.map((name) => ({ name, maxCount: 1 })));
  return (req, res, next) => {
    // multer does not delete its temp files: do it when the connection closes
    res.on("close", () => {
      for (const f of Object.values(req.files || {}).flat()) fs.unlink(f.path, () => {});
    });
    return upload(req, res, (err) =>
      err
        ? res.status(400).json({
            success: false,
            error:
              err.code === "LIMIT_FILE_SIZE"
                ? `Image must be ${maxMb}MB or smaller`
                : `${label} must be a JPG, PNG or WebP image`,
          })
        : next()
    );
  };
};
const shopImages = namedImages(["logo", "banner"], 2, "Logo/banner");
// Phone photos are bigger than a logo
const identityPhotos = namedImages(DOCUMENT_KINDS, 8, "Each photo");

// Admin moderation (before /:slug so "admin" isn't parsed as a slug)
router.get("/admin/all", protectRoute, adminRoute, adminListShops);
router.get("/admin/:id/identity", protectRoute, adminRoute, getShopIdentity);
router.patch("/admin/:id/approve", protectRoute, adminRoute, approveShop);
router.patch("/admin/:id/reject", protectRoute, adminRoute, rejectShop);
router.patch("/admin/:id/suspend", protectRoute, adminRoute, suspendShop);
router.patch("/:id/tax", protectRoute, adminRoute, adminUpdateShopTax);

// Seller self-service
router.post("/apply", protectRoute, shopImages, applyForShop);
router.get("/me", protectRoute, getMyShop);
router.patch("/me", protectRoute, shopImages, updateMyShop);
router.get("/me/verification", protectRoute, getMyShopVerification);
router.post("/me/verification", protectRoute, startMyShopVerification);
router.post("/me/verification/documents", protectRoute, identityPhotos, submitMyShopDocuments);

// Follow (truoc /:slug de "following" khong bi coi la slug)
router.get("/following/mine", protectRoute, myFollowedShops);
router.post("/:slug/follow", protectRoute, follow);
router.delete("/:slug/follow", protectRoute, unfollow);

// Public
router.get("/", listShops);
router.get("/:slug/products", getProductsByShop);
router.get("/:slug", optionalAuth, getShopBySlug);

export default router;
