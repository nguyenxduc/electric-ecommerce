# Quay video demo và kiểm tra trước buổi demo

Tài liệu nội bộ (chuyển từ README cũ). Tài khoản demo và voucher: xem [README](../README.md#demo-accounts).

## 1. Chuẩn bị (5 phút trước khi quay)

1. Mở **Docker Desktop** (sau khi khởi động lại máy nó không tự chạy) → `docker compose up -d db`.
2. Reset dữ liệu demo về trạng thái đẹp (xoá đơn/người dùng sinh ra lúc thử, sinh lại embedding cho AI):
   ```bash
   npm run demo:reset
   ```
3. Chạy app: `npm run dev` (gốc repo) → mở http://localhost:5173.
   Nên đặt `RATE_LIMIT_ENABLED=false` trong `backend/.env` khi quay để không bị chặn đăng nhập
   nếu phải làm lại nhiều lần.
4. Trình duyệt: zoom 100%, cửa sổ 1440×900 hoặc toàn màn hình, tắt thông báo hệ thống,
   dùng cửa sổ ẩn danh để không lẫn phiên đăng nhập cũ.

> **Quan trọng trước khi demo AI**: `npm run seed` xoá sạch dữ liệu cũ, trong đó
> có bảng `product_embeddings`. Nếu chỉ chạy `npm run seed`, chatbot RAG sẽ âm
> thầm tụt xuống chế độ tìm theo từ khoá vì không còn vector nào để truy hồi.
> Dùng `npm run seed:full` (seed + sinh lại embedding), hoặc chạy `npm run seed`
> rồi **khởi động lại backend** — startup task sẽ tự sinh embedding.

## 2. Hai cách quay

- **Tự động (khuyên dùng để có bản dự phòng)**: Playwright tự đi qua 5 màn, có chú thích
  tiếng Việt trên màn hình, **mỗi màn một file video** (lỡ hỏng chỉ quay lại màn đó):
  ```bash
  npm run demo:reset          # seed + embedding + tính gợi ý cá nhân hoá
  npm run demo:record         # chạy ẩn, video ở frontend/demo-videos/<ngày-giờ>/man-1..5.webm
  # quay lại riêng một màn (trong frontend/):
  npx playwright test -c playwright.demo.config.ts -g "Màn 2" && node e2e-demo/copy-video.mjs
  npm --prefix frontend run demo:record:headed            # xem trực tiếp trong lúc quay
  ```
  | Màn | Nội dung |
  |---|---|
  | 1 | Trang chủ, tìm `lap` / `macbok` (sai chính tả), Xiaomi 14 chọn 512GB, voucher shop, giỏ 2 shop, checkout tách đơn COD |
  | 2 | Chatbot RAG, tồn kho thời gian thực (seller Gadget Hub sửa tồn kho PS5 Slim rồi hỏi lại), chặn tiêm lệnh, tìm bằng ảnh, so sánh AI, gợi ý cá nhân hoá, kiểm duyệt review độc hại |
  | 3 | Seller: xác nhận đơn vừa đặt, tạo vận đơn, in nhãn, giả lập giao, thu nhập, biến thể, voucher shop |
  | 4 | Đăng ký + OTP, mở shop 4 bước, admin duyệt, đình chỉ Gadget Hub (khách không còn thấy) rồi mở lại, gỡ/khôi phục sản phẩm, Audit Logs `AI_GUARD_BLOCK`, System Health |
  | 5 | Điểm thưởng, chat người mua ↔ seller, trung tâm thông báo, tổng kết |

  Cổng backend khác 3000 thì thêm `E2E_API_URL=http://localhost:<cổng>/api`. Đặt
  `RATE_LIMIT_ENABLED=false` khi quay: màn 2 gọi AI nhiều lần, giới hạn 60 lượt/15 phút sẽ chặn.
  Các bước AI gặp Gemini lỗi (503 quá tải, hết hạn mức) thì tour hiện chú thích "AI đang bận"
  và đi tiếp; kiểm duyệt review khi Gemini lỗi sẽ **cho qua** (fail-open), xem lại video màn 2
  trước khi dùng. Hai mục chạy trong terminal (tranh món hàng cuối, IPN thanh toán) không nằm
  trong tour, chạy trực tiếp lúc bảo vệ.
  Video `.webm` mở được bằng trình duyệt/VLC; muốn ra `.mp4` thì kéo vào
  https://handbrake.fr hoặc dùng `ffmpeg -i man-1.webm man-1.mp4`.
- **Tự thao tác + thuyết minh**: dùng **OBS Studio** (miễn phí) hoặc **Xbox Game Bar**
  có sẵn trên Windows (`Win + Alt + R` bắt đầu/dừng quay, video lưu ở `Videos\Captures`).
  Làm theo kịch bản mục 3, nói rõ mình đang demo vai trò nào.

## 3. Kịch bản (8–10 phút, đủ 3 vai trò + AI)

**Màn 1 — Người mua (john@example.com)**

1. **Trang chủ**: banner, danh mục, *Top deals*, *Featured shops* → thấy đây là sàn nhiều người bán.
2. **Tìm kiếm**: gõ `lap` → ra laptop (tìm theo một phần từ, không dấu vẫn ra).
   Tuỳ chọn: bấm icon camera để **tìm bằng ảnh**.
3. **Chi tiết sản phẩm** (Xiaomi 14): chọn biến thể 512GB (giá đổi theo), bấm **Collect**
   voucher `TECHWORLD10` của shop, xem thẻ shop + "More from Tech World" → **Add to cart**.
4. Thêm một sản phẩm Gadget Hub → **giỏ hàng nhóm theo shop**, có ô chọn từng sản phẩm/shop.
5. **Checkout**: địa chỉ lấy từ **sổ địa chỉ** (hoặc nhập mới + "Save this address"),
   **phí ship riêng từng shop**, mở **voucher picker** (hiện lý do voucher không dùng được,
   tự chọn voucher có lợi nhất) → đặt **COD** → trang thành công → **View order**.
6. **Đơn hàng của tôi**: tab To pay / To ship / To receive / Completed..., chi tiết đơn có
   timeline vận chuyển, tổng tiền tách rõ giảm giá. Với đơn đã giao (đăng nhập jane): **Buy again**,
   **Write review**, **Request return**.
7. **AI**: mở trợ lý AI, hỏi *"Tư vấn điện thoại chụp ảnh đẹp tầm 1000 đô"* → trả lời kèm thẻ sản phẩm.
   Tuỳ chọn: tick 2 sản phẩm → **Compare** → bảng so sánh do AI sinh.

**Màn 2 — Seller (seller1@example.com)**

1. **Seller dashboard**: khối **To-do** (chờ xác nhận / chờ giao / trả hàng / tin nhắn / sắp hết hàng).
2. **My Orders**: bấm *To confirm* → **Confirm** ngay trên dòng (hoặc chọn nhiều đơn → *Confirm selected*),
   **Export CSV**. Đơn MoMo chưa trả tiền hiện *Awaiting payment* (không cho giao).
3. **Chi tiết đơn**: **Create shipment** → **Print label** → giả lập vận chuyển (Demo) → delivered.
4. **My income**: đã giải ngân / đang chờ / phí sàn 5% / thực nhận.
5. **Products**: form có kiểm tra lỗi, **ma trận biến thể** (Color × Storage tự sinh dòng),
   bật/tắt **Live/Hidden**. **Shop Vouchers**: sửa / tạm dừng / hẹn giờ voucher.

**Màn 3 — Đăng ký bán hàng + Admin**

1. Đăng nhập `charlie@example.com` (user thường, chưa có shop — đăng ký tài khoản mới thì
   phải nhập mã gửi qua email) → Profile → **Sell on Marketplace** → wizard 4 bước
   (thông tin shop → địa chỉ lấy hàng → thuế → xác nhận) → trạng thái *Under review*.
2. **Admin** (`/admin`): To-do → *Shop applications* → **Review** hồ sơ → **Approve**
   (Reject bắt buộc ghi lý do). User được chuyển thành seller ngay.
3. **Kiểm duyệt**: Products → **Take down** một sản phẩm kèm lý do → người mua không thấy nữa,
   seller không tự bật lại được → **Restore**.
4. **Customers**: **Suspend** một tài khoản → người đó bị đăng xuất ngay và thấy lý do; khoá seller
   thì shop của họ cũng tạm ngừng bán → **Unsuspend**.

> Mẹo: quay từng màn thành file riêng rồi ghép, lỡ sai thì chỉ quay lại một màn.
> Trước mỗi lần quay lại toàn bộ, chạy `npm run demo:reset`.

## 4. Kiểm tra sẵn sàng trước khi demo

Các suite trong `backend/tests/` là kiểm thử hồi quy: chúng **seed lại dữ liệu** rồi kiểm chứng
nghiệp vụ. Còn `test:demo` chạy trên **đúng dữ liệu sắp đem đi demo** và **chỉ
đọc** — không tạo đơn, không đình chỉ shop, không đổi trạng thái gì:

```bash
cd backend
npm run test:demo
```

Bộ này soi lại toàn bộ kịch bản demo ở mục 3: 5 tài khoản đăng nhập được, hai
gian hàng còn active và còn hàng, Gadget Hub còn phí ship riêng, 4 mã voucher
còn hiệu lực, còn đơn mở shop chờ duyệt cho Màn 3, dashboard seller còn khối
doanh thu/phí sàn, và **quan trọng nhất: `product_embeddings` không rỗng** —
đây là cái bẫy hay gặp nhất vì `npm run seed` xoá sạch bảng này và làm chatbot
RAG âm thầm tụt xuống chế độ tìm theo từ khoá.

Muốn kiểm chứng luôn cả đường RAG thật (tốn một lượt gọi Gemini):

```bash
DEMO_CHECK_AI=1 npm run test:demo
```

> Thứ tự khuyên dùng ngay trước buổi bảo vệ:
> `npm run seed:full` → khởi động backend → `npm run test:demo` → tất cả xanh thì demo.
