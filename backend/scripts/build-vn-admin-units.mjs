// Dựng lại backend/data/vn-admin-units.json từ bộ dữ liệu đơn vị hành chính
// 2 cấp (tỉnh → phường/xã, áp dụng từ 01/07/2025) của
// thanglequoc/vietnamese-provinces-database (giấy phép MIT).
//
// Công cụ cho dev, không chạy lúc khởi động server; file JSON sinh ra được commit.
// Chạy: cd backend && node scripts/build-vn-admin-units.mjs
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const SOURCE_URL =
  "https://raw.githubusercontent.com/thanglequoc/vietnamese-provinces-database/master/json/vn_only_simplified_json_generated_data_vn_units_minified.json";
const OUT_FILE = fileURLToPath(new URL("../data/vn-admin-units.json", import.meta.url));

const res = await fetch(SOURCE_URL);
if (!res.ok) throw new Error(`Tải dữ liệu thất bại: HTTP ${res.status}`);
const raw = await res.json();
if (!Array.isArray(raw)) throw new Error("Dữ liệu nguồn không phải mảng tỉnh");

const provinces = raw.map((p) => ({
  code: String(p.Code),
  name: String(p.FullName),
  wards: (p.Wards ?? []).map((w) => ({ code: String(w.Code), name: String(w.FullName) })),
}));

// JSON gọn, mỗi tỉnh một dòng để diff dễ đọc
const body = `[\n${provinces.map((p) => JSON.stringify(p)).join(",\n")}\n]\n`;
await writeFile(OUT_FILE, body, "utf8");

const wardCount = provinces.reduce((n, p) => n + p.wards.length, 0);
console.log(`${provinces.length} tinh, ${wardCount} phuong/xa`);
