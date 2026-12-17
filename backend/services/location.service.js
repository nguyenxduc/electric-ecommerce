// Danh mục đơn vị hành chính 2 cấp (tỉnh/thành → phường/xã/đặc khu, áp dụng từ
// 01/07/2025). Dữ liệu tĩnh ở data/vn-admin-units.json (xem data/README.md),
// nạp một lần lúc import và dựng Map tra theo mã.
//
// Địa chỉ có mã (province_code/ward_code) thì tên luôn là tên chuẩn của danh
// mục, nhờ đó adapter vận chuyển tra được mã GHN ổn định. Địa chỉ không mã vẫn
// được chấp nhận như cũ (tên tự do).
import { readFileSync } from "node:fs";
import { normalizeText } from "../lib/vietnamese.js";

const DATA_FILE = new URL("../data/vn-admin-units.json", import.meta.url);
const UNITS = JSON.parse(readFileSync(DATA_FILE, "utf8"));

const provinceByCode = new Map(); // code → { code, name, wards }
const wardByCode = new Map(); // code → { code, name, province_code }
for (const p of UNITS) {
  provinceByCode.set(p.code, p);
  for (const w of p.wards) wardByCode.set(w.code, { ...w, province_code: p.code });
}

const PROVINCE_LIST = UNITS.map(({ code, name }) => Object.freeze({ code, name }));

const ADMIN_PREFIX = /^(thanh pho|tinh|tp|phuong|xa|dac khu|quan|huyen|thi xa|thi tran)\s+(?=\S)/;
// Cùng danh sách tiền tố nhưng giữ dấu, dùng để phân biệt tên trùng khi bỏ dấu
const ADMIN_PREFIX_ACCENTED =
  /^(thành phố|tỉnh|tp|phường|xã|đặc khu|quận|huyện|thị xã|thị trấn)\s+(?=\S)/;

/** Dạng so khớp tên đơn vị hành chính: bỏ dấu, chữ thường, bỏ tiền tố "Tỉnh", "Phường"... */
export const normalizeAdminName = (s) => normalizeText(s).replace(ADMIN_PREFIX, "");

// Khoá giữ dấu: "Xã Thanh An" và "Xã Thạnh An" (TP.HCM) trùng nhau sau
// normalizeAdminName nên cần thêm bước này để không chọn nhầm.
const accentedKey = (s) =>
  String(s ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(ADMIN_PREFIX_ACCENTED, "");

const buildIndex = (units) => {
  const index = new Map(); // normalizeAdminName → [unit]
  for (const u of units) {
    const key = normalizeAdminName(u.name);
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(u);
  }
  return index;
};

const provinceIndex = buildIndex(UNITS);
const wardIndexByProvince = new Map(UNITS.map((p) => [p.code, buildIndex(p.wards)]));

// Trả mã khi khớp duy nhất; nhiều ứng viên thì so thêm theo dấu, vẫn mơ hồ → null
const pickCode = (index, name) => {
  if (!name || typeof name !== "string") return null;
  const candidates = index.get(normalizeAdminName(name));
  if (!candidates) return null;
  if (candidates.length === 1) return candidates[0].code;
  const key = accentedKey(name);
  const exact = candidates.filter((u) => accentedKey(u.name) === key);
  return exact.length === 1 ? exact[0].code : null;
};

/** 34 tỉnh/thành theo thứ tự trong file dữ liệu. */
export const listProvinces = () => PROVINCE_LIST.map((p) => ({ ...p }));

/** Phường/xã của một tỉnh; null nếu mã tỉnh không tồn tại. */
export const listWards = (provinceCode) => {
  const province = provinceByCode.get(String(provinceCode ?? ""));
  return province ? province.wards.map(({ code, name }) => ({ code, name })) : null;
};

/** Đoán mã từ tên tự do (địa chỉ cũ). Không chắc chắn thì trả null. */
export const matchByName = ({ province, ward } = {}) => {
  const province_code = pickCode(provinceIndex, province);
  const ward_code = province_code ? pickCode(wardIndexByProvince.get(province_code), ward) : null;
  return { province_code, ward_code };
};

const hasValue = (v) => v !== undefined && v !== null && v !== "";

/**
 * Kiểm và chuẩn hoá mã địa chỉ trong `input`, chỉ đụng tới 4 khoá được chỉ định
 * (dùng chung cho UserAddress, Shop pickup_* và shipping_address của đơn).
 * - Có mã phường: mã phải tồn tại và thuộc mã tỉnh (nếu gửi); thiếu mã tỉnh thì suy ra từ phường.
 * - Chỉ có mã tỉnh: tên tỉnh chuẩn, ward_code = null, giữ tên phường như gửi.
 * - Có tên mà không mã: đặt hai mã null (hành vi cũ, tên tự do).
 * - Không có gì: trả nguyên.
 * Không mutate input.
 */
export const applyAddressCodes = (input, { provinceKey, wardKey, provinceCodeKey, wardCodeKey }) => {
  const data = { ...input };
  const provinceCode = data[provinceCodeKey];
  const wardCode = data[wardCodeKey];

  if (hasValue(wardCode)) {
    const ward = wardByCode.get(String(wardCode));
    if (!ward) return { ok: false, message: `Unknown ${wardCodeKey}` };
    if (hasValue(provinceCode)) {
      if (!provinceByCode.has(String(provinceCode))) {
        return { ok: false, message: `Unknown ${provinceCodeKey}` };
      }
      if (ward.province_code !== String(provinceCode)) {
        return { ok: false, message: `${wardCodeKey} does not belong to ${provinceCodeKey}` };
      }
    }
    const province = provinceByCode.get(ward.province_code);
    data[provinceCodeKey] = province.code;
    data[provinceKey] = province.name;
    data[wardCodeKey] = ward.code;
    data[wardKey] = ward.name;
    return { ok: true, data };
  }

  if (hasValue(provinceCode)) {
    const province = provinceByCode.get(String(provinceCode));
    if (!province) return { ok: false, message: `Unknown ${provinceCodeKey}` };
    data[provinceCodeKey] = province.code;
    data[provinceKey] = province.name;
    data[wardCodeKey] = null;
    return { ok: true, data };
  }

  if (hasValue(data[provinceKey]) || hasValue(data[wardKey])) {
    data[provinceCodeKey] = null;
    data[wardCodeKey] = null;
  }
  return { ok: true, data };
};
