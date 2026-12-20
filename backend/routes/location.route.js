import express from "express";
import { listProvinces, listWards } from "../controllers/location.controller.js";

// Danh mục tỉnh/phường 2 cấp, công khai (form địa chỉ dùng cả khi chưa đăng nhập)
const router = express.Router();

router.get("/provinces", listProvinces);
router.get("/provinces/:code/wards", listWards);

export default router;
