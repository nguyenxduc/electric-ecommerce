import { asyncHandler } from "../middleware/error.middleware.js";
import * as locationService from "../services/location.service.js";

// Danh mục tĩnh, cho trình duyệt/CDN cache 1 ngày
const CACHE_HEADER = "public, max-age=86400";

export const listProvinces = asyncHandler(async (req, res) => {
  res.set("Cache-Control", CACHE_HEADER);
  res.json({ success: true, data: locationService.listProvinces() });
});

export const listWards = asyncHandler(async (req, res) => {
  const wards = locationService.listWards(req.params.code);
  if (!wards) return res.status(404).json({ success: false, message: "Province not found" });
  res.set("Cache-Control", CACHE_HEADER);
  res.json({ success: true, data: wards });
});
