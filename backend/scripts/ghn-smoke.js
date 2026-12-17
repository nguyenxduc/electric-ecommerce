// Kiem chung adapter GHN voi API that (sandbox): danh muc v3, tra id phuong, bao
// phi, tao roi huy ngay mot van don thu. Chay: npm run ghn:smoke [-- --allow-production]
//
// Khong co GHN_TOKEN/GHN_SHOP_ID -> in huong dan va thoat 0 (khong loi).
// Khong bao gio in token. Chi tao/huy van don tren host sandbox (dev-online-gateway)
// tru khi truyen --allow-production.
import "dotenv/config";
import ghn, { resolveAddress } from "../services/shipping/providers/ghn.js";
import { callCarrier } from "../services/shipping/providers/http.js";

const SANDBOX_HOST = "dev-online-gateway.ghn.vn";
const base = process.env.GHN_API_BASE || `https://${SANDBOX_HOST}`;
const allowProduction = process.argv.includes("--allow-production");

const HANOI = { province: "Thành phố Hà Nội", ward: "Phường Ba Đình", address: "1 Điện Biên Phủ" };
const HCM = { province: "Thành phố Hồ Chí Minh", ward: "Phường Sài Gòn", address: "1 Lê Lợi" };

if (!process.env.GHN_TOKEN || !process.env.GHN_SHOP_ID) {
  console.log(`[ghn:smoke] Chua co GHN_TOKEN/GHN_SHOP_ID nen bo qua kiem chung.

Cach lay token sandbox GHN:
  1. Dang ky tai khoan test tai https://5sao.ghn.dev (moi truong sandbox cua GHN,
     tai lieu API: https://api.ghn.vn/home/docs/detail).
  2. Vao "Chu cua hang" / "Quan ly cua hang" -> lay Token API va ShopID (tao cua hang neu chua co).
  3. Them vao backend/.env (khong commit):
       GHN_TOKEN=<token sandbox>
       GHN_SHOP_ID=<shop id>
       GHN_API_BASE=https://${SANDBOX_HOST}   (mac dinh, co the bo trong)
  4. Chay lai: npm run ghn:smoke`);
  process.exit(0);
}

let apiHost;
try {
  apiHost = new URL(base).host;
} catch {
  // Khong in token; chi in gia tri GHN_API_BASE (URL cong khai) de sua
  console.error(`[ghn:smoke] LOI: GHN_API_BASE khong phai URL hop le: "${base}" (vd https://${SANDBOX_HOST})`);
  process.exit(1);
}
const isSandbox = apiHost === SANDBOX_HOST;
const headers = { Token: process.env.GHN_TOKEN, ShopId: process.env.GHN_SHOP_ID };

const main = async () => {
  console.log(`[ghn:smoke] API: ${base} (${isSandbox ? "sandbox" : "KHONG phai sandbox"})`);

  const provinces = await callCarrier("GHN", `${base}/shiip/public-api/v3/master-data/province/all`, { headers });
  console.log(`[ghn:smoke] So tinh v3: ${(provinces.data || []).length}`);
  console.log("[ghn:smoke] Mau tinh:", JSON.stringify((provinces.data || [])[0] ?? null));

  for (const [label, addr] of [["Ha Noi", HANOI], ["TP.HCM", HCM]]) {
    console.log(`[ghn:smoke] resolveAddress ${label}:`, JSON.stringify(await resolveAddress(addr)));
  }

  const { feeVnd } = await ghn.quote({ from: HANOI, to: HCM, weightGrams: 500, valueVnd: 200000 });
  console.log(`[ghn:smoke] Phi HN -> HCM 500g: ${feeVnd} VND`);

  if (!isSandbox && !allowProduction) {
    console.log("[ghn:smoke] Bo qua tao/huy van don thu: host khong phai sandbox (them --allow-production neu chac chan).");
    return;
  }
  const created = await ghn.createShipment({
    order: { id: 0, order_number: `SMOKE-${Date.now()}` },
    shop: { name: "NGX smoke test", contact_phone: "0900000000" },
    from: HANOI,
    to: HCM,
    receiver: { name: "Nguoi nhan thu", phone: "0900000001" },
    weightGrams: 500,
    codVnd: 0,
    items: [{ name: "Hang thu", quantity: 1, weight: 500 }],
  });
  console.log(`[ghn:smoke] Da tao van don thu: ${created.trackingCode} (phi ${created.feeVnd} VND)`);
  try {
    await ghn.cancelShipment({ tracking_code: created.trackingCode });
  } catch (err) {
    // In ma van don de huy tay tren trang sandbox, tranh de don thu treo
    throw new Error(`huy van don thu ${created.trackingCode} that bai (huy tay tren 5sao.ghn.dev): ${err.message}`);
  }
  console.log(`[ghn:smoke] Da huy van don ${created.trackingCode}`);
};

main().catch((err) => {
  console.error("[ghn:smoke] LOI:", err.message);
  process.exit(1);
});
