# Thiết kế: Tích hợp GHN thật + chọn địa chỉ có cấu trúc

Ngày: 2026-12-17 · Branch: `feat/ghn-shipping`

## 1. Mục đích

Partner yêu cầu sàn dùng GHN (Giao Hàng Nhanh) thật để tính phí ship và giao hàng. Mục tiêu thực tế là demo khoá luận trông như sàn thật (giả định của Claude, user chưa nói rõ).

Hạ tầng vận chuyển đã có sẵn và chạy được với carrier `mock`: admin chọn `shipping_provider` (`mock|ghn|ghtk`) và `shipping_rate_mode` (`flat|carrier`), báo phí ở checkout (`services/shipping/index.js`), tạo/huỷ vận đơn, in nhãn, webhook `/api/shipments/webhook/:carrier?token=`, job `syncShipments`, đối soát COD. Adapter `providers/ghn.js` đã viết theo tài liệu nhưng **chưa từng gọi GHN thật**.

Có hai lỗ hổng làm GHN thật hỏng:

1. **Địa chỉ là ô gõ tay** (sổ địa chỉ, checkout, địa chỉ lấy hàng của shop). Adapter so tên với danh mục GHN, nên gõ "Q.1" hay sai dấu là báo phí lỗi và checkout lặng lẽ quay về phí cố định.
2. **Báo phí GHN không gửi địa chỉ lấy hàng của shop.** GHN tính như thể mọi shop gửi từ địa chỉ đăng ký của tài khoản GHN, sai với sàn nhiều shop.

## 2. Mục tiêu / Không làm / Không được xảy ra

**Mục tiêu**
- Người dùng chọn Tỉnh → Phường/Xã từ danh sách (gõ để lọc, bắt buộc chọn), số nhà và đường gõ tự do. Giống Shopee nhưng không có bản đồ.
- Dùng chung cho 3 chỗ: sổ địa chỉ (`AddressBook.tsx`), checkout (`Checkout.tsx`), địa chỉ lấy hàng của shop (`SellerApplyWizard.tsx`, `seller/pages/shop/Profile.tsx`).
- Lưu mã hành chính chuẩn bên cạnh tên.
- Adapter GHN báo phí và tạo vận đơn đúng điểm gửi của từng shop và điểm nhận, dựa trên tên chuẩn thay vì chữ người dùng gõ.
- Dev/test chạy được khi không có token GHN và không có mạng.

**Không làm**
- Bản đồ / ghim toạ độ (tốn key Google Maps, GHN không cần toạ độ để tính phí).
- Shufti (KYC). Là một spec riêng sau.
- Tự động bắt người dùng cũ sửa địa chỉ, chuyển đổi hàng loạt dữ liệu cũ.
- GHTK. Adapter vẫn chạy theo tên như cũ, chỉ hưởng lợi gián tiếp vì tên giờ chuẩn hơn.

**Không được xảy ra**
- Checkout bị chặn hoặc lỗi vì GHN lỗi hay địa chỉ cũ thiếu mã. Hành vi rơi về phí cố định hiện tại phải giữ nguyên.
- Địa chỉ cũ (chỉ có tên, có thể có `district`) không hiển thị được hoặc không đặt hàng được.
- Test backend phụ thuộc mạng hoặc token thật.

## 3. Ràng buộc

- Từ 01/07/2025 Việt Nam còn 2 cấp: 34 tỉnh/thành, khoảng 3.321 phường/xã (QĐ 19/2025/QĐ-TTg). App đã dùng 34 tỉnh (`frontend/src/client/utils/vnProvinces.ts`), `district` đang là tuỳ chọn.
- GHN đã có danh mục 2 cấp (`v3/master-data/province/all`, `v3/master-data/ward/all-by-province-id`), nhưng **chưa xác nhận** API tính phí/tạo đơn nhận địa chỉ 2 cấp như thế nào (mã phường mới? vẫn cần `district_id`? cờ kiểu `is_new_to_address`?). Không có token sandbox để thử. Thiết kế phải cô lập điều chưa chắc này trong `providers/ghn.js`.
- Quy ước repo: route → controller → service; tiếng Việt dùng `backend/lib/vietnamese.js`; frontend gọi API qua service + hook TanStack Query; đổi schema thì sinh lại ERD; test mới `backend/tests/NN-*.test.mjs`.
- Tiền trong DB là USD, carrier dùng VND (`usdToVnd`/`vndToUsd` có sẵn).

## 4. Các hướng đã cân nhắc

- **A. Danh sách chọn, lưu mã (đã chọn).** Ô Tỉnh/Phường gõ để lọc rồi bắt buộc chọn, lưu mã + tên. Báo phí đáng tin. Tốn công: migration, component dùng chung, sửa 3–4 form.
- **B. Giữ ô gõ tay, so tên lỏng hơn.** Nhanh, nhưng vẫn lỗi khi gõ sai, demo dễ vỡ.
- **C. Như A + bản đồ ghim vị trí như Shopee.** Đẹp hơn nhưng cần key Google Maps có phí, GHN không dùng toạ độ. Loại.

User chọn A (kiểu Shopee, bỏ bản đồ) sau khi xem phác thảo.

Trong A, nguồn danh mục địa chỉ có hai lựa chọn:
- **A1. Danh mục chuẩn nhà nước đóng gói trong repo (đã chọn, quyết định của Claude).** File JSON tĩnh 34 tỉnh + phường/xã với mã hành chính chính thức. Không phụ thuộc GHN, chạy offline, dùng được cho mọi carrier. Adapter GHN tự đổi tên chuẩn sang ID của GHN.
- **A2. Lấy thẳng danh mục từ GHN và lưu ID GHN.** Khớp GHN tuyệt đối nhưng cần token mới có dữ liệu, khoá chặt vào một hãng, và mã GHN đang trong giai đoạn đổi sang 2 cấp.

## 5. Thiết kế

### 5.1 Dữ liệu địa chỉ chuẩn
- `backend/data/vn-admin-units.json`: `[{ code, name, wards: [{ code, name }] }]`, 34 tỉnh, phường/xã theo QĐ 19/2025. Lấy từ một bộ dữ liệu mở có giấy phép cho phép dùng lại (ghi nguồn + giấy phép trong file README cạnh nó).
- `backend/services/location.service.js`: nạp file một lần, `listProvinces()`, `listWards(provinceCode)`, `findProvince/findWard(code)`, `matchByName(...)` dùng `vietnamese.js` (dùng cho địa chỉ cũ chỉ có tên).
- API công khai, không cần đăng nhập, cache được: `GET /api/locations/provinces`, `GET /api/locations/provinces/:code/wards`.

### 5.2 Schema (migration `address_admin_codes`)
- `UserAddress`: thêm `province_code String?`, `ward_code String?`.
- `Shop`: thêm `pickup_province_code String?`, `pickup_ward_code String?`.
- `Order.shipping_address` (JSON) / `OrderGroup.shipping_address`: thêm khoá `province_code`, `ward_code` khi có. Không đổi kiểu cột.
- Giữ nguyên các cột tên (`province`, `district`, `ward`, `pickup_*`). Tên vẫn được lưu để hiển thị và cho carrier đi theo tên.

### 5.3 Ghi địa chỉ (backend)
- `address.service.validateAddress` và phần ghi `pickup_*` trong `shop.controller.js`: nếu client gửi `province_code`/`ward_code` thì kiểm mã có tồn tại, phường thuộc đúng tỉnh, và **ghi đè tên bằng tên chuẩn** từ danh mục. Mã sai → 400. Không gửi mã → hành vi cũ (tên tự do), để client cũ và test cũ không vỡ.
- Order: khi checkout từ địa chỉ có mã, `shipping_address` mang theo mã.

### 5.4 Component chọn địa chỉ (frontend)
- `frontend/src/client/components/address/AdminUnitPicker.tsx` (tên do builder chốt): ô Tỉnh rồi ô Phường/Xã, mỗi ô gõ để lọc (không phân biệt dấu), bắt buộc chọn một dòng; đổi tỉnh thì xoá phường. Trả `{ province_code, province, ward_code, ward }`.
- `locationService.ts` + hook `useProvinces` / `useWards(code)` (TanStack Query, `staleTime` dài).
- Thay ô gõ tay ở `AddressBook.tsx`, `Checkout.tsx` (phần địa chỉ nhập mới), `SellerApplyWizard.tsx`, `seller/pages/shop/Profile.tsx`. Ẩn ô District ở form mới.
- Địa chỉ cũ thiếu mã: form sửa thử tự khớp theo tên (`matchByName`); không khớp thì để trống bắt chọn lại. Hiển thị địa chỉ cũ vẫn như hiện nay.

### 5.5 Adapter GHN
- Đầu vào `from`/`to` mang thêm `province_code`, `ward_code` (nếu có) bên cạnh tên.
- `resolve(addr)`: từ tên chuẩn tìm ID GHN qua danh mục GHN (cache RAM 24h như hiện tại). Toàn bộ kiến thức "GHN cần tham số gì cho địa chỉ 2 cấp" nằm ở đây.
- `quote` gửi **cả điểm gửi** (địa chỉ lấy hàng của shop) **và điểm nhận**. Hiện chỉ gửi điểm nhận.
- `createShipment` dùng cùng `resolve` cho cả hai đầu.
- Lỗi (không tìm thấy, GHN 4xx/5xx, timeout) vẫn ném `AppError` như cũ, `quoteShippingForGroups` vẫn bắt và rơi về phí cố định.
- Test: giả lập `fetch` (hoặc `callCarrier`) trả dữ liệu mẫu GHN, không gọi mạng.

### 5.6 Kiểm chứng với GHN thật
- Khi có `GHN_TOKEN` + `GHN_SHOP_ID` sandbox: script `backend/scripts/ghn-smoke.js` gọi danh mục, báo phí, tạo rồi huỷ một vận đơn, in kết quả. Chạy tay, không nằm trong `npm test`.
- Chưa có token: ghi rõ trong PR là adapter mới kiểm bằng dữ liệu giả lập, chưa chạy thật.

### 5.7 Các điểm đã chốt sau vòng soát (quyết định của Claude, user có thể sửa)
- **GHN vẫn cần quận thì sao:** `resolve()` lấy quận từ danh mục phường v3 của GHN (phường GHN trả kèm quận/ID cần thiết). Không đóng gói bảng đối chiếu phường mới → quận cũ. Nếu GHN vẫn không tìm được → `AppError`, checkout rơi về phí cố định. Không làm checkout hỏng.
- **Định nghĩa "xong":** adapter qua test với dữ liệu GHN giả lập, `ghn-smoke.js` sẵn sàng. Chạy thật với sandbox là bước sau khi partner có token, không chặn merge (user đã đồng ý "thiếu key thì làm giả lập trước").
- **GHTK:** địa chỉ mới không có quận nên báo phí/tạo đơn GHTK có thể lỗi → vẫn rơi về phí cố định khi báo phí. Chấp nhận; GHTK không phải mục tiêu, mặc định hệ thống dùng `mock`. Ghi rõ trong PR.
- **Đơn hàng và báo phí cũng kiểm mã:** `order.controller` (tạo đơn) và `shipment.controller` (quote) chuẩn hoá `shipping_address` qua cùng hàm của `location.service`: có mã thì kiểm và ghi đè tên chuẩn, mã sai → 400; không có mã → giữ như cũ. Có test.
- **Seed:** cập nhật địa chỉ lấy hàng của các shop demo và địa chỉ mẫu sang tên chuẩn + mã, để demo GHN không rơi về phí cố định. Sửa test cũ nếu chúng kiểm chuỗi địa chỉ.

## 6. Để builder tự quyết
- Bộ dữ liệu mở cụ thể và cách chuyển sang JSON (miễn giấy phép cho phép và đủ 34 tỉnh).
- Tên file/component, chi tiết UI ô lọc (combobox tự viết hay thư viện có sẵn trong repo).
- Có giữ `vnProvinces.ts` hay thay bằng dữ liệu từ API.
- Tham số chính xác gửi GHN cho địa chỉ 2 cấp (theo tài liệu GHN tại thời điểm code; ghi giả định vào comment).
