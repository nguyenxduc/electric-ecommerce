// Danh mục đơn vị hành chính 2 cấp (tỉnh/thành → phường/xã/đặc khu, áp dụng từ
// 01/07/2025). Dữ liệu tĩnh ở data/vn-admin-units.json (xem data/README.md),
// nạp một lần lúc import và dựng Map tra theo mã.
//
// Địa chỉ có mã (province_code/ward_code) thì tên luôn là tên chuẩn của danh
// mục, nhờ đó adapter vận chuyển tra được mã GHN ổn định. Địa chỉ không mã vẫn
// được chấp nhận như cũ (tên tự do).
import { readFileSync } from "node:fs";
import { deaccent, normalizeText } from "../lib/vietnamese.js";

const DATA_FILE = new URL("../data/vn-admin-units.json", import.meta.url);
const UNITS = JSON.parse(readFileSync(DATA_FILE, "utf8"));

const provinceByCode = new Map(); // code → { code, name, wards }
const wardByCode = new Map(); // code → { code, name, province_code }
for (const p of UNITS) {
  provinceByCode.set(p.code, p);
  for (const w of p.wards) wardByCode.set(w.code, { ...w, province_code: p.code });
}

const PROVINCE_LIST = UNITS.map(({ code, name }) => Object.freeze({ code, name }));

// Tiền tố hành chính: [dạng có dấu, dạng không dấu]. Phải so theo dấu vì nhiều
// tên thật bắt đầu bằng chữ trùng tiền tố khi bỏ dấu: "Phương Liệt" (≠ Phường),
// "Quan Sơn" (≠ Quận), "Tịnh Biên"/"Tĩnh Túc" (≠ Tỉnh), "Xa Dung"/"Xà Phiên" (≠ Xã).
const ADMIN_PREFIXES = [
  ["thành phố", "thanh pho"],
  ["tỉnh", "tinh"],
  ["phường", "phuong"],
  ["xã", "xa"],
  ["đặc khu", "dac khu"],
  ["quận", "quan"],
  ["huyện", "huyen"],
  ["thị xã", "thi xa"],
  ["thị trấn", "thi tran"],
  ["tp", "tp"],
];

// Chữ thường, NFC (gộp ký tự tổ hợp), bỏ dấu câu, gom khoảng trắng; vẫn giữ dấu
const lowerKeepAccents = (s) =>
  String(s ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

// Tách tiền tố. sure = chắc chắn là tiền tố (khớp đúng dạng có dấu, hoặc cả
// chuỗi không dấu nên không phân biệt được). asciiHit = khớp dạng không dấu,
// tức có thể là tên thật ("Quan Sơn") hoặc tiền tố gõ không dấu.
const splitPrefix = (s) => {
  const text = lowerKeepAccents(s);
  const allAscii = deaccent(text) === text;
  for (const [accented, ascii] of ADMIN_PREFIXES) {
    for (const form of accented === ascii ? [accented] : [accented, ascii]) {
      if (text.length > form.length + 1 && text.startsWith(`${form} `)) {
        const rest = text.slice(form.length + 1);
        const exactAccent = form === accented;
        return { text, rest, sure: exactAccent || allAscii, asciiHit: !exactAccent || accented === ascii };
      }
    }
  }
  return { text, rest: null, sure: false, asciiHit: false };
};

/**
 * Khoá so khớp chính của tên đơn vị hành chính: bỏ dấu, chữ thường, bỏ tiền tố
 * "Tỉnh", "Phường"... chỉ khi chắc là tiền tố. "Phường Phương Liệt" và
 * "Phương Liệt" cùng ra "phuong liet"; "Tịnh Biên" ra "tinh bien".
 * Chuỗi hoàn toàn không dấu ("phuong liet") vẫn bị coi là có tiền tố; dùng
 * adminNameKeys/sameAdminName để xét cả hai khả năng.
 */
export const normalizeAdminName = (s) => {
  const { text, rest, sure } = splitPrefix(s);
  return normalizeText(sure ? rest : text);
};

/** Mọi khoá có thể của một tên (khoá chính + dạng còn/bỏ tiền tố khi mơ hồ). */
export const adminNameKeys = (s) => {
  const { text, rest, asciiHit } = splitPrefix(s);
  const keys = new Set([normalizeAdminName(s)]);
  if (asciiHit) {
    keys.add(normalizeText(rest));
    keys.add(normalizeText(text));
  }
  keys.delete("");
  return [...keys];
};

/** Hai tên chỉ cùng một đơn vị (bỏ qua dấu và tiền tố). Dùng cho đối chiếu tên GHN. */
export const sameAdminName = (a, b) => {
  const keysB = new Set(adminNameKeys(b));
  return adminNameKeys(a).some((k) => keysB.has(k));
};

// Khoá giữ dấu: "Xã Thanh An" và "Xã Thạnh An" (TP.HCM) trùng nhau khi bỏ dấu
// nên cần thêm bước này để không chọn nhầm.
const accentedKey = (s) => {
  const { text, rest, sure } = splitPrefix(s);
  return sure ? rest : text;
};

/**
 * Hai tên trùng nhau khi GIỮ dấu (bỏ tiền tố chắc chắn, dấu câu, hoa/thường):
 * "Xã Tân Thạnh" = "tân thạnh" nhưng ≠ "Xã Tân Thành". Dùng để tách các ứng viên
 * mà sameAdminName coi là trùng (vd adapter GHN). Tên rỗng không trùng gì.
 */
export const sameAccentedAdminName = (a, b) => {
  const ka = accentedKey(a);
  return ka !== "" && ka === accentedKey(b);
};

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

// Gom ứng viên theo mọi khoá của tên; khớp duy nhất thì trả mã, nhiều ứng viên
// thì so thêm theo dấu (chỉ khi tên gửi có dấu), vẫn mơ hồ → null (không đoán bừa)
const pickCode = (index, name) => {
  if (!name || typeof name !== "string") return null;
  const candidates = [...new Set(adminNameKeys(name).flatMap((k) => index.get(k) ?? []))];
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0].code;
  // Gõ không dấu ("thanh an") thì không biết là "Thanh An" hay "Thạnh An"
  if (deaccent(name) === name) return null;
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
