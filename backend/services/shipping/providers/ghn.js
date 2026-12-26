// GHN adapter (docs: https://developer.ghn.vn). Checked against the real sandbox on 2026-12-26 with
// `npm run ghn:smoke` (scripts/ghn-smoke.js): quote, create, status, cancel.
//
// GHN keeps two address schemes side by side, and every address of a request says which one it uses:
// - New (province -> ward, since 07/2025): v3 master data, rows { _id, name, extension_names }.
//   Orders take the ward `_id` as from/to_ward_id_v2 with is_new_from/to_address: true, no district.
// - Old (province -> district -> ward): v2 master data, rows { ProvinceID, ProvinceName, NameExtension }.
//   Orders take from/to_district_id and from/to_ward_code.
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

// --- Old addresses, v2 (province -> district -> ward) ---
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
  return { districtId: dist.DistrictID, wardCode: ward?.WardCode };
};

// --- New addresses, v3 (province -> ward) ---
// Do not trust the page size: GHN may cap the limit below 200 or ignore the offset. So the offset
// grows by the rows received, wards are kept by _id, and an empty page or one without new wards
// ends the loop. WARD_MAX_PAGES is only the last stop.
const WARD_PAGE = 200;
const WARD_MAX_PAGES = 50;
const v3Wards = (provinceId) =>
  cached(`v3wards:${provinceId}`, async () => {
    const byId = new Map();
    let offset = 0;
    for (let page = 0; page < WARD_MAX_PAGES; page++) {
      const body = { province_id: provinceId, offset, limit: WARD_PAGE };
      const rows = (await call("v3/master-data/ward/all-by-province-id", body, "POST", QUOTE_TIMEOUT_MS)).data || [];
      const before = byId.size;
      for (const r of rows) if (r?._id != null && !byId.has(r._id)) byId.set(r._id, r);
      if (rows.length === 0 || byId.size === before) break;
      offset += rows.length;
    }
    return [...byId.values()];
  });

// Compares with sameAdminName (no accents or prefixes) on the name and extension_names.
// Several hits (such as "Tân Thành"/"Tân Thạnh" without accents): the one with the same accents wins
// (sameAccentedAdminName); still unclear is an error, never a guess.
const pickByName = (list, name) => {
  const namesOf = (x) => [x.name, ...(x.extension_names || [])].filter(Boolean);
  const hits = list.filter((x) => namesOf(x).some((n) => sameAdminName(n, name)));
  if (hits.length <= 1) return hits[0];
  const exact = hits.filter((x) => namesOf(x).some((n) => sameAccentedAdminName(n, name)));
  if (exact.length === 1) return exact[0];
  throw new AppError(`GHN: ten "${name}" mo ho, khop nhieu don vi`, 502);
};

const resolveV3 = async (addr) => {
  if (!addr.ward) throw new AppError("GHN: dia chi thieu phuong/xa", 502);
  const provinces = await master("v3/master-data/province/all", undefined, "GET");
  const prov = pickByName(provinces, addr.province);
  if (!prov) throw new AppError("GHN: khong tim thay tinh/thanh", 502);
  const ward = pickByName(await v3Wards(prov._id), addr.ward);
  if (!ward) throw new AppError("GHN: khong tim thay phuong/xa", 502);
  return { wardId: ward._id };
};

/**
 * GHN ids of an address. An old address (district, no ward_code) goes through v2 and may lack the
 * ward; any other one goes through v3 and needs it.
 * @returns {Promise<{ wardId: number } | { districtId: number, wardCode?: string }>}
 */
export const resolveAddress = async (addr = {}) =>
  addr.district && !addr.ward_code ? resolveLegacy(addr) : resolveV3(addr);

/** Request fields of one side ("from" or "to") of a quote or an order. */
const addressIds = async (side, addr) => {
  const { wardId, districtId, wardCode } = await resolveAddress(addr);
  return wardId
    ? { [`${side}_ward_id_v2`]: wardId, [`is_new_${side}_address`]: true }
    : { [`${side}_district_id`]: districtId, [`${side}_ward_code`]: wardCode };
};
// Without a pickup point from_* stays empty: GHN uses the address of the registered shop
const routeIds = async (from, to) =>
  Object.assign({}, ...(await Promise.all([addressIds("to", to), from?.province ? addressIds("from", from) : {}])));

export default {
  name: "ghn",
  async quote({ from, to, weightGrams, codVnd = 0, valueVnd = 0 }) {
    const ids = await routeIds(from, to);
    const r = await call(
      "v2/shipping-order/fee",
      {
        service_type_id: 2,
        ...ids,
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
    const ids = await routeIds(from, to);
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
      ...ids,
      to_name: receiver.name,
      to_phone: receiver.phone,
      to_address: to.address,
      to_ward_name: to.ward,
      to_district_name: to.district,
      to_province_name: to.province,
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
