# GHN thật + chọn địa chỉ có cấu trúc — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Địa chỉ (sổ địa chỉ, checkout, điểm lấy hàng của shop) chọn Tỉnh → Phường/Xã từ danh mục chuẩn và lưu mã; adapter GHN báo phí/tạo đơn dựa trên tên chuẩn, gửi cả điểm gửi lẫn điểm nhận.

**Architecture:** Danh mục 2 cấp (34 tỉnh, 3.321 phường/xã, QĐ 19/2025) đóng gói thành JSON trong backend, phục vụ qua `location.service.js` + `/api/locations`. Mọi chỗ ghi địa chỉ đi qua một hàm chuẩn hoá: có mã thì kiểm và ghi đè tên chuẩn, không mã thì giữ hành vi cũ. Adapter GHN đổi tên chuẩn sang ID GHN bằng danh mục v3 của GHN; lỗi thì ném `AppError` và checkout rơi về phí cố định như hiện nay.

**Tech Stack:** Node/Express + Prisma (Postgres), `node:test`; React 19 + TS + TanStack Query, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-17-ghn-shipping-design.md`

## Global Constraints

- route → controller → service; service không biết `req`/`res`. So khớp tiếng Việt dùng `backend/lib/vietnamese.js` (`normalizeText`), không tự `normalize("NFD")` ở code mới.
- Test backend mới: `backend/tests/NN-<ten>.test.mjs` tiếp từ 61, dùng `req`, `login`, `ACCOUNTS` từ `tests/helpers.mjs`, `node:test` + `node:assert/strict`. `npm test` cần `node server.js` chạy riêng và seed lại DB.
- Không mã → hành vi cũ (tên tự do). Mã sai (không tồn tại / phường không thuộc tỉnh) → 400.
- Checkout không bao giờ bị chặn vì GHN lỗi; báo phí lỗi → phí cố định (`quoteShippingForGroups` đã bắt lỗi).
- Test không gọi mạng thật; GHN giả lập bằng thay `globalThis.fetch` (mẫu ở `tests/25-review-round2.test.mjs:167`).
- Comment/tài liệu tiếng Việt. Đổi schema → `npm run docs:erd`. Sửa lõi → cập nhật `backend/docs/architecture.md`.
- Không commit lockfile drift, không commit `.env*`.

## Review Focus

1. Địa chỉ cũ đã lưu (chỉ tên, không mã, có thể có `district`) dùng ở checkout → báo phí và đặt hàng vẫn thành công (Task 3 test `don voi dia chi cu khong ma van dat duoc`).
2. Sửa địa chỉ chỉ gửi tên tỉnh/phường mới mà không gửi mã → mã cũ bị xoá, không còn trỏ sai phường (Task 2 test `PATCH doi ten khong kem ma thi xoa ma cu`).
3. GHN trả phường không có `DistrictID`, timeout, hoặc không tìm thấy tên → adapter ném `AppError /GHN/`, báo phí qua API rơi về phí cố định (Task 4 test `ghn quote loi thi nem AppError` + Task 3 assert quote 200).
4. Mã phường thuộc tỉnh khác hoặc mã bịa → 400 có thông báo rõ, ở cả sổ địa chỉ, shop và tạo đơn (Task 2, Task 3).
5. Đổi tỉnh trong ô chọn → ô phường bị xoá, không gửi được form khi chỉ có tỉnh mà thiếu phường (Task 6, kiểm bằng e2e `14-address-book`).

---

### Task 1: Danh mục địa chỉ + `location.service` + `/api/locations`

**Files:**
- Create: `backend/scripts/build-vn-admin-units.mjs`, `backend/data/vn-admin-units.json`, `backend/data/README.md`
- Create: `backend/services/location.service.js`, `backend/controllers/location.controller.js`, `backend/routes/location.route.js`
- Modify: `backend/server.js` (mount `app.use("/api/locations", locationRoutes)` cạnh `/api/addresses`)
- Test: `backend/tests/61-locations.test.mjs`

**Interfaces:**
- Produces (`location.service.js`):
  - `listProvinces(): Array<{ code: string, name: string }>` (34 phần tử, theo thứ tự file)
  - `listWards(provinceCode: string): Array<{ code, name }> | null` (null khi tỉnh không tồn tại)
  - `matchByName({ province, ward }): { province_code: string|null, ward_code: string|null }` — so khớp sau `normalizeText` và bỏ tiền tố `thanh pho|tinh|tp|phuong|xa|dac khu`
  - `applyAddressCodes(input, { provinceKey, wardKey, provinceCodeKey, wardCodeKey }): { ok: true, data } | { ok: false, message }` — chỉ đụng tới 4 khoá được chỉ định: có `wardCodeKey`/`provinceCodeKey` → kiểm mã tồn tại và phường thuộc tỉnh, ghi đè tên bằng tên chuẩn; có tên mà không có mã → đặt mã `null`; không có gì → trả nguyên. Dùng cho cả `UserAddress` (`province/ward/province_code/ward_code`), `Shop` (`pickup_*`) và `shipping_address` JSON.
- API: `GET /api/locations/provinces` → `{ success, data: [{code,name}] }`; `GET /api/locations/provinces/:code/wards` → `{ success, data: [{code,name}] }`, 404 nếu tỉnh lạ. Header `Cache-Control: public, max-age=86400`.

- [ ] **Step 1: Viết script build dữ liệu.** `build-vn-admin-units.mjs` tải `https://raw.githubusercontent.com/thanglequoc/vietnamese-provinces-database/master/json/vn_only_simplified_json_generated_data_vn_units_minified.json` (MIT), map `{Code, FullName, Wards:[{Code, FullName}]}` → `[{ code, name, wards: [{ code, name }] }]`, ghi `backend/data/vn-admin-units.json` (JSON gọn, một dòng/tỉnh). Chạy: `node scripts/build-vn-admin-units.mjs` → in `34 tinh, 3321 phuong/xa`. `backend/data/README.md` ghi nguồn, commit/ngày tải, giấy phép MIT, lệnh build lại.
- [ ] **Step 2: Viết test thất bại** `61-locations.test.mjs` (các số liệu dưới đã đối chiếu với file upstream ngày 2026-12-17: 34 tỉnh, 3321 phường, `00004` = Phường Ba Đình, `79` = TP.HCM, `48` = Đà Nẵng; nếu JSON build ra khác thì sửa fixture theo JSON):
  - `listProvinces().length === 34`; có tỉnh `code: '01'`, `name: 'Thành phố Hà Nội'`; tổng phường = 3321.
  - `listWards('01')` chứa `{ code: '00004', name: 'Phường Ba Đình' }`; `listWards('99') === null`.
  - `matchByName({ province: 'Ha Noi', ward: 'ba dinh' })` → `{ province_code: '01', ward_code: '00004' }`; `matchByName({ province: 'TP. Hồ Chí Minh' }).province_code === '79'`; tên lạ → cả hai `null`.
  - `applyAddressCodes({ province_code: '01', ward_code: '00004', province: 'x', ward: 'y' }, KEYS)` → `data.province === 'Thành phố Hà Nội'`, `data.ward === 'Phường Ba Đình'`.
  - Phường của tỉnh khác (`province_code: '79'`, `ward_code: '00004'`) → `ok: false`; mã bịa → `ok: false`.
  - Có `province: 'Ha Noi'` không mã → `data.province_code === null`, `data.ward_code === null`, tên giữ nguyên.
  - API: `GET /locations/provinces` 200, 34 phần tử; `GET /locations/provinces/01/wards` 200; `GET /locations/provinces/99/wards` 404.
- [ ] **Step 3: Chạy** `node --test tests/61-locations.test.mjs` (server đang chạy) → FAIL (module không tồn tại).
- [ ] **Step 4: Cài đặt** service (nạp JSON một lần lúc import, dựng `Map` code → tỉnh/phường), controller mỏng, route, mount.
- [ ] **Step 5: Chạy lại** → PASS. Restart server trước khi chạy phần API.
- [ ] **Step 6: Commit** `feat(locations): danh muc tinh/phuong 2 cap va API /api/locations`.

### Task 2: Schema mã địa chỉ + ghi mã ở sổ địa chỉ và shop

**Files:**
- Modify: `backend/prisma/schema.prisma` (`UserAddress`: `province_code String?`, `ward_code String?`; `Shop`: `pickup_province_code String?`, `pickup_ward_code String?`)
- Create: migration `address_admin_codes` (`npx prisma migrate dev --name address_admin_codes`), rồi `npm run docs:erd`
- Modify: `backend/services/address.service.js` (`validateAddress` nhận `province_code`, `ward_code`, gọi `applyAddressCodes`)
- Modify: `backend/controllers/shop.controller.js` (`applyForShop` và cập nhật `/shops/me`: nhận `pickup_province_code`, `pickup_ward_code`, gọi `applyAddressCodes` với khoá `pickup_*`; lỗi → 400 `{ success:false, error }`)
- Test: `backend/tests/62-address-codes.test.mjs`

**Interfaces:**
- Consumes: `applyAddressCodes` (Task 1).
- Produces: bản ghi `UserAddress`/`Shop` trả về qua API có thêm `province_code`/`ward_code` và `pickup_province_code`/`pickup_ward_code`.

- [ ] **Step 1: Viết test thất bại** (đăng nhập buyer từ `ACCOUNTS`, dọn địa chỉ tạo ra ở `after`):
  - `POST /addresses` với `{ name, phone:'0912345678', street:'1 Le Loi', province_code:'01', ward_code:'00004' }` → 201/200, `province === 'Thành phố Hà Nội'`, `ward === 'Phường Ba Đình'`, mã được lưu.
  - `POST /addresses` với `province_code:'79', ward_code:'00004'` → 400.
  - `POST /addresses` chỉ tên `province:'Ha Noi'` → thành công, `province_code === null` (hành vi cũ).
  - `PATCH doi ten khong kem ma thi xoa ma cu`: PATCH địa chỉ có mã với `{ province: 'Ha Noi' }` → `province_code === null`, `ward_code === null`.
  - Seller `PATCH /shops/me` với `pickup_province_code:'79'` + một `pickup_ward_code` hợp lệ của tỉnh 79 (lấy từ `listWards('79')[0]`) → `pickup_province` = tên chuẩn; mã sai → 400. Khôi phục pickup cũ ở `after` (như `24-ops-edge`).
- [ ] **Step 2: Chạy** `node --test tests/62-address-codes.test.mjs` → FAIL.
- [ ] **Step 3: Migration + generate + ERD.**
- [ ] **Step 4: Cài đặt** phần service/controller. `validateAddress` giữ nguyên kiểm độ dài/điện thoại, thêm `province_code`/`ward_code` (chuỗi ≤10 ký tự) rồi đưa qua `applyAddressCodes`.
- [ ] **Step 4b: Sửa `tests/24-ops-edge.test.mjs:33-38`**: `shopBackup` lưu thêm `pickup_province_code`, `pickup_ward_code` và khôi phục ở `after` (PATCH `pickup_province` không mã giờ xoá mã của shop seed). Restore pickup ở test 62 cũng gồm mã.
- [ ] **Step 5: Restart server, chạy** 62 + `03-shops` + `24-ops-edge` → PASS.
- [ ] **Step 6: Commit** `feat(address): luu ma tinh/phuong o so dia chi va dia chi lay hang`.

### Task 3: Chuẩn hoá địa chỉ ở tạo đơn và báo phí

**Files:**
- Modify: `backend/services/shipping/index.js` (thêm `normalizeShippingAddress(raw): { ok, data } | { ok:false, message }` — parse chuỗi JSON như hai controller đang làm, object thì gọi `applyAddressCodes` với khoá `province/ward/province_code/ward_code`; `toParts` trả thêm `province_code`, `ward_code`)
- Modify: `backend/controllers/order.controller.js:248-256` và `backend/controllers/shipment.controller.js:60-67` (thay đoạn parse bằng `normalizeShippingAddress`; `ok:false` → 400)
- Test: `backend/tests/63-order-address-codes.test.mjs`

**Interfaces:**
- Consumes: `applyAddressCodes` (Task 1).
- Produces: `normalizeShippingAddress`; `toParts(a) → { province, district, ward, address, province_code, ward_code }` (Task 4 dùng).

- [ ] **Step 1: Viết test thất bại** (buyer, 1 sản phẩm còn hàng; huỷ đơn tạo ra ở `after`):
  - `POST /shipping/quote` với `shipping_address` có `province_code:'01', ward_code:'00004'` → 200.
  - `POST /shipping/quote` và `POST /orders` với `ward_code` thuộc tỉnh khác → 400.
  - Đặt đơn COD với mã hợp lệ → `orders[0].shipping_address.province === 'Thành phố Hà Nội'`, có `ward_code: '00004'`.
  - `don voi dia chi cu khong ma van dat duoc`: `shipping_address` kiểu cũ `{ province:'Ha Noi', district:'Ba Dinh', ward:'Phuc Xa', ... }` → quote 200, đặt đơn thành công.
- [ ] **Step 2: Chạy** → FAIL (400 chưa có, chưa có mã).
- [ ] **Step 3: Cài đặt** như mô tả Files.
- [ ] **Step 4: Restart server, chạy** 63 + `19-shipping` + `24-ops-edge` + `26-shipper-fraud` → PASS.
- [ ] **Step 5: Commit** `feat(orders): kiem ma tinh/phuong khi bao phi va dat hang`.

### Task 4: Adapter GHN dùng danh mục v3 + gửi điểm gửi + script smoke

**Files:**
- Modify: `backend/services/shipping/providers/ghn.js`
- Modify: `backend/services/shipping/index.js` (`quoteShippingForGroups`: `from` lấy thêm `pickup_province_code`/`pickup_ward_code` → `province_code`/`ward_code`)
- Modify: `backend/services/shipping/shipment.service.js` (`from` trong `createShipmentForOrder` mang thêm mã tương tự)
- Modify: `backend/tests/25-review-round2.test.mjs:167` (mock fetch thêm URL v3 nếu cần để test cũ vẫn xanh)
- Create: `backend/scripts/ghn-smoke.js` + script `"ghn:smoke"` trong `backend/package.json`
- Test: `backend/tests/64-ghn-adapter.test.mjs`

**Interfaces:**
- Consumes: `toParts` có mã (Task 3).
- Produces: `ghn.resolveAddress(addr): Promise<{ provinceId: number, districtId: number, wardCode: string }>` (export có tên để test); `quote`/`createShipment` giữ chữ ký cũ.

Giả định về GHN (ghi vào comment đầu file, kiểm lại bằng `ghn:smoke` khi có token): `GET v3/master-data/province/all` → `data: [{ ProvinceID, ProvinceName, NameExtension? }]`; `POST v3/master-data/ward/all-by-province-id` `{ province_id, offset, limit: 200 }` lặp tới hết → `data: [{ WardCode, WardName, DistrictID?, NameExtension? }]`; phí/tạo đơn vẫn cần `to_district_id`/`to_ward_code`, `from_district_id`/`from_ward_code`.

- [ ] **Step 1: Viết test thất bại** `64-ghn-adapter.test.mjs` (thay `globalThis.fetch`, ghi lại body từng request; đặt `GHN_TOKEN`/`GHN_SHOP_ID` giả, trả lại ở `finally`; dùng tên tỉnh/phường giả để cache 24h của module không đụng test 25):
  - `resolveAddress({ province: 'Thành phố Test', ward: 'Phường Một' })` với mock v3 có `DistrictID: 7, WardCode: 'W1'` → `{ provinceId, districtId: 7, wardCode: 'W1' }`; khớp được cả khi tên chỉ trùng `NameExtension`.
  - `quote` gửi body `fee` có `to_district_id`, `to_ward_code`, **và** `from_district_id`, `from_ward_code` của điểm gửi.
  - `ghn quote loi thi nem AppError`: phường không có `DistrictID` → reject `/GHN/`; tỉnh không tìm thấy → reject `/GHN/`; `fetch` ném lỗi mạng → reject `/GHN/`.
  - Địa chỉ cũ có `district` mà không có `ward_code` → vẫn đi đường v2 cũ (province → district → ward) như hiện nay, **kể cả thiếu ward** (giữ `ward?.WardCode` lỏng như `ghn.js:62`) — test 25 gửi `from: { province, district }` không có ward và phải tiếp tục xanh.
- [ ] **Step 2: Chạy** → FAIL.
- [ ] **Step 3: Cài đặt** `resolveAddress` (cache master như hiện tại, phân trang ward 200/lần), dùng cho cả `from` và `to` trong `quote` và `createShipment`; `createShipment` gửi thêm `from_district_id`/`from_ward_code`/`to_district_id`/`to_ward_code` bên cạnh các trường tên hiện có. So khớp tên dùng `normalizeText` của `lib/vietnamese.js` + bỏ tiền tố như `matchByName`.
- [ ] **Step 4: Chạy** 64 + 25 + 19 → PASS.
- [ ] **Step 5: Viết `ghn-smoke.js`:** thiếu `GHN_TOKEN`/`GHN_SHOP_ID` → in hướng dẫn và thoát 0. Có → in số tỉnh, `resolveAddress` một địa chỉ Hà Nội và một TP.HCM, báo phí, tạo vận đơn thử rồi huỷ ngay, in mã vận đơn. Chạy `npm run ghn:smoke` không token → in hướng dẫn.
- [ ] **Step 6: Commit** `feat(shipping): GHN dung danh muc 2 cap, bao phi gui ca diem lay hang`.

### Task 5: Seed có địa chỉ chuẩn

**Files:**
- Modify: `backend/seed/index.js` (shop demo: `pickup_province/ward/address` + `pickup_*_code` lấy từ `vn-admin-units.json`; địa chỉ mẫu của buyer, nếu seed có tạo, cũng thêm mã)
- Test: assert mới trong `62-address-codes` (chỉ kiểm các shop seed theo slug `tech-world`, `gadget-hub` — test 03 tạo shop active không mã nên không kiểm "mọi shop active"; `demo-readiness.test.mjs` không nằm trong glob `npm test`)

- [ ] **Step 1: Viết assert thất bại:** shop slug `tech-world` và `gadget-hub` có `pickup_ward_code` và `listWards(pickup_province_code)` chứa nó.
- [ ] **Step 2: Chạy** → FAIL.
- [ ] **Step 3: Sửa seed** (mỗi shop một phường thật ở Hà Nội/TP.HCM/Đà Nẵng, tên lấy từ JSON qua `location.service`, không gõ tay).
- [ ] **Step 4: Chạy toàn bộ** `npm test` (server chạy, có reseed) → PASS hết; sau đó `npm run embed:products` (thiếu `GEMINI_API_KEY` → bỏ qua, ghi lại).
- [ ] **Step 5: Commit** `chore(seed): dia chi lay hang cua shop demo co ma tinh/phuong`.

### Task 6: Ô chọn Tỉnh → Phường ở frontend

**Files:**
- Create: `frontend/src/client/services/locationService.ts` (`getProvinces(): Promise<AdminUnit[]>`, `getWards(provinceCode: string): Promise<AdminUnit[]>`, `type AdminUnit = { code: string; name: string }`)
- Create: `frontend/src/client/hooks/useLocations.ts` (`useProvinces()`, `useWards(provinceCode: string | null)` — `staleTime: Infinity`, `enabled` khi có mã)
- Create: `frontend/src/client/components/address/AdminUnitPicker.tsx`
- Create: `frontend/src/client/utils/vnText.ts` (`foldVietnamese(s: string): string` — bỏ dấu + `đ→d` + lower, dùng để lọc)
- Modify: `frontend/src/client/components/profile/AddressBook.tsx`, `frontend/src/client/pages/Checkout.tsx` (form nhập tay + payload quote/order/save gửi `province_code`, `ward_code`), `frontend/src/client/components/profile/SellerApplyWizard.tsx`, `frontend/src/seller/pages/shop/Profile.tsx`, kiểu `Address` (thêm `province_code?: string | null`, `ward_code?: string | null`)
- Modify e2e: `frontend/e2e/01-buyer-checkout.spec.ts`, `08-partial-checkout.spec.ts`, `14-address-book.spec.ts`, `07-seller-onboarding.spec.ts` (chọn từ danh sách thay vì `fill`)

**Interfaces:**
- Consumes: `/api/locations/*` (Task 1); API địa chỉ/shop/đơn nhận mã (Task 2–3).
- Produces: `<AdminUnitPicker value={{ province_code, province, ward_code, ward }} onChange={(v) => …} error?: string idPrefix: string />`. Mỗi ô là combobox: input gõ để lọc (`foldVietnamese`), danh sách tối đa ~50 dòng, chọn bằng click hoặc Enter/↑↓, `aria` đủ để Playwright `getByRole('combobox', { name: 'Province / City' })` / `'Ward / Commune'` và `getByRole('option', { name })`. Rời ô mà chưa chọn → trả về giá trị đã chọn trước đó. Đổi tỉnh → xoá phường.

- [ ] **Step 1: Sửa e2e trước** (`14-address-book`): chọn `Thành phố Hồ Chí Minh` rồi một phường; thêm case đổi tỉnh thì phường trống và nút Save báo lỗi thiếu phường. Sửa các assert chuỗi địa chỉ `14-address-book.spec.ts:62,68` (`'9 Trang Tien, Ha Noi'`, `'1 Le Loi, Ho Chi Minh'`) theo tên chuẩn + phường. Chạy `npm run e2e -- 14-address-book` → FAIL.
- [ ] **Step 2: Cài đặt** service, hook, util, `AdminUnitPicker`. Địa chỉ cũ không mã khi mở form sửa: thử khớp tên với danh sách đã tải (so `foldVietnamese` sau khi bỏ tiền tố), không khớp thì để trống.
- [ ] **Step 3: Thay ô gõ tay** ở 4 form; ẩn District ở form mới (giữ hiển thị district cũ ở chỗ chỉ hiện địa chỉ). Bỏ `vnProvinces.ts` nếu không còn ai dùng.
- [ ] **Step 4: Sửa các e2e còn lại** theo cách chọn mới: `01-buyer-checkout.spec.ts:47`, `08-partial-checkout.spec.ts:25` (`getByPlaceholder('Province / City').fill`), `07-seller-onboarding.spec.ts:20-22` (fill theo placeholder `'Ha Noi'`, `'Hoan Kiem'`, `'Trang Tien'`).
- [ ] **Step 5: Kiểm** `npm run lint`, `npm run build`, `npx tsc --noEmit -p tsconfig.json`, `npm run e2e -- 01 07 08 14` → xanh (test `10-buyer-orders` đỏ sẵn trên main, không tính).
- [ ] **Step 6: Commit** `feat(ui): chon tinh/phuong tu danh sach o so dia chi, checkout va shop`.

### Task 7: Tài liệu, kiểm chứng cuối, PR

**Files:**
- Modify: `backend/docs/architecture.md` (mục địa chỉ ~dòng 748: thay mô tả datalist bằng danh mục + mã; mục vận chuyển: GHN v3, `ghn:smoke`)
- Modify: `backend/.env.example` (comment cạnh `GHN_*`: cách lấy token sandbox, `npm run ghn:smoke`)

- [ ] **Step 1: Cập nhật tài liệu.**
- [ ] **Step 2: Chạy lại toàn bộ** backend `npm test`, frontend lint/build/tsc → xanh.
- [ ] **Step 3: Commit** `docs: dia chi co ma va GHN 2 cap`.
- [ ] **Step 4: Push** `git push -u origin feat/ghn-shipping`; chưa có `gh` → đưa link tạo PR git in ra. Mô tả PR: thay đổi, lệnh kiểm chứng + kết quả, chưa chạy GHN thật (chờ token), GHTK có thể rơi về phí cố định với địa chỉ mới.
