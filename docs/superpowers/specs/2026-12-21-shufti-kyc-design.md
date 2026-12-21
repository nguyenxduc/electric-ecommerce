# Thiết kế: Xác minh danh tính người bán (KYC) để tự duyệt shop

Ngày: 2026-12-21 · Branch: `feat/shufti-kyc`

## 1. Mục đích

Partner giao việc dùng Shufti Pro (dịch vụ eKYC) để **tự duyệt** đơn mở shop thay cho admin xem tay. Hiện tại người dùng nộp đơn (`POST /shops/apply`) → shop `pending` → admin tự bấm Duyệt / Từ chối, không có bước kiểm tra danh tính nào.

Sau khi làm: người bán chụp giấy tờ + khuôn mặt, dịch vụ xác minh trả kết quả, server tự chuyển shop sang `active` (Đạt), `rejected` kèm lý do (Không đạt), hoặc giữ `pending` cho admin xem (Nghi ngờ / lỗi).

Quyết định của user (2026-12-21):
- **Cách 1**: kết quả Đạt thì tự duyệt luôn, ca nghi ngờ/lỗi chuyển admin duyệt tay.
- **Shufti thật tích hợp sau.** Làm trước toàn bộ luồng với **chế độ giả lập**, thiết kế sẵn chỗ cắm adapter Shufti. Gói miễn phí Shufti (10 lượt/tháng, không cần thẻ) dùng lúc demo khi đã tích hợp.
- Chỉ áp dụng cho người mở shop, không cho người mua.
- **Cập nhật 2026-12-21:** user đã có tài khoản Shufti → làm adapter Shufti (sandbox/trial) **ngay trong đợt này** (mục 5.8 không còn là "đợt sau"). Admin không phân biệt nguồn trên giao diện.

## 2. Mục tiêu / Không làm / Không được xảy ra

**Mục tiêu**
- Người bán có shop `pending` bấm "Xác minh danh tính" → làm bước xác minh → shop tự cập nhật trạng thái, có thông báo.
- Chế độ giả lập demo được đủ 3 kết quả (Đạt / Không đạt / Nghi ngờ) mà không cần key, không cần mạng.
- Admin thấy kết quả xác minh ở danh sách shop (nhãn như nhau dù là giả lập hay Shufti); vẫn duyệt/từ chối tay được bất cứ lúc nào.
- Dịch vụ xác minh sập / chậm thì người bán không bị kẹt: đơn vẫn chờ admin duyệt tay như hiện nay (mục 5.4a).
- Đổi sang Shufti thật chỉ bằng `.env` + adapter, không sửa luồng.

**Không làm (đợt này)**
- Adapter Shufti thật (gọi API, kiểm chữ ký callback, đổi sự kiện → kết quả): mục 5.8, làm khi user có key.
- KYC cho người mua; sàng lọc AML; xác minh địa chỉ.
- Tự xác minh lại khi người bán sửa thông tin shop; treo shop dựa trên KYC.
- Job hỏi trạng thái Shufti khi mất callback (làm cùng adapter thật).

**Không được xảy ra**
- Shop tự `active` mà không có kết quả Đạt đã xác thực (callback Shufti sai chữ ký, hoặc gọi API giả lập khi không ở chế độ giả lập).
- Kết quả xác minh **ghi đè quyết định admin** đã đưa ra (admin đã duyệt/từ chối trước khi kết quả về thì giữ nguyên).
- Server sàn **lưu ảnh giấy tờ / khuôn mặt**. Với Shufti, người bán chụp trên trang của Shufti; với giả lập, ảnh chỉ xem trước trong trình duyệt, không gửi lên.
- Chế độ giả lập dùng được trên production.
- Một người tiêu hết 10 lượt miễn phí/tháng (giới hạn số lần thử, mục 5.4).

## 3. Ràng buộc

- Phân tầng route → controller → service; service không biết `req/res`. Logic duyệt/từ chối shop hiện nằm trong `controllers/shop.controller.js` (`approveShop`, `rejectShop`) nên phải tách ra service để luồng KYC dùng chung (controller không được gọi controller, service không gọi controller).
- Theo khuôn đã có: adapter + `mock` như vận chuyển (`services/shipping/providers/*`), callback public xác thực bằng chữ ký như MoMo/VNPay, cập nhật có điều kiện để callback phát lại không ghi hai lần.
- Shufti gửi kết quả qua callback tới URL public: lúc demo thật cần mở cổng (ngrok), dùng chung với webhook GHN (việc 4).
- Comment/tài liệu tiếng Việt; test backend `tests/68-shop-kyc.test.mjs`; sửa `backend/docs/architecture.md` mục 6 (vòng đời gian hàng); đổi schema thì sinh ERD.

## 4. Các hướng đã cân nhắc

1. **Chỉ gắn nhãn "Đã xác minh", admin vẫn duyệt cuối** — an toàn nhưng không phải "tự duyệt". User không chọn.
2. **Tự duyệt khi Đạt, ca khó chuyển admin (chọn).** Đúng yêu cầu partner; ca nghi ngờ vẫn có người xem.
3. **Bắt buộc KYC mới được duyệt (khoá nút duyệt tay của admin)** — chặt hơn nhưng demo dễ kẹt khi hết lượt/lỗi mạng. Không chọn: admin vẫn duyệt tay được (quyết định của Claude, user có thể sửa).

Về cách giả lập: (a) bộ giả lập phía server tự quyết kết quả theo quy tắc ngầm (tên file, số CCCD...) — khó trình diễn; (b) **trang giả lập có ô chọn kết quả (chọn)** — chủ động bấm ra từng trường hợp trước hội đồng, ghi rõ là giả lập.

## 5. Thiết kế

### 5.1 Trạng thái

Trạng thái shop **giữ nguyên** (`pending | active | rejected | suspended`). Thêm trạng thái của từng lần xác minh:

```
pending  → accepted   (Đạt: shop pending → active, tự duyệt)
         → declined   (Không đạt: shop pending → rejected, lý do từ dịch vụ)
         → review     (Nghi ngờ / dịch vụ báo lỗi: shop giữ pending, admin xem)
         → expired    (quá 30 phút không có kết quả: cho thử lại)
```

Shop bị từ chối vì KYC → người bán sửa/nộp lại như hiện nay (`PATCH /shops/me` đưa về `pending`) → xác minh lại.

### 5.2 Schema (migration `shop_verifications`)

Bảng mới `shop_verifications`:

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | BigInt PK | |
| `shop_id` | BigInt FK → shops | index |
| `provider` | String | `mock` \| `shufti` |
| `reference` | String @unique | mã gửi dịch vụ, callback tìm theo mã này |
| `status` | String | `pending \| accepted \| declined \| review \| expired` |
| `decision_reason` | String? | lý do Không đạt / Nghi ngờ (hiện cho người bán và admin) |
| `verification_url` | String? | trang làm xác minh (Shufti hosted page hoặc trang giả lập) |
| `raw_response` | Json? | payload callback cuối (không chứa ảnh) |
| `created_at`, `completed_at` | DateTime | |

Không thêm cột vào `shops`: trạng thái KYC của shop = lần xác minh mới nhất. `approved_by` để `null` khi tự duyệt (hệ thống duyệt), audit ghi `SHOP_AUTO_APPROVE`.

### 5.3 Tách logic vòng đời shop (backend)

`services/shopLifecycle.service.js`:
- `approveShopTx(tx, shop, { actorUserId })` — đổi `active`, xoá `rejection_reason`, set `approved_at/approved_by`, nâng chủ shop lên `seller` (không hạ admin). Giống hệt `approveShop` hiện nay.
- `rejectShopTx(tx, shop, { reason })`.
- Thông báo + audit gọi sau giao dịch như hiện nay.

`approveShop` / `rejectShop` trong controller chuyển sang gọi service này (hành vi không đổi, test cũ phải xanh).

### 5.4 Luồng xác minh

`services/kyc/index.js` + `services/kyc/providers/{mock,shufti}.js`. Provider chọn bằng `KYC_PROVIDER=mock|shufti|off` (mặc định `mock`; `off` = giữ đúng luồng duyệt tay hiện nay, ẩn nút xác minh).

Interface provider:
- `createVerification({ reference, shop, owner }) → { verification_url }`
- `parseCallback(req) → { reference, outcome: accepted|declined|review, reason, raw }` (Shufti: kiểm chữ ký trước; sai → ném lỗi).

API:
- `POST /api/shops/me/verification` (đăng nhập, chủ shop): chỉ khi shop `pending` và chưa có lần xác minh `pending` còn hạn (có thì trả lại lần đó). Giới hạn **3 lần tạo / shop / 24 giờ** (giữ lượt miễn phí). Trả `{ reference, status, verification_url, provider }`.
- `GET /api/shops/me/verification`: lần mới nhất (cho trang người bán hỏi lại trạng thái).
- `POST /api/kyc/mock/complete` `{ reference, outcome, reason? }`: chỉ khi `KYC_PROVIDER=mock` và không phải production (`NODE_ENV=production` thì 404, trừ khi `KYC_MOCK_ALLOWED=1` cho máy demo); người gọi phải là chủ shop của `reference`.
- `POST /api/kyc/shufti/callback` (public, đợt sau): xác thực bằng chữ ký header `Signature`.

Ghi kết quả — `applyVerificationResult(reference, outcome, reason, raw)` (một chỗ cho cả mock và Shufti):
1. Cập nhật có điều kiện `status = pending → <kết quả>` (phát lại / gọi trùng thì `count = 0` → bỏ qua, trả trạng thái hiện tại).
2. Chỉ khi shop **vẫn `pending`**: `accepted` → `approveShopTx` (tự duyệt); `declined` → `rejectShopTx` với lý do `"Identity verification failed: <reason>"`; `review` → giữ `pending`.
   Shop không còn `pending` (admin đã quyết, shop bị treo...) → chỉ lưu kết quả xác minh, không đổi shop.
3. Sau giao dịch: thông báo người bán (đạt / không đạt / đang chờ admin xem), audit (`SHOP_AUTO_APPROVE`, `SHOP_AUTO_REJECT`, `SHOP_KYC_REVIEW`).

#### 5.4a Khi dịch vụ xác minh sập

| Lúc sập | Xử lý |
|---|---|
| Người bán bấm Verify identity, gọi Shufti lỗi (mạng, 5xx, quá 10 giây) | Không tạo lần xác minh, **không tính vào giới hạn 3 lần**. Trả 503 `KYC_UNAVAILABLE`; trang người bán hiện "Identity verification is temporarily unavailable. Your application stays in review and an admin will check it." + nút thử lại. Shop giữ `pending`. |
| Đã chuyển sang trang Shufti nhưng Shufti không gửi kết quả về | Lần xác minh hết hạn sau 30 phút → người bán thử lại; đợt sau thêm hỏi `/status` của Shufti khi người bán mở lại trang. |
| Shufti báo lỗi phía họ / yêu cầu không hợp lệ trong callback | `review` → admin xem tay. |
| Shufti sập kéo dài (vd. hôm demo) | Admin vẫn duyệt tay bình thường (KYC không bắt buộc). Đổi `KYC_PROVIDER=mock` trên máy demo nếu muốn trình diễn luồng tự duyệt. |

**Không bao giờ** tự chuyển sang giả lập khi Shufti lỗi: giả lập cho người dùng tự chọn "Đạt", tự động lùi về nó là mở cửa cho ai cũng tự duyệt được.

Hết hạn: lần xác minh `pending` quá 30 phút coi như `expired` khi đọc/tạo lần mới (không cần job). Kết quả gửi tới cho lần đã hết hạn → 409, không đổi shop.

Frontend biết chế độ qua chính `GET /shops/me/verification` (trả `{ mode, shop_status, verification }`), không thêm vào public settings (quyết định khi code: chỉ trang người bán cần, đỡ một request).

### 5.5 Frontend người bán

- `SellerTab.tsx`, trạng thái `pending`: khối "Xác minh danh tính để được duyệt tự động" + nút **Verify identity** (ẩn khi `KYC_PROVIDER=off`, lấy từ public settings). Đang chờ → hiện trạng thái + nút tiếp tục; `review` → "Đang chờ admin xem lại"; bị từ chối → lý do như hiện nay.
- Bấm nút → gọi `POST /shops/me/verification` → chuyển sang `verification_url`.
- **Trang giả lập** `/seller/verify/:reference` (chỉ dùng với provider `mock`): dải cảnh báo "Chế độ giả lập — không gửi ảnh đi đâu", 2 ô chọn ảnh giấy tờ + selfie (chỉ xem trước trong trình duyệt), ô **"Kết quả giả lập: Đạt / Không đạt / Nghi ngờ"** (+ ô lý do khi Không đạt), nút Submit → `POST /kyc/mock/complete` → quay về `/profile?tab=seller` với trạng thái mới.
- Service + hook TanStack Query theo quy ước (`shopService.ts`, `useShopVerification`).

### 5.6 Frontend admin

`admin/pages/shops/List.tsx`: cột **Identity**: `Verified` / `Failed: <lý do>` / `Needs review` / `Pending` / `—`. **Không** ghi nguồn (giả lập hay Shufti) trên giao diện — quyết định của user; cột `provider` vẫn lưu trong DB cho audit/báo cáo. Lọc nhanh "Needs review". Nút Duyệt / Từ chối giữ nguyên.

### 5.7 Kiểm thử

Backend `68-shop-kyc` (provider `mock`):
- Tạo xác minh: chỉ chủ shop `pending`; người khác/không có shop → 403/404; quá 3 lần/24h → 429; lần đang chờ thì trả lại chính nó.
- `accepted` → shop `active`, chủ shop thành `seller`, `approved_by` null, audit `SHOP_AUTO_APPROVE`.
- `declined` → `rejected` kèm lý do; nộp lại → xác minh lại được.
- `review` → giữ `pending`.
- Gọi kết quả 2 lần → lần hai không đổi gì.
- Admin đã từ chối trước → kết quả `accepted` về sau không bật shop lên.
- Người khác gọi `mock/complete` cho `reference` không phải của mình → 403; lần đã hết hạn → 409.
- Chế độ `off` và chặn giả lập trên production: kiểm bằng test đơn vị gọi thẳng hàm chọn provider với env khác nhau (server test chạy một cấu hình cố định nên không đổi env giữa chừng được).
- Test duyệt/từ chối tay cũ vẫn xanh sau khi tách service.
- Provider ném lỗi khi tạo (giả lập lỗi bằng test đơn vị với provider giả): trả 503 `KYC_UNAVAILABLE`, không tạo bản ghi, không trừ lượt.

E2E: người dùng mới nộp đơn mở shop → Verify identity → trang giả lập chọn Đạt → thấy shop live và vào được Seller Dashboard.

### 5.8 Adapter Shufti thật (đã làm 2026-12-21, chưa chạy với key thật)

Bước 0: thử bằng tài khoản Free (bộ Test ID Samples) xem CCCD Việt Nam có được hỗ trợ không; không thì chỉ nhận hộ chiếu.

- `createVerification`: `POST https://api.shuftipro.com/` (Basic auth `SHUFTI_CLIENT_ID:SHUFTI_SECRET_KEY`), gửi `reference`, `callback_url` (`SHUFTI_CALLBACK_URL`), `redirect_url` (về `/profile?tab=seller`), `country: "VN"`, `document` (id_card/passport), `face`. Nhận `verification_url` (trang chụp hosted của Shufti).
  - Cập nhật sau lần thử sandbox đầu tiên: gửi `redirect_url` khi domain chưa khai báo trong Backoffice thì Shufti trả `request.invalid` ("redirect domain is not registered"). Nay chỉ gửi khi đặt `SHUFTI_REDIRECT_URL`; mặc định frontend mở trang Shufti ở **tab mới**, tab của sàn tự hỏi kết quả mỗi 5 giây.
  - Tài khoản trial: `SHUFTI_SANDBOX_JOURNEY_ID` gửi `sandbox_journey_id`, Shufti không xử lý ảnh mà trả kết quả cài sẵn trong journey (tài liệu "Sandbox for Trial Accounts") → demo bằng ảnh bất kỳ.
- `parseCallback`: kiểm header `Signature` = `sha256(raw_body + sha256(secret_key))` (cách ký cho tài khoản đăng ký sau 15/03/2023, theo tài liệu Shufti; so sánh chống tấn công thời gian). Cần body thô: route này dùng `express.raw`.
- Đổi sự kiện → kết quả (theo bảng sự kiện trong tài liệu Shufti): `verification.accepted` → `accepted`; `verification.declined` → `declined` + `declined_reason`; `verification.cancelled` / `request.timeout` → lần xác minh hết hạn, người bán thử lại (đổi so với bản đầu: người bán tự huỷ không nên bắt admin xem); `review.pending`, `request.invalid`, `request.unauthorized`, `request.deleted` → `review`; còn lại (`request.pending`, `request.received`...) → bỏ qua.
- `raw_response` chỉ giữ event, reference, verification_result, declined_reason/codes, country; bỏ `proofs` (link ảnh) và `verification_data` (dữ liệu cá nhân).
- Dự phòng mất callback: `POST /status` của Shufti (kiểm chữ ký phản hồi), gọi khi người bán mở/hỏi lại trang (trang tự hỏi mỗi 5 giây khi đang chờ). Nhờ đó chạy được trên localhost không cần ngrok; `SHUFTI_CALLBACK_URL` là tuỳ chọn.
- Test: callback ký bằng secret thử (sai chữ ký → 401, sửa payload sau khi ký → 401, đúng → ghi kết quả), không gọi Shufti thật trong test tự động (10 lượt/tháng).

### 5.9 Biến môi trường (`.env.example`)

`KYC_PROVIDER=mock`, `KYC_MOCK_ALLOWED=` (chỉ máy demo production), `SHUFTI_CLIENT_ID=`, `SHUFTI_SECRET_KEY=`, `SHUFTI_CALLBACK_URL=` (đợt sau).

## 6. Quyết định của Claude (user có thể sửa)

- Admin vẫn duyệt/từ chối tay được, KYC không bắt buộc (hướng 3 bị loại).
- `KYC_PROVIDER` mặc định `mock` để máy dev/partner demo được ngay.
- Giới hạn 3 lần/shop/24h; hết hạn sau 30 phút.
- Lý do từ chối do KYC hiện thẳng cho người bán (tiếng Anh như giao diện hiện tại).
- Không lưu ảnh ở bất kỳ chế độ nào.

## 7. Để builder tự quyết

Tên component/hook cụ thể, bố cục trang giả lập, câu chữ thông báo, cách hiển thị cột Identity ở admin.
