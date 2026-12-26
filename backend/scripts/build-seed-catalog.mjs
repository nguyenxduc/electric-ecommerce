// Sinh du lieu seed tu catalog cong khai cua CellphoneS (chay tay, mot lan).
//
//   node scripts/build-seed-catalog.mjs            -> ghi seed/data/catalog.json
//   CPS_CACHE=/duong/dan node scripts/...          -> cache trang HTML (chay lai nhanh)
//
// Lay: ten, hang, gia (VND), thong so, mau sac, bien the dung luong va bo anh
// gallery (link anh tren CDN cua CellphoneS, khong tai anh ve). Seed chi doc file
// JSON da sinh, nen seed khong can mang va moi may ra cung mot du lieu.
// Mo ta san pham KHONG chep tu trang ban: seed tu viet tu thong so (seed/marketplaceCatalog.js).

import fs from "node:fs";
import path from "node:path";

const API = "https://api.cellphones.com.vn/v2/graphql/query";
const SITE = "https://cellphones.com.vn";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
const OUT = path.resolve(import.meta.dirname, "../seed/data/catalog.json");
const CACHE = process.env.CPS_CACHE || null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// key = danh muc cua san (seed), sub = danh muc con (ten trong seed), quota = so mau may
const SOURCES = [
  { cps: 3, key: "smartphones", quota: 70 },
  { cps: 380, key: "laptops", quota: 50 },
  { cps: 4, key: "tablets", quota: 24 },
  { cps: 265, key: "headphones", quota: 34 },
  { cps: 610, key: "smartwatches", quota: 24 },
  { cps: 1634, key: "cameras", quota: 14 },
  { cps: 2723, key: "gaming", quota: 10 },
  { cps: 122, key: "accessories", kind: "powerbank", quota: 8 },
  { cps: 483, key: "accessories", kind: "charger", quota: 8 },
  { cps: 663, key: "accessories", kind: "mouse-keyboard", quota: 12 },
];

// San pham seed goc (test bam vao): bo qua neu trung ten
const EXISTING = new Set([
  "Galaxy S24 Ultra", "iPhone 15 Pro Max", "Google Pixel 8 Pro", "Xiaomi 14",
  "MacBook Pro 16", "Dell XPS 15", "ASUS ROG Strix G16", "iPad Pro 12.9",
  "Samsung Galaxy Tab S9", "Sony WH-1000XM5", "AirPods Pro 2",
  "Samsung Galaxy Buds3 Pro", "Apple Watch Series 9", "Garmin Fenix 7",
  "Canon EOS R5", "PlayStation 5", "Xbox Series X", "Nintendo Switch OLED",
  "MagSafe Charger 15W", "Logitech MX Master 3S",
]);

async function gql(query) {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(API, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": UA },
        body: JSON.stringify({ query, variables: {} }),
      });
      const j = await r.json();
      if (j.errors) throw new Error(JSON.stringify(j.errors).slice(0, 300));
      return j.data;
    } catch (err) {
      if (attempt >= 3) throw err;
      await sleep(1500 * attempt);
    }
  }
}

async function listPage(cat, page, size = 40) {
  const data = await gql(`query { products(filter:{static:{categories:["${cat}"], province_id:30, stock:{from:0}, stock_available_id:[46,56,152,4920]}}, page:${page}, size:${size}, sort:[{view:desc}]) { general { product_id name url_path attributes review { total_count average_rating } } filterable { price special_price thumbnail } } }`);
  return data.products || [];
}

async function fetchPage(urlPath) {
  const file = CACHE && path.join(CACHE, urlPath.replace(/[^a-z0-9.-]/gi, "_"));
  if (file && fs.existsSync(file)) return fs.readFileSync(file, "utf8");
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(`${SITE}/${urlPath}`, { headers: { "user-agent": UA } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const html = await r.text();
      if (file) {
        fs.mkdirSync(CACHE, { recursive: true });
        fs.writeFileSync(file, html);
      }
      await sleep(350);
      return html;
    } catch (err) {
      if (attempt >= 3) return "";
      await sleep(1500 * attempt);
    }
  }
}

// ---------- chuan hoa ten ----------

const VN_CHARS = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
const PREFIX = /^(điện thoại|laptop|máy tính bảng|tai nghe( bluetooth| không dây| có dây| chụp tai| nhét tai| true wireless| gaming)*|đồng hồ thông minh|đồng hồ( thể thao)?|vòng đeo tay thông minh|máy ảnh( kỹ thuật số)?|máy chơi game( cầm tay)?|tay cầm chơi game|pin sạc dự phòng|pin dự phòng|sạc dự phòng|củ sạc( nhanh)?|bộ sạc|sạc|cáp sạc|bàn phím( cơ)?( gaming)?( không dây| có dây)?|chuột( gaming)?( không dây| có dây)?|combo bàn phím chuột( không dây)?)\s+/i;
const STORAGE_TOKEN = /\b(\d+(?:\.\d+)?)\s?(GB|TB)\b/gi;

// Cum tu tieng Viet co chu khong dau (thao, em, tay, nhanh, minh...) phai bo ca cum
// truoc khi loc tu co dau, khong thi con sot "thao Sony...", "em Masstel...".
const VN_PHRASES = /\b(thể thao|trẻ em|cầm tay|tay cầm|hai tay|sạc nhanh|thông minh|màn hình|chính hãng|dây cao su|cao su|dây da|kèm dây|size [sml/]+|bản quốc tế|tích hợp cáp|chống ồn|không dây|có dây|nhét tai|chụp tai)\b/gi;

function cleanName(raw) {
  let s = String(raw).split("|")[0].split(" - ")[0].trim();
  s = s.replace(PREFIX, "");
  s = s.replace(VN_PHRASES, " ").replace(/\s+da$/i, "");
  s = s.replace(/\b[A-Z0-9]{4,6}[A-Z]{2}\/A\b/g, ""); // part number Apple (MWTY3ZA/A)
  // bo tu tieng Viet (mo ta, mau sac) nhung giu ten model
  s = s
    .split(/\s+/)
    .filter((w) => !VN_CHARS.test(w) && !/^(chính|hãng|kèm|và|cho|nam|nữ|bản|phiên)$/i.test(w))
    .join(" ");
  s = s.replace(/\(\s*\)/g, "").replace(/\s{2,}/g, " ").trim();
  // ngoac le loi sau khi bo chu ("Type-C)" / "(40W 60W")
  if ((s.match(/\(/g) || []).length !== (s.match(/\)/g) || []).length) s = s.replace(/[()]/g, "");
  s = s.replace(/^(game|tay|nhanh|minh|em|thao)\s+/i, "").replace(/\s{2,}/g, " ").trim();
  return s in NAME_FIX ? NAME_FIX[s] : s;
}

// Ten sau lam sach van chua dep: sua tay (khoa = ten sau cleanName)
const NAME_FIX = {
  "Sony Playstation 5 Slim hai tay": "Sony PlayStation 5 Slim Bundle (2 Controllers)",
  "Sony Playstation 5 Slim": "Sony PlayStation 5 Slim Bundle (2 Controllers)",
  "Sony Dualsense Charging Station PS5": "Sony DualSense Charging Station for PS5",
  "ROG Xbox Ally X": "ASUS ROG Xbox Ally X",
  "Apple 40W 60W Type-C": "Apple 40W Dynamic Power Adapter (USB-C)",
  "Apple 20w USB-C Apple": "Apple 20W USB-C Power Adapter",
  "Apple Magic Keyboard + Touch 2024": "Apple Magic Keyboard with Touch ID",
  "Sony": null,
};

function baseName(name, key) {
  let s = name;
  const tokens = [...s.matchAll(STORAGE_TOKEN)].map((m) => `${m[1]}${m[2].toUpperCase()}`);
  if (["smartphones", "tablets"].includes(key)) s = s.replace(STORAGE_TOKEN, "");
  s = s.replace(/\b5G\b/g, "").replace(/\b(Wifi|WiFi|Wi-Fi)\b/g, "Wi-Fi");
  // ma SKU cuoi ten (83Y9003VVN, ZAHD0452VN, MTXV3SA/A...)
  // (chi laptop/tablet: o tai nghe, dong ho... chuoi do la ma model that, vd MDR-EX15AP)
  if (["laptops", "tablets"].includes(key))
    s = s.replace(/\s+[A-Z0-9/-]*\d[A-Z0-9/-]*[A-Z][A-Z0-9/-]*$/, (m) => (m.trim().length >= 8 ? "" : m));
  s = s.replace(/\(\s*\)/g, "").replace(/\s{2,}/g, " ").trim();
  return { base: s, tokens };
}

// ---------- mau sac ----------

const COLOR_MAP = [
  [/titan đen|titanium black|đen titan/i, "Black Titanium", "#2b2b2d"],
  [/titan trắng|trắng titan/i, "White Titanium", "#e8e6e1"],
  [/titan tự nhiên|tự nhiên/i, "Natural Titanium", "#bab4a8"],
  [/titan sa mạc|sa mạc/i, "Desert Titanium", "#bfa48f"],
  [/^titan$/i, "Titanium", "#8a8d91"],
  [/titan xanh|xanh titan/i, "Blue Titanium", "#3d4b5c"],
  [/cam vũ trụ|cam/i, "Orange", "#e8743b"],
  [/xanh đậm|xanh navy|xanh dương đậm|xanh than/i, "Deep Blue", "#1f3a5f"],
  [/băng thanh|xanh băng|xanh nhạt|xanh da trời/i, "Light Blue", "#a9c7e3"],
  [/xanh lá|xanh mint|xanh bạc hà|xanh rêu|xanh lục/i, "Green", "#4f7d5c"],
  [/xanh/i, "Blue", "#2f6fdb"],
  [/đỏ burgundy|đỏ đô|đỏ rượu/i, "Burgundy", "#6d1f2f"],
  [/đỏ/i, "Red", "#c8102e"],
  [/hồng/i, "Pink", "#f2b8c6"],
  [/tím/i, "Purple", "#7a5ba6"],
  [/vàng hồng/i, "Rose Gold", "#d9a38f"],
  [/vàng đồng|đồng/i, "Bronze", "#a97142"],
  [/vàng/i, "Gold", "#d4af37"],
  [/kem|be\b|beige/i, "Cream", "#efe6d2"],
  [/xám|ghi|graphite/i, "Gray", "#6e6e73"],
  [/bạc/i, "Silver", "#c0c0c0"],
  [/trắng/i, "White", "#f5f5f5"],
  [/đen/i, "Black", "#1d1d1f"],
  [/nâu/i, "Brown", "#7b5136"],
];

function translateColor(vn) {
  const v = vn.trim();
  for (const [re, name, code] of COLOR_MAP) if (re.test(v)) return { name, code };
  const en = v.match(/^(black|white|silver|gray|grey|blue|green|red|pink|purple|gold|orange|titan(ium)?|graphite|midnight|starlight)$/i);
  if (en) return { name: /^titan$/i.test(v) ? "Titanium" : v.charAt(0).toUpperCase() + v.slice(1).toLowerCase(), code: "#8a8d91" };
  return null;
}

// ---------- doc trang chi tiet ----------

function parseProductPage(html, rawName) {
  const gallery = [];
  const re = /data-src="https:\/\/cellphones\.com\.vn\/media\/catalog\/product\/([^"?]+\.(?:png|jpe?g|webp))"[^>]*class="spotlight/gi;
  for (const m of html.matchAll(re)) if (!gallery.includes(m[1])) gallery.push(m[1]);

  const colors = [];
  const seen = new Set();
  const esc = rawName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const altRe = new RegExp(`alt="${esc}-([^"]{1,40})"`, "g");
  for (const m of html.matchAll(altRe)) {
    const c = translateColor(m[1]);
    if (c && !seen.has(c.name)) {
      seen.add(c.name);
      colors.push(c);
    }
  }
  return { gallery: gallery.slice(0, 6), colors: colors.slice(0, 5) };
}

// ---------- thong so ----------

const SKIP_ATTR = /^(anh_|iphone_|ipad_|flash|tien_coc|deposit|change_layout|msrp|short_description|smember|tag_|title_price|url_|visibility|meta_|image|small_image|thumbnail|ads_|status|tax|use_smd|options_container|product_feed|product_id|id$|basic|full_by_group|key_selling|warranty|included|promotion|gia_vo|bao_hanh|is_imported|product_state|product_condition|related_name|hub_cong|inteligent|sac_khong_day_text|loaisp|sim_special|mobile_accessory_type|fe_|hc_|best_discount|coupon_value|discount_price|final_sale|special_|weight$|additional_information|mobile_nhu_cau|nhu_cau|laptop_nganh|laptop_filter|tablet_.*filter|.*_filter$|.*filter$|screen_size$|mobile_ra_mat|smart_watch_thoi_gian_ra_mat|mobile_os_filter|manufacturer|phone_accessory_brands|tablet_hang_san_xuat)/;

const LABELS = {
  display_size: ["Display", "Screen size"], display_resolution: ["Display", "Resolution"],
  mobile_type_of_display: ["Display", "Panel"], mobile_tan_so_quet: ["Display", "Refresh rate"],
  mobile_kieu_man_hinh: ["Display", "Style"], laptop_tam_nen_man_hinh: ["Display", "Panel"],
  laptop_tan_so_quet: ["Display", "Refresh rate"], display_type: ["Display", "Display features"],
  chipset: ["Performance", "Chipset"], cpu: ["Performance", "CPU"], laptop_cpu: ["Performance", "CPU family"],
  gpu: ["Performance", "GPU"], vga: ["Performance", "Graphics"], memory_internal: ["Performance", "RAM"],
  laptop_ram: ["Performance", "RAM"], laptop_loai_ram: ["Performance", "RAM type"],
  laptop_so_khe_ram: ["Performance", "RAM slots"], storage: ["Performance", "Storage"],
  hdd_sdd: ["Performance", "Storage"], android_box_bo_nho: ["Performance", "Memory & storage"],
  memory_card_slot: ["Performance", "Memory card"],
  camera_primary: ["Camera", "Rear camera"], camera_secondary: ["Camera", "Front camera"],
  camera_video: ["Camera", "Video recording"], mobile_quay_video_truoc: ["Camera", "Front video"],
  laptop_camera_webcam: ["Camera", "Webcam"],
  battery: ["Battery & power", "Battery"], mobile_cong_nghe_sac: ["Battery & power", "Charging"],
  mobile_cong_sac: ["Connectivity", "Port"], loai_mang: ["Connectivity", "Network"],
  sim: ["Connectivity", "SIM"], wlan: ["Connectivity", "Wi-Fi"], bluetooth: ["Connectivity", "Bluetooth"],
  mobile_nfc: ["Connectivity", "NFC"], gps: ["Connectivity", "GPS"], ket_noi: ["Connectivity", "Connectivity"],
  monitor_resolution: ["Display", "Output"],
  dimensions: ["Design", "Dimensions"], product_weight: ["Design", "Weight"],
  mobile_chat_lieu_khung_vien: ["Design", "Frame"], mobile_chat_lieu_mat_lung: ["Design", "Back"],
  laptop_chat_lieu: ["Design", "Material"], mobile_khang_nuoc_bui: ["Design", "Water resistance"],
  operating_system: ["Software", "OS"], os_version: ["Software", "OS version"],
  mobile_am_thanh: ["Audio", "Speakers"], laptop_cong_nghe_am_thanh: ["Audio", "Audio"],
  laptop_bao_mat: ["Design", "Security"], laptop_loai_den_ban_phim: ["Design", "Keyboard backlight"],
  laptop_special_feature: ["Software", "Highlights"], mobile_tinh_nang_dac_biet: ["Software", "Highlights"],
  // tai nghe
  tai_nghe_ket_noi: ["Connectivity", "Connection"], tai_nghe_bluetooth: ["Connectivity", "Bluetooth"],
  tai_nghe_pham_vi_ket_noi: ["Connectivity", "Range"], tai_nghe_dinh_dang_am_thanh: ["Audio", "Codecs"],
  tai_nghe_loa: ["Audio", "Driver"], tai_nghe_micro: ["Audio", "Microphone"],
  tai_nghe_tinh_nang: ["Audio", "Features"], tai_nghe_tinh_nang_khac: ["Audio", "Other features"],
  tai_nghe_thiet_ke: ["Design", "Form factor"], trong_luong_tai_nghe: ["Design", "Weight"],
  tai_nghe_thoi_gian_sac: ["Battery & power", "Charging time"], tai_nghe_cong_sac: ["Battery & power", "Charging"],
  tai_nghe_thoi_luong_pin: ["Battery & power", "Battery life"], tai_nghe_thoi_gian_su_dung: ["Battery & power", "Battery life"],
  // dong ho
  smart_watch_kich_thuoc_man: ["Display", "Screen size"], smart_watch_do_phan_giai: ["Display", "Resolution"],
  smart_watch_chat_lieu_mat: ["Display", "Glass"], smart_watch_duong_kinh_mat: ["Design", "Case size"],
  case_material: ["Design", "Case"], strap_material: ["Design", "Strap"],
  smart_watch_kich_trong_luong: ["Design", "Weight"], smart_watch_thiet_ke: ["Design", "Shape"],
  smart_watch_ket_noi: ["Connectivity", "Connectivity"], smart_watch_gps_tich_hop: ["Connectivity", "GPS"],
  smart_watch_nghe_goi: ["Connectivity", "Calls"], smart_watch_tuong_thich: ["Software", "Compatibility"],
  smart_watch_ung_dung_ket_noi: ["Software", "Companion app"], smart_watch_he_dieu_hanh: ["Software", "OS"],
  smart_watch_dung_luong_pin: ["Battery & power", "Battery"], smart_watch_thoi_gian_su_dung: ["Battery & power", "Battery life"],
  smart_watch_thoi_gian_sac: ["Battery & power", "Charging time"], smart_watch_chong_nuoc: ["Design", "Water resistance"],
  smart_watch_tien_ich_suc_khoe: ["Health", "Health tracking"], smart_watch_theo_doi_suc_khoe: ["Health", "Health tracking"],
  smart_watch_cpu: ["Performance", "CPU"], smart_watch_bo_nho_trong: ["Performance", "Storage"],
  // may anh
  may_anh_loai: ["Camera", "Type"], may_anh_loai_cam_bien_t: ["Camera", "Sensor"],
  may_anh_so_luong_diem_anh: ["Camera", "Resolution"], may_anh_do_nhay_iso: ["Camera", "ISO"],
  may_anh_tieu_cu: ["Lens", "Kit lens"], may_anh_khau_do: ["Lens", "Aperture"],
  may_anh_che_do_lay_net: ["Camera", "Focus modes"], may_anh_video: ["Camera", "Video"],
  may_anh_dinh_dang_anh: ["Camera", "Image formats"], may_anh_loai_man_hinh: ["Display", "Screen"],
  may_anh_cong_ket_noi: ["Connectivity", "Ports"], may_anh_ket_noi_khong_day: ["Connectivity", "Wireless"],
  may_anh_khe_the_nho: ["Connectivity", "Card slot"], may_anh_pin: ["Battery & power", "Battery"],
  may_anh_trong_luong: ["Design", "Weight"], may_anh_kich_thuoc: ["Design", "Dimensions"],
  // phu kien
  powerbank_dung_luong: ["Power", "Capacity"], battery_capacity: ["Power", "Rated capacity"],
  pin_du_phong: ["Power", "Max output"], pdp_cong_sac_ra: ["Ports", "Outputs"],
  pdp_cong_sac_vao: ["Ports", "Input"], powerbank_loi_pin: ["Power", "Cell type"],
  powerbank_tinh_nang: ["Features", "Features"], powerbank_cong_nghe: ["Features", "Technology"],
  pdp_trong_luong: ["Design", "Weight"], pdp_kich_thuoc: ["Design", "Dimensions"],
  ban_phim_loai: ["Design", "Layout"], ban_phim_so_phim: ["Design", "Keys"],
  chuot_bp_ket_noi: ["Connectivity", "Connection"], chuot_ban_phim_led: ["Design", "Lighting"],
  chuot_bp_cong_sac: ["Connectivity", "Port"], chuot_bp_khoi_luong: ["Design", "Weight"],
  chuot_bp_kich_thuoc: ["Design", "Dimensions"], chuot_bp_tuong_thich: ["Connectivity", "Compatibility"],
  chuot_do_phan_giai: ["Performance", "DPI"], chuot_dpi: ["Performance", "DPI"],
  chuot_bp_pin: ["Battery & power", "Battery"], chuot_bp_thoi_luong_pin: ["Battery & power", "Battery life"],
  sac_cong_suat: ["Power", "Output"], sac_cong_ra: ["Ports", "Outputs"], sac_cong_vao: ["Ports", "Input"],
  sac_cong_nghe: ["Features", "Technology"], sac_tinh_nang: ["Features", "Features"],
  sac_kich_thuoc: ["Design", "Dimensions"], sac_khoi_luong: ["Design", "Weight"],
  tinh_nang_khac: ["Features", "Other"], electric_input: ["Power", "Input"],
  maychieu_tien_ich: ["Features", "Highlights"],
};

const GROUP_ORDER = ["Display", "Performance", "Camera", "Lens", "Audio", "Health", "Power", "Battery & power", "Ports", "Connectivity", "Features", "Design", "Software"];

function cleanValue(v) {
  return String(v)
    .replace(/<br\s*\/?>/gi, "; ")
    .replace(/<[^>]+>/g, "")
    .replace(/\r?\n/g, " ")
    .replace(/;\s*;/g, ";")
    .replace(/\s{2,}/g, " ")
    .replace(/^Có$/i, "Yes")
    .replace(/^Không$/i, "No")
    .trim()
    // qua dai thi cat o dau phan cach (khong phai dau phay thap phan "7,5W"), dung bo ca thong so
    .replace(/^(.{0,220}[;,])(?!\d).*$/, (all, head) => (all.length > 220 ? head : all))
    .replace(/[;,]\s*$/, "");
}

function buildSpecsDetail(attrs) {
  const groups = new Map();
  for (const [k, raw] of Object.entries(attrs)) {
    if (!LABELS[k] || raw == null || typeof raw === "object") continue;
    const value = cleanValue(raw);
    if (!value || value === "-" || /^không công bố$/i.test(value) || value.length > 220) continue;
    const [group, label] = LABELS[k];
    if (!groups.has(group)) groups.set(group, []);
    const items = groups.get(group);
    if (!items.some((i) => i.label === label)) items.push({ label, value });
  }
  return [...groups.entries()]
    .sort((a, b) => GROUP_ORDER.indexOf(a[0]) - GROUP_ORDER.indexOf(b[0]))
    .map(([category, items]) => ({ category, items }));
}

const gb = (v) => {
  const m = String(v || "").match(/(\d+(?:\.\d+)?)\s?(GB|TB)/i);
  return m ? `${m[1]}${m[2].toUpperCase()}` : null;
};

function brandOf(attrs, name) {
  const b = attrs.manufacturer || attrs.phone_accessory_brands || attrs.tablet_hang_san_xuat || name.split(" ")[0];
  let s = String(b).replace(/\s*chính hãng\s*/gi, "").trim();
  if (!s || /hãng khác|khác/i.test(s)) s = name.split(" ")[0];
  const fix = { ASUS: "ASUS", Asus: "ASUS", HP: "HP", MSI: "MSI", LG: "LG", JBL: "JBL", OPPO: "OPPO", Oppo: "OPPO", realme: "realme", Realme: "realme", vivo: "vivo", Vivo: "vivo", iPhone: "Apple", iPad: "Apple", Macbook: "Apple", MacBook: "Apple", Galaxy: "Samsung", POCO: "Xiaomi", Redmi: "Xiaomi" };
  return fix[s] || s.charAt(0).toUpperCase() + s.slice(1);
}

function filterSpecs(src, attrs, name, tokens) {
  const specs = [{ label: "Brand", value: brandOf(attrs, name) }];
  const ram = gb(attrs.memory_internal) || gb(attrs.laptop_ram) || (tokens.length >= 2 ? tokens[0] : null);
  const storage = gb(attrs.storage) || gb(attrs.hdd_sdd) || tokens[tokens.length - 1] || null;
  const proc = attrs.chipset || attrs.laptop_cpu || null;
  const screen = String(attrs.display_size || attrs.smart_watch_kich_thuoc_man || "").match(/(\d+(?:[.,]\d+)?)/);
  if (ram && ["smartphones", "laptops", "tablets"].includes(src.key)) specs.push({ label: "RAM", value: ram });
  if (proc && ["smartphones", "laptops", "tablets"].includes(src.key)) specs.push({ label: "Processor", value: cleanValue(proc).slice(0, 40) });
  if (storage && ["smartphones", "laptops", "tablets"].includes(src.key)) specs.push({ label: "Storage", value: storage });
  if (screen && ["smartphones", "laptops", "tablets", "smartwatches"].includes(src.key)) specs.push({ label: "Screen Size", value: screen[1].replace(",", ".") });
  if (src.key === "laptops") {
    const v = String(attrs.vga || attrs.laptop_filter_gpu || "");
    const brand = /nvidia|rtx|gtx/i.test(v) ? "NVIDIA" : /radeon|amd/i.test(v) ? "AMD" : /apple|gpu \d+ lõi/i.test(v) ? "Apple" : "Intel";
    specs.push({ label: "GPU Brand", value: brand });
  }
  return specs;
}

function subCategoryOf(src, base, brand, attrs) {
  if (src.key === "smartphones") return brand === "Apple" ? "iOS" : "Android";
  if (src.key === "tablets") return brand === "Apple" ? "iPad" : "Android Tablet";
  if (src.key === "laptops") {
    const gaming = /gaming|rog|tuf|legion|loq|nitro|predator|katana|omen|victus|alienware|raider|strix|thin gf|cyborg/i.test(base) || /RTX/i.test(String(attrs.vga || ""));
    return gaming ? "Gaming Laptop" : "Ultrabook";
  }
  if (src.key === "headphones")
    return /có dây|wired|3\.5/i.test(String(attrs.tai_nghe_ket_noi || "")) || /earpods|wired|type-c earbuds|usb-c earbuds/i.test(base) ? "Wired" : "Wireless";
  return null;
}

function displayName(src, base, attrs) {
  if (src.kind === "powerbank" && !/power ?bank/i.test(base)) return `${base} Power Bank`;
  if (src.kind === "charger" && !/charger|adapter/i.test(base)) return `${base} Charger`;
  if (src.kind === "mouse-keyboard") {
    if (attrs.ban_phim_loai || attrs.ban_phim_so_phim) return /keyboard/i.test(base) ? base : `${base} Keyboard`;
    return /mouse/i.test(base) ? base : `${base} Mouse`;
  }
  if (src.key === "headphones" && !/airpods|buds|headphone|earbuds/i.test(base)) {
    return `${base} ${/over ear|chụp tai|on ear/i.test(String(attrs.tai_nghe_thiet_ke || "")) ? "Headphones" : "Earbuds"}`;
  }
  return base;
}

// Ten hien thi cuoi cung sua tay; null = bo (trung mau khac / khong phai san pham chinh)
const DISPLAY_FIX = {
  "Apple 40W 60W Type-C Charger": "Apple 40W Dynamic Power Adapter (USB-C)",
  "Kit Du Sony A7C + Lens 24-50mm F2.8 G": "Sony A7C Travel Kit + 24-50mm F2.8 G Lens",
  "Kit LiveStream/Vlog Sony ZV-E10 + Lens 18-105mm F4 G": "Sony ZV-E10 Vlog Kit + 18-105mm F4 G Lens",
  "Kit LiveStream/Vlog Sony ZV-E10K + Lens 50mm F1.8": "Sony ZV-E10K Vlog Kit + 50mm F1.8 Lens",
  "Vlog Compact Sony ZV-E10": "Sony ZV-E10 Compact Vlog Kit",
  "Anker Nano A121D 1C 45W LED New OTA For iPhone 18 Charger": "Anker Nano 45W Smart Display Charger (A121D)",
  "Anker Nano 1C 45W led A121D Charger": null,
  "Rapoo V700DIY-75 Xanh Keyboard": "Rapoo V700DIY-75 Keyboard",
  "Sony Playstation VR2 (CFI-ZVR1 G)": "Sony PlayStation VR2",
  "Samsung 25W (EP-T2510NBEGWW) Charger": "Samsung 25W Super Fast Charger (EP-T2510)",
  "Apple AirPods 5 2026 (MKFW4)": "Apple AirPods 5 (2026)",
  "Apple AirPods 5 2026 (MKFT4)": "Apple AirPods 5 with ANC (2026)",
};

// Thong so nguon ghi sai hoac thieu, sua tay theo hang cong bo (ten hien thi -> thuoc tinh goc)
const ATTR_FIX = {
  "iPhone 16": { battery: "3561 mAh" }, // nguon ghi 4.300 mAh
  "Samsung Galaxy S25 Edge": { chipset: "Snapdragon 8 Elite dành cho Galaxy (3nm)", mobile_khang_nuoc_bui: "IP68" },
};

// ---------- chay ----------

const CDN = (p) => `https://cdn2.cellphones.com.vn/insecure/rs:fill:0:960/q:90/plain/https://cellphones.com.vn/media/catalog/product/${p.replace(/^\//, "")}`;

async function collect(src) {
  const groups = new Map();
  for (let page = 1; page <= 8 && groups.size < src.quota * 1.6; page++) {
    const items = await listPage(src.cps, page);
    if (!items.length) break;
    for (const it of items) {
      const raw = it.general.name;
      if (/cũ|like new|đã kích hoạt|trưng bày|refurbish/i.test(raw)) continue;
      const price = Number(it.filterable.price) || 0;
      const sale = Number(it.filterable.special_price) || price;
      if (!price || !it.filterable.thumbnail || it.filterable.thumbnail === "no_selection") continue;
      const clean = cleanName(raw);
      if (!clean) continue;
      if (src.key === "cameras" && (sale < 1500000 || /^(tam|flash|the|tui|chan)\b/i.test(clean))) continue;
      const { base, tokens } = baseName(clean, src.key);
      if (!base || base.length < 3 || EXISTING.has(base)) continue;
      if (!groups.has(base)) groups.set(base, []);
      groups.get(base).push({ raw, url: it.general.url_path, price, sale, tokens, attrs: it.general.attributes, review: it.general.review, thumb: it.filterable.thumbnail });
    }
    await sleep(400);
  }
  return [...groups.entries()].slice(0, src.quota);
}

async function main() {
  const out = [];
  const seenNames = new Set();
  for (const src of SOURCES) {
    const groups = await collect(src);
    console.log(`${src.key}${src.kind ? "/" + src.kind : ""}: ${groups.length} mau may`);
    for (const [base, members] of groups) {
      members.sort((a, b) => a.sale - b.sale);
      const rep = members[0];
      const html = await fetchPage(rep.url);
      const { gallery, colors } = parseProductPage(html, rep.raw);
      // Anh dau = thumbnail (anh may sach, dung tren the san pham cua nguon). Slide dau
      // gallery cua nguon thuong la infographic day chu: day xuong cuoi.
      const thumb = rep.thumb.replace(/^\//, "");
      const ordered = [thumb, ...gallery.slice(1), ...gallery.slice(0, 1)];
      const images = [...new Set(ordered)].slice(0, 6).map(CDN);
      const shown = displayName(src, base, rep.attrs);
      const name = shown in DISPLAY_FIX ? DISPLAY_FIX[shown] : shown;
      if (!name) continue;
      if (seenNames.has(name)) continue;
      seenNames.add(name);
      Object.assign(rep.attrs, ATTR_FIX[name]);

      // bien the dung luong: chi khi cac ban khac nhau o token dung luong
      const variants = [];
      if (members.length > 1) {
        const seenLabel = new Set();
        for (const m of members) {
          const label = m.tokens.join(" / ");
          if (!label || seenLabel.has(label)) continue;
          seenLabel.add(label);
          const attributes = m.tokens.length >= 2 ? { RAM: m.tokens[0], storage: m.tokens[m.tokens.length - 1] } : { storage: m.tokens[0] };
          variants.push({ label, attributes, sale_vnd: m.sale, price_vnd: m.price });
        }
      }

      out.push({
        name,
        source_name: rep.raw,
        source_url: `${SITE}/${rep.url}`,
        category: src.key,
        kind: src.kind || null,
        sub_category: subCategoryOf(src, base, brandOf(rep.attrs, base), rep.attrs),
        brand: brandOf(rep.attrs, base),
        price_vnd: rep.price,
        sale_vnd: rep.sale,
        rating: rep.review?.average_rating || null,
        review_count: rep.review?.total_count || 0,
        images,
        colors,
        variants: variants.length > 1 ? variants : [],
        specs: filterSpecs(src, rep.attrs, base, rep.tokens),
        specs_detail: buildSpecsDetail(rep.attrs),
      });
      process.stdout.write(".");
    }
    process.stdout.write("\n");
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(
    OUT,
    JSON.stringify({ source: "cellphones.com.vn", generated_at: new Date().toISOString().slice(0, 10), products: out }, null, 1),
  );
  console.log(`Da ghi ${out.length} san pham -> ${path.relative(process.cwd(), OUT)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
