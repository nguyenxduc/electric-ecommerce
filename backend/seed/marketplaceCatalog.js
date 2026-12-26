// Catalog san lon cho seed: doc seed/data/catalog.json (sinh boi
// scripts/build-seed-catalog.mjs tu catalog cong khai cua CellphoneS), quy doi gia
// sang USD, chia san pham cho tung shop va tu viet mo ta tu thong so.
//
// Moi gia tri "ngau nhien" (ton kho, da ban, gia chenh giua 2 shop) deu suy ra tu
// ten san pham (hash) nen chay seed nhieu lan van ra cung mot du lieu.

import fs from "node:fs";
import path from "node:path";
import { buildMarkdownDescription } from "./productContent.js";

const DATA_FILE = path.resolve(import.meta.dirname, "data/catalog.json");
// Trung ty gia frontend (VITE_USD_TO_VND_RATE mac dinh 25000): gia hien thi bang
// VND tren web khop dung gia goc VND lay tu nguon.
export const VND_PER_USD = 25000;

// Nguoi ban + shop moi. seller1/seller2 (Tech World, Gadget Hub) va seller3 (shop
// cho duyet) giu nguyen trong seed/index.js vi test dang dung.
export const EXTRA_SELLERS = [
  { email: "seller4@example.com", name: "Apple Corner Seller", phone: "0911000004", address: "88 Le Loi, HCMC" },
  { email: "seller5@example.com", name: "Android Zone Seller", phone: "0911000005", address: "15 Cau Giay, Hanoi" },
  { email: "seller6@example.com", name: "Smart Budget Seller", phone: "0911000006", address: "201 Nguyen Van Linh, Da Nang" },
  { email: "seller7@example.com", name: "Laptop Pro Seller", phone: "0911000007", address: "45 Vo Van Tan, HCMC" },
  { email: "seller8@example.com", name: "Gaming Den Seller", phone: "0911000008", address: "9 Thai Ha, Hanoi" },
  { email: "seller9@example.com", name: "Sound Lab Seller", phone: "0911000009", address: "120 Hai Ba Trung, HCMC" },
  { email: "seller10@example.com", name: "Wearable Zone Seller", phone: "0911000010", address: "32 Tay Ho, Hanoi" },
  { email: "seller11@example.com", name: "Photo Pro Seller", phone: "0911000011", address: "60 Nguyen Trai, Can Tho" },
];

export const EXTRA_SHOPS = [
  {
    slug: "apple-corner", owner: "seller4@example.com", name: "Apple Corner",
    description: "Everything Apple in one place: iPhone, iPad, Mac, AirPods and Apple Watch with official warranty.",
    pickup: ["79", "Phường Bến Thành", "88 Lê Lợi"],
  },
  {
    slug: "android-zone", owner: "seller5@example.com", name: "Android Zone",
    description: "Samsung, OPPO, vivo, realme, Honor and more: the latest Android phones and tablets, unlocked.",
    pickup: ["01", "Phường Cầu Giấy", "15 Cầu Giấy"],
  },
  {
    slug: "smart-budget", owner: "seller6@example.com", name: "Smart Budget",
    description: "Great phones under $400, plus power banks and fast chargers that keep them running.",
    pickup: ["48", "Phường Hải Châu", "201 Nguyễn Văn Linh"],
    shipping_fee_override: 2.99, free_shipping_threshold_override: 99,
  },
  {
    slug: "laptop-pro", owner: "seller7@example.com", name: "Laptop Pro",
    description: "Business, student and creator laptops from Dell, HP, Lenovo, ASUS, Acer and more.",
    pickup: ["79", "Phường Xuân Hoà", "45 Võ Văn Tần"],
  },
  {
    slug: "gaming-den", owner: "seller8@example.com", name: "Gaming Den",
    description: "Gaming laptops, consoles, mice and mechanical keyboards for every setup.",
    pickup: ["01", "Phường Đống Đa", "9 Thái Hà"],
  },
  {
    slug: "sound-lab", owner: "seller9@example.com", name: "Sound Lab",
    description: "Headphones and earbuds from Sony, JBL, Marshall, Bose, Samsung and more, tested in store.",
    pickup: ["79", "Phường Tân Định", "120 Hai Bà Trưng"],
    shipping_fee_override: 3.99, free_shipping_threshold_override: 120,
  },
  {
    slug: "wearable-zone", owner: "seller10@example.com", name: "Wearable Zone",
    description: "Smartwatches and fitness trackers from Garmin, Huawei, Samsung, Xiaomi and Amazfit.",
    pickup: ["01", "Phường Tây Hồ", "32 Tây Hồ"],
  },
  {
    slug: "photo-pro", owner: "seller11@example.com", name: "Photo Pro",
    description: "Mirrorless and compact cameras from Canon, Sony, Fujifilm and Nikon, plus charging gear.",
    pickup: ["92", "Phường Ninh Kiều", "60 Nguyễn Trãi"],
  },
];

// Ma voucher rieng cho moi shop moi (giam % cho don toi thieu)
export const EXTRA_SHOP_COUPONS = {
  "apple-corner": { code: "APPLECORNER5", percent: 5, min: 300 },
  "android-zone": { code: "ANDROID8", percent: 8, min: 200 },
  "smart-budget": { code: "BUDGET10", percent: 10, min: 50 },
  "laptop-pro": { code: "LAPTOP7", percent: 7, min: 500 },
  "gaming-den": { code: "GAMER10", percent: 10, min: 150 },
  "sound-lab": { code: "SOUND12", percent: 12, min: 80 },
  "wearable-zone": { code: "WEAR10", percent: 10, min: 100 },
  "photo-pro": { code: "PHOTO6", percent: 6, min: 400 },
};

// ---------- tien ich tat dinh ----------

function hash(str) {
  let h = 2166136261;
  for (const ch of String(str)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
const pick = (key, min, max) => min + (hash(key) % (max - min + 1));
const round2 = (n) => Math.round(n * 100) / 100;
// VND -> USD; markup != 1 (shop thu hai) thi lam tron den 10.000d cho gia dep
const usd = (vnd, markup = 1) =>
  round2((markup === 1 ? vnd : Math.round((vnd * markup) / 10000) * 10000) / VND_PER_USD);

// ---------- chia shop ----------

const BUDGET_USD = 400;

function primaryShop(p) {
  const price = p.sale_vnd / VND_PER_USD;
  switch (p.category) {
    case "smartphones":
      if (p.brand === "Apple") return "apple-corner";
      if (p.brand === "Xiaomi" || price < BUDGET_USD) return "smart-budget";
      return "android-zone";
    case "tablets":
      return p.brand === "Apple" ? "apple-corner" : "android-zone";
    case "laptops":
      if (p.brand === "Apple") return "apple-corner";
      return p.sub_category === "Gaming Laptop" ? "gaming-den" : "laptop-pro";
    case "headphones":
      return p.brand === "Apple" ? "apple-corner" : "sound-lab";
    case "smartwatches":
      return p.brand === "Apple" ? "apple-corner" : "wearable-zone";
    case "cameras":
      return "photo-pro";
    case "gaming":
      return "gaming-den";
    case "accessories":
      if (p.kind === "mouse-keyboard") return "gaming-den";
      if (p.kind === "powerbank") return "smart-budget";
      return "photo-pro";
    default:
      return "gadget-hub";
  }
}

// Shop thu hai cung ban (gia khac chut) cho vai mau hot: giong san that, va de
// demo so sanh gia giua cac shop. Tech World / Gadget Hub lay mau ban chay nhat.
function secondShop(p, rankInCategory) {
  // Tech World / Gadget Hub ban hang tam trung tro len (>= 1.000.000d); test 07 dung
  // mon re nhat cua Gadget Hub voi voucher GADGET5 (don toi thieu $30).
  if (p.sale_vnd < 1000000) return null;
  if (["smartphones", "laptops", "tablets"].includes(p.category) && rankInCategory < 6) return "tech-world";
  if (["headphones", "smartwatches", "gaming", "cameras"].includes(p.category) && rankInCategory < 4) return "gadget-hub";
  return null;
}

// ---------- mo ta ----------

const CATEGORY_NOUN = {
  smartphones: "smartphone", laptops: "laptop", tablets: "tablet", headphones: "audio gear",
  smartwatches: "smartwatch", cameras: "camera", gaming: "console", accessories: "accessory",
};

function specValue(p, label) {
  for (const g of englishOnly(p.specs_detail)) {
    const item = g.items.find((i) => i.label === label);
    if (item) return item.value;
  }
  return null;
}

function intro(p) {
  const noun = CATEGORY_NOUN[p.category] || "device";
  const screen = specValue(p, "Screen size");
  const chip = specValue(p, "Chipset") || specValue(p, "CPU family") || specValue(p, "CPU");
  const parts = [`The ${p.name} is a ${p.brand} ${noun}`];
  if (screen && ["smartphones", "tablets", "laptops", "smartwatches"].includes(p.category)) parts.push(`with a ${screen} display`);
  if (chip && chip.length <= 40) parts.push(`powered by ${chip}`);
  let s = parts.join(" ") + ".";
  if (p.variants.length) s += ` Available in ${p.variants.map((v) => v.label).join(", ")}.`;
  if (p.colors.length) s += ` Colors: ${p.colors.map((c) => c.name).join(", ")}.`;
  return s;
}

// Mo ta duoc danh chi muc full-text (trong so B). Gia tri thong so tieng Viet bo dau
// se thanh tu tieng Anh ("doc lap" -> "lap") va keo sai ket qua tim kiem, nen mo ta
// chi giu gia tri khong dau; bang specs_detail tren trang san pham van day du.
const VN_TEXT = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
const englishOnly = (groups) =>
  groups
    .map((g) => ({ ...g, items: g.items.filter((it) => !VN_TEXT.test(it.value)) }))
    .filter((g) => g.items.length);

// Loai san pham bang tieng Viet. Ten va mo ta catalog deu tieng Anh, nen khach hoi
// "chuot khong day", "sac nhanh cho iPhone", "may choi game" truoc day khong khop
// duoc chu nao va chatbot tra ve iPhone / laptop. Bang tu chon tay (khong lay tu
// thong so nguon), tranh tu bo dau thanh chu tieng Anh gay nhieu nhu "lap".
// Chi dung cum danh tu, KHONG hu tu ("cho", "va", "van phong"...): full-text noi token
// bang OR nen hu tu lam laptop khop cau "chuot khong day cho dan van phong".
// "Chong on" la nhom tinh nang nguon tu gan cho tai nghe; tin theo nguon.
const ANC = /\bANC\b|chống ồn|active noise|noise cancell/i;
const WIRELESS = /không dây|wireless|bluetooth|lightspeed|tri-mode|2\.4 ?ghz|\bRF\b|receiver/i;
export function vietnameseType(p) {
  const text = `${p.name} ${JSON.stringify(p.specs_detail)}`;
  const n = p.name;
  switch (p.category) {
    case "smartphones":
      return p.sub_category === "iOS" ? "Điện thoại iPhone, điện thoại di động" : "Điện thoại di động Android";
    case "laptops":
      return p.sub_category === "Gaming Laptop"
        ? "Laptop gaming"
        : /macbook/i.test(n) ? "Laptop MacBook mỏng nhẹ" : "Laptop mỏng nhẹ";
    case "tablets":
      return "Máy tính bảng";
    case "headphones": {
      const kind = p.sub_category === "Wired" ? "Tai nghe có dây" : "Tai nghe không dây Bluetooth";
      return ANC.test(text) ? `${kind}, tai nghe chống ồn` : kind;
    }
    case "smartwatches":
      return /band/i.test(n) ? "Vòng đeo tay thông minh, theo dõi sức khoẻ" : "Đồng hồ thông minh, theo dõi sức khoẻ";
    case "cameras":
      if (/^lens/i.test(n)) return "Ống kính máy ảnh";
      if (/instax/i.test(n)) return "Máy ảnh chụp lấy liền";
      return "Máy ảnh kỹ thuật số, máy quay vlog";
    case "gaming":
      if (/VR/.test(n)) return "Kính thực tế ảo chơi game";
      if (/charging station|dualsense/i.test(n)) return "Đế sạc tay cầm chơi game";
      if (/playstation/i.test(n)) return "Máy chơi game console, máy chơi game gia đình";
      return "Máy chơi game cầm tay";
    default:
      if (p.kind === "powerbank") return "Sạc dự phòng, pin dự phòng";
      if (p.kind === "charger") return "Củ sạc nhanh, cốc sạc iPhone, cốc sạc Android";
      if (/mouse/i.test(n)) return WIRELESS.test(text) ? "Chuột máy tính không dây" : "Chuột máy tính có dây";
      if (/keyboard/i.test(n)) return WIRELESS.test(text) ? "Bàn phím không dây" : "Bàn phím có dây";
      return null;
  }
}

function buildDescription(p) {
  const images = p.images;
  const groups = englishOnly(p.specs_detail);
  const sections = groups.slice(0, 4).map((g, i) => ({
    title: g.category,
    paragraphs: [g.items.map((it) => `- **${it.label}:** ${it.value}`).join("\n")],
    image: images[i + 1],
  }));
  const highlights = groups
    .flatMap((g) => g.items)
    .filter((it) => it.value.length <= 60)
    .slice(0, 5)
    .map((it) => `${it.label}: ${it.value}`);
  return buildMarkdownDescription({
    title: p.name,
    intro: [vietnameseType(p), intro(p)].filter(Boolean).join(". "),
    sections,
    highlights,
    images: images.slice(0, 1),
    footer: "Genuine product with official warranty. Free returns within 7 days if the item has a manufacturer defect.",
  });
}

// ---------- dau ra cho seed ----------

// Gia tri bo loc: gom chip theo dong de danh sach loc gon (91 chip -> ~15 dong)
const CHIP_FAMILIES = [
  [/\bA\d{2}( Pro| Bionic)?\b|apple a/i, "Apple A-series"],
  [/\bM\d( Pro| Max| Ultra)?\b/, "Apple M-series"],
  [/snapdragon/i, "Snapdragon"],
  [/dimensity/i, "MediaTek Dimensity"],
  [/helio/i, "MediaTek Helio"],
  [/mediatek/i, "MediaTek"],
  [/exynos/i, "Exynos"],
  [/tensor/i, "Google Tensor"],
  [/kirin/i, "Kirin"],
  [/unisoc|tiger|t\d{3}/i, "Unisoc"],
  [/core ultra/i, "Intel Core Ultra"],
  [/core|intel|celeron|pentium/i, "Intel Core"],
  [/ryzen|amd/i, "AMD Ryzen"],
];

export function filterValueFor(label, value) {
  const v = String(value ?? "").trim();
  if (String(label).toLowerCase() !== "processor") return v;
  for (const [re, family] of CHIP_FAMILIES) if (re.test(v)) return family;
  return v.split(/\s+/).slice(0, 2).join(" ");
}

export function loadMarketplaceCatalog() {
  if (!fs.existsSync(DATA_FILE)) return [];
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf8")).products;
}

/**
 * Danh sach ban ghi san pham san sang tao, moi ban ghi kem `shopSlug`.
 * @param {Array} categories ban ghi category da tao (co slug)
 * @param {Array} subCategories ban ghi subCategory da tao (co name)
 */
export function buildMarketplaceProducts(categories, subCategories) {
  const catBySlug = Object.fromEntries(categories.map((c) => [c.slug, c]));
  const subByName = Object.fromEntries(subCategories.map((s) => [s.name, s]));
  const rank = {};
  const out = [];

  for (const p of loadMarketplaceCatalog()) {
    const category = catBySlug[p.category];
    if (!category) continue;
    const r = (rank[p.category] = (rank[p.category] ?? -1) + 1);
    // product_colors unique (product_id, code): bo mau trung ma hex
    const colors = p.colors.filter((c, i, all) => all.findIndex((x) => x.code === c.code) === i);

    const record = (shopSlug, markup) => {
      const key = `${p.name}@${shopSlug}`;
      const quantity = pick(`${key}:qty`, 8, 45);
      const price = usd(p.price_vnd, markup);
      const discount = round2(Math.max(0, price - Math.min(price, usd(p.sale_vnd, markup))));
      const variants = p.variants.length
        ? splitVariants(p, key, quantity, markup)
        : null;
      return {
        shopSlug,
        name: p.name,
        price,
        discount,
        quantity: variants ? variants.reduce((s, v) => s + v.quantity, 0) : quantity,
        sold: Math.max(3, Math.round((300 - r * 4) * (pick(`${key}:sold`, 40, 100) / 100))),
        rating: p.rating && p.review_count > 0 && p.rating >= 3.5 ? round2(p.rating) : pick(`${key}:rate`, 42, 49) / 10,
        img: p.images,
        specs: p.specs,
        // nhom "Product type" o dau: embedding (scripts/embed-products.js) doc specs_detail
        specs_detail: vietnameseType(p)
          ? [{ category: "Product type", items: [{ label: "Loại sản phẩm", value: vietnameseType(p) }] }, ...p.specs_detail]
          : p.specs_detail,
        color: JSON.stringify(colors),
        description: buildDescription(p),
        category_id: category.id,
        sub_category_id: p.sub_category && subByName[p.sub_category] ? subByName[p.sub_category].id : null,
        variants,
      };
    };

    out.push(record(primaryShop(p), 1));
    const second = secondShop(p, r);
    // chenh -3%..+3%, khong bao gio 0 (2 shop cung gia trong vo ly)
    const step = [-3, -2, -1, 1, 2, 3][pick(`${p.name}:markup`, 0, 5)];
    if (second) out.push(record(second, 1 + step / 100));
  }
  return out;
}

function splitVariants(p, key, quantity, markup) {
  const cheapest = Math.min(...p.variants.map((v) => v.sale_vnd));
  const n = p.variants.length;
  const per = Math.max(6, Math.floor(quantity / n) + 4);
  const prefix = p.name.replace(/[^A-Za-z0-9]+/g, "").toUpperCase().slice(0, 12);
  return p.variants
    .slice()
    .sort((a, b) => a.sale_vnd - b.sale_vnd)
    .map((v, i) => ({
      sku: `${prefix}-${v.label.replace(/[^A-Za-z0-9]+/g, "")}-${hash(key).toString(36)}`,
      name: v.label,
      attributes: v.attributes,
      price_delta: round2(((v.sale_vnd - cheapest) / VND_PER_USD) * markup),
      quantity: Math.max(1, per - i),
    }));
}
