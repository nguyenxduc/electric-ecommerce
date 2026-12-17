// Adapter GHN theo tai lieu cong khai (https://api.ghn.vn). CHUA kiem chung voi
// sandbox that vi khong co credential: kiem tra lai truoc khi bat o production
// bang `npm run ghn:smoke` (scripts/ghn-smoke.js) voi token sandbox.
//
// Gia dinh ve API GHN (CHUA KIEM CHUNG, doi chieu lai khi chay ghn:smoke):
// - GET  shiip/public-api/v3/master-data/province/all
//        -> data: [{ ProvinceID, ProvinceName, NameExtension? }]  (34 tinh sau 07/2025)
// - POST shiip/public-api/v3/master-data/ward/all-by-province-id
//        { province_id, offset, limit: 200 }, lap toi khi trang rong / khong them ma moi
//        -> data: [{ WardCode, WardName, DistrictID?, NameExtension? }]
// - POST v2/shipping-order/fee va v2/shipping-order/create van can
//        to_district_id/to_ward_code va from_district_id/from_ward_code (id quan cu
//        GHN giu noi bo, lay tu DistrictID cua phuong v3).
// - Dia chi cu (co quan/huyen, khong ward_code) van tra bang v2:
//        master-data/province -> master-data/district -> master-data/ward.
import { callCarrier, norm } from "./http.js";
import { AppError } from "../../../middleware/error.middleware.js";
import { sameAccentedAdminName, sameAdminName } from "../../location.service.js";

const base = () => process.env.GHN_API_BASE || "https://dev-online-gateway.ghn.vn";
const headers = () => {
  if (!process.env.GHN_TOKEN || !process.env.GHN_SHOP_ID) {
    throw new AppError("GHN chua cau hinh GHN_TOKEN/GHN_SHOP_ID", 502);
  }
  return { Token: process.env.GHN_TOKEN, ShopId: process.env.GHN_SHOP_ID };
};
const call = (path, body, method = "POST", timeoutMs) =>
  callCarrier("GHN", `${base()}/shiip/public-api/${path}`, { method, headers: headers(), body, timeoutMs });

// Master data tinh/huyen/xa gan nhu khong doi: cache RAM 24h, bao gia (checkout) khong goi lai moi lan.
// shortcut: cache theo process, khong chia se giua worker, du dung vi du lieu nho.
const MASTER_TTL_MS = 24 * 60 * 60 * 1000;
const QUOTE_TIMEOUT_MS = 5000;
const masterCache = new Map();
// Cache promise (khong chi ket qua) de from/to tra song song cung tinh chi goi API mot lan;
// loi thi xoa khoi cache de lan sau goi lai.
const cached = (key, load) => {
  const hit = masterCache.get(key);
  if (hit && hit.exp > Date.now()) return hit.data;
  const data = load();
  masterCache.set(key, { data, exp: Date.now() + MASTER_TTL_MS });
  data.catch(() => masterCache.get(key)?.data === data && masterCache.delete(key));
  return data;
};
const master = (path, body, method) =>
  cached(`${path}:${JSON.stringify(body ?? "")}`, async () => (await call(path, body, method, QUOTE_TIMEOUT_MS)).data || []);

const STATUS = {
  ready_to_pick: "created",
  picking: "picking",
  money_collect_picking: "picking",
  picked: "in_transit",
  storing: "in_transit",
  transporting: "in_transit",
  sorting: "in_transit",
  delivering: "in_transit",
  money_collect_delivering: "in_transit",
  delivered: "delivered",
  delivery_fail: "failed",
  waiting_to_return: "failed",
  return: "failed",
  return_transporting: "failed",
  returned: "returned",
  cancel: "cancelled",
};
export const ghnMapStatus = (s) => STATUS[String(s || "").toLowerCase()] || null;

// Phi GHN can id quan/phuong: tra cuu theo ten roi lay id (duong v2 cho dia chi cu)
const findByName = (list, key, name) =>
  list.find((x) => norm(x[key]) === norm(name)) ||
  list.find((x) => (x.NameExtension || []).some((n) => norm(n) === norm(name)));

const resolveLegacy = async (addr) => {
  const provinces = await master("master-data/province", undefined, "GET");
  const prov = findByName(provinces, "ProvinceName", addr.province);
  if (!prov) throw new AppError("GHN: khong tim thay tinh/thanh", 502);
  const districts = await master("master-data/district", { province_id: prov.ProvinceID });
  const dist = findByName(districts, "DistrictName", addr.district);
  if (!dist) throw new AppError("GHN: khong tim thay quan/huyen", 502);
  const wards = await master("master-data/ward", { district_id: dist.DistrictID });
  const ward = findByName(wards, "WardName", addr.ward);
  return { provinceId: prov.ProvinceID, districtId: dist.DistrictID, wardCode: ward?.WardCode };
};

// --- Duong v3 (tinh -> phuong) ---
// Khong tin vao kich thuoc trang: GHN co the gioi han limit thap hon 200 (trang
// dau "ngan" nhung chua het) hoac bo qua offset (trang nao cung giong nhau). Nen
// offset tang theo so dong thuc nhan, gom theo WardCode va dung khi trang rong
// hoac khong them ma moi; WARD_MAX_PAGES chi la chot chan cuoi.
const WARD_PAGE = 200;
const WARD_MAX_PAGES = 50;
const v3Wards = (provinceId) =>
  cached(`v3wards:${provinceId}`, async () => {
    const byCode = new Map();
    let offset = 0;
    for (let page = 0; page < WARD_MAX_PAGES; page++) {
      const body = { province_id: provinceId, offset, limit: WARD_PAGE };
      const rows = (await call("v3/master-data/ward/all-by-province-id", body, "POST", QUOTE_TIMEOUT_MS)).data || [];
      const before = byCode.size;
      for (const r of rows) if (r?.WardCode != null && !byCode.has(r.WardCode)) byCode.set(r.WardCode, r);
      if (rows.length === 0 || byCode.size === before) break;
      offset += rows.length;
    }
    return [...byCode.values()];
  });

// So ten bang sameAdminName (bo dau/tien to) tren ten chinh va NameExtension.
// Nhieu ung vien (vd "Tân Thành"/"Tân Thạnh" khi bo dau) thi uu tien ten trung
// khi giu dau (sameAccentedAdminName); van mo ho thi bao loi thay vi doan.
const unitId = (x) => x.WardCode ?? x.ProvinceID ?? x.DistrictID ?? x;
const pickByName = (list, key, name) => {
  const namesOf = (x) => [x[key], ...(x.NameExtension || [])].filter(Boolean);
  const matched = list.filter((x) => namesOf(x).some((n) => sameAdminName(n, name)));
  const hits = [...new Map(matched.map((x) => [unitId(x), x])).values()];
  if (hits.length <= 1) return hits[0];
  const exact = hits.filter((x) => namesOf(x).some((n) => sameAccentedAdminName(n, name)));
  if (exact.length === 1) return exact[0];
  throw new AppError(`GHN: ten "${name}" mo ho, khop nhieu don vi`, 502);
};

const resolveV3 = async (addr) => {
  if (!addr.ward) throw new AppError("GHN: dia chi thieu phuong/xa", 502);
  const provinces = await master("v3/master-data/province/all", undefined, "GET");
  const prov = pickByName(provinces, "ProvinceName", addr.province);
  if (!prov) throw new AppError("GHN: khong tim thay tinh/thanh", 502);
  const ward = pickByName(await v3Wards(prov.ProvinceID), "WardName", addr.ward);
  if (!ward) throw new AppError("GHN: khong tim thay phuong/xa", 502);
  if (!ward.DistrictID) throw new AppError("GHN: phuong/xa khong co DistrictID", 502);
  return { provinceId: prov.ProvinceID, districtId: ward.DistrictID, wardCode: ward.WardCode };
};

/**
 * Tra id tinh/quan + ma phuong GHN cho mot dia chi.
 * Dia chi cu (co district, khong ward_code) -> duong v2 nhu truoc (thieu phuong
 * thi wardCode undefined); con lai -> danh muc v3 tinh -> phuong (bat buoc co phuong).
 * @returns {Promise<{ provinceId: number, districtId: number, wardCode: string }>}
 */
export const resolveAddress = async (addr = {}) =>
  addr.district && !addr.ward_code ? resolveLegacy(addr) : resolveV3(addr);

// Khong co diem gui thi bo trong from_*: GHN dung dia chi cua shop da dang ky
const fromIds = async (from) => {
  if (!from?.province) return {};
  const f = await resolveAddress(from);
  return { from_district_id: f.districtId, from_ward_code: f.wardCode };
};

export default {
  name: "ghn",
  async quote({ from, to, weightGrams, codVnd = 0, valueVnd = 0 }) {
    const [d, f] = await Promise.all([resolveAddress(to), fromIds(from)]);
    const r = await call(
      "v2/shipping-order/fee",
      {
        service_type_id: 2,
        ...f,
        to_district_id: d.districtId,
        to_ward_code: d.wardCode,
        weight: weightGrams,
        insurance_value: Math.min(valueVnd, 5_000_000),
        cod_value: codVnd,
      },
      "POST",
      QUOTE_TIMEOUT_MS
    );
    const feeVnd = Number(r.data?.total);
    // Thieu/<=0 la loi bao gia: nem de checkout dung phi co dinh thay vi free ship
    if (!(feeVnd > 0)) throw new AppError(`GHN: ${r.message || "bao phi that bai"}`, 502);
    return { feeVnd };
  },
  async createShipment({ order, shop, from, to, weightGrams, codVnd, items, receiver }) {
    const [d, f] = await Promise.all([resolveAddress(to), fromIds(from)]);
    const r = await call("v2/shipping-order/create", {
      payment_type_id: 1, // shop tra phi, nguoi nhan chi tra COD
      service_type_id: 2,
      required_note: "KHONGCHOXEMHANG",
      client_order_code: String(order.order_number || order.id),
      from_name: shop.name,
      from_phone: shop.contact_phone,
      from_address: from.address,
      from_ward_name: from.ward,
      from_district_name: from.district,
      from_province_name: from.province,
      ...f,
      to_name: receiver.name,
      to_phone: receiver.phone,
      to_address: to.address,
      to_ward_name: to.ward,
      to_district_name: to.district,
      to_province_name: to.province,
      to_district_id: d.districtId,
      to_ward_code: d.wardCode,
      weight: weightGrams,
      cod_amount: codVnd,
      items: items.map((i) => ({ name: i.name, quantity: i.quantity, weight: i.weight })),
    });
    const out = r.data || {};
    if (!out.order_code) throw new AppError(`GHN: ${r.message || "tao van don that bai"}`, 502);
    return { trackingCode: out.order_code, feeVnd: Number(out.total_fee) || 0, labelUrl: null, raw: out };
  },
  async cancelShipment(s) {
    await call("v2/switch-status/cancel", { order_codes: [s.tracking_code] });
  },
  async getLabelUrl(s) {
    const r = await call("v2/a5/gen-token", { order_codes: [s.tracking_code] });
    return r.data?.token ? `${base()}/a5/public-api/printA5?token=${r.data.token}` : null;
  },
  async getStatus(s, { timeoutMs } = {}) {
    const r = await call("v2/shipping-order/detail", { order_code: s.tracking_code }, "POST", timeoutMs);
    return { status: ghnMapStatus(r.data?.status), description: r.data?.status, raw: r.data };
  },
  mapStatus: ghnMapStatus,
  parseWebhook: (b) => ({
    trackingCode: b?.OrderCode,
    status: ghnMapStatus(b?.Status),
    description: b?.Description || b?.Reason || b?.Status,
    raw: b,
  }),
};
