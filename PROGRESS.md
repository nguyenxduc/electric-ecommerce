# Tiến độ & việc cần làm — NGX E-Commerce

> Cập nhật: 2027-01-01. File này là **nguồn sự thật duy nhất** về "đang tới đâu".
> Đọc hết mục 0 → 4 trước khi viết dòng code nào. Xong việc thì ghi vào mục 6.

---

## 0. Dành cho AI coding agent (Cursor / Claude Code)

**Quy ước bắt buộc:**

- Database dev chạy ở **port 55432** (không phải 5432) vì máy dev đã có PostgreSQL 18 chiếm 5432. Xem `README.md` mục 1.
- Sau khi seed lại: dùng `npm run seed:full` (seed + sinh embedding). Nếu chỉ chạy `npm run seed`, bảng `product_embeddings` rỗng và chatbot RAG **âm thầm** tụt về tìm theo từ khoá — mọi số đo AI sẽ sai.
- **Quy tắc phân tầng**: route → controller → service → dữ liệu, một chiều. Controller **không được import controller khác**; service **không được biết `req`/`res`**. Xem `backend/docs/architecture.md` mục 1.
- Trước khi commit: `cd backend && npm test` (18 bộ test + `demo-readiness`, 140 ca). Test HTTP cần server đang chạy: mở một terminal khác chạy `node server.js` trước. Không commit khi test đỏ. Lệnh này **seed lại DB**, chạy xong nhớ `npm run embed:products`.
- Đo lại AI: `npm run eval:ai` → `backend/docs/ai-evaluation.md`.
- Đo truy hồi và RAG Triad: `npm run eval:rag` → `backend/docs/rag-evaluation.md`. Thêm `-- --quick` để chạy nhanh. Bản miễn phí của Gemini giới hạn 15 lượt/phút nên script tự giãn nhịp, chạy đầy đủ mất khoảng 4 phút.
- Đo tìm kiếm bằng ảnh: `npm run eval:image` — cần server đang chạy (`node server.js`), dùng thẳng ảnh có sẵn của sản phẩm seed, không cần chuẩn bị gì thêm.
- Đo nDCG gợi ý cá nhân hoá: `npm run eval:reco` — tự tạo dữ liệu giả lập cô lập rồi dọn sạch. **Chạy ngay sau `npm run seed:full`**: độ tương đồng tính trên toàn bộ đơn, nên đơn do `npm test` để lại có thể làm lệch số đo (seed cũ: từ 0.660 xuống 0.568; seed từ 2026-12-22: 0.794, không đáng kể); script in cảnh báo `[!]` khi phát hiện. Nếu script bị ngắt giữa chừng, chạy lại một lần sẽ tự dọn phần dữ liệu giả lập còn sót trước khi đo tiếp.
- Đo tải: khởi động backend với `RATE_LIMIT_ENABLED=0 node server.js` (chỉ khi đo, **không** ghi vào `.env`), rồi `npm run eval:load` → `backend/docs/load-test.md`. Thêm `LOAD_CONCURRENCY=300` để đo mức 300.
- Đo kiểm duyệt khi Gemini chậm: `REVIEW_MODERATION_TIMEOUT_MS=60000 npm run eval:ai`. Script từ chối ghi kết quả nếu có mẫu bị skip.
- Chuẩn hoá tiếng Việt: dùng `lib/vietnamese.js`, **đừng tự viết lại** `normalize("NFD")` vì chữ "đ" không tách được bằng cách đó.
- Sinh lại ERD: `npm run docs:erd` → `backend/docs/erd.md`.
- Tài liệu hành vi hệ thống: `backend/docs/architecture.md` (Mermaid). **Sửa code lõi thì sửa luôn tài liệu này.**
- Mỗi task ở mục 4 đều có "Tiêu chí nghiệm thu". Không tự coi là xong nếu chưa có test hoặc số đo chứng minh.

**Không cần làm lại:** CRUD sản phẩm / danh mục / giỏ hàng / hồ sơ, layout admin - seller - buyer, upload ảnh Cloudinary. Phần này đã chạy và đã có test bao phủ. Trọng tâm còn lại là **kỹ thuật lõi và AI**, xem mục 3 - 4.

---

## 1. Hiện trạng theo module

| Module | Trạng thái | File chính | Bằng chứng |
|---|---|---|---|
| Xác thực, phân quyền 3 lớp, xác thực email | Xong | `backend/controllers/auth.controller.js`, `middleware/auth.middleware.js` | `tests/01-auth`, `tests/02-authz` |
| Vòng đời gian hàng (đăng ký, duyệt, đình chỉ, ẩn sản phẩm theo shop) | Xong | `controllers/shop.controller.js` | `tests/03-shops` |
| Sản phẩm, biến thể màu, thông số, xoá mềm | Xong | `controllers/product.controller.js`, `lib/productQuery.js` | `tests/04-products` |
| Bộ lọc động theo thông số kỹ thuật | Xong | `routes/filter.route.js`, `docs/filter-system-summary.md` | `scripts/test-filter-logic.js` |
| Giỏ hàng gom nhiều shop | Xong | `controllers/cart.controller.js` | `tests/05-cart` |
| Two-level vouchers (platform + shop) | Done. One platform voucher and one voucher per shop apply to the same checkout | `services/coupon.service.js`, `services/pricing.service.js` | `tests/06-vouchers`, `tests/74-two-level-vouchers`, e2e `34-two-vouchers` |
| Platform income | Done. The admin sets the platform fee and sees fees, voucher cost and profit; the platform pays for its own vouchers | `services/finance.service.js`, `lib/settings.js` | `tests/75-platform-income`, `tests/40-seller-tools`, e2e `35-platform-income` |
| **Tách đơn: 1 OrderGroup → N Order** | Xong | `controllers/order.controller.js:404-520` | `tests/07-marketplace-flow` |
| **Bất biến dòng tiền** (đơn cuối hấp thụ sai số làm tròn) | Xong | `order.controller.js` — phân bổ khuyến mãi theo tỉ lệ | `tests/11-business-rules`: "bảng chi tiết tiền cộng lại đúng bằng tổng thanh toán" |
| **Chống bán vượt kho / vượt lượt voucher** bằng cập nhật có điều kiện | Xong | `order.controller.js:455-520` | `tests/11-business-rules`: voucher 1 lượt khi thanh toán đồng thời |
| Chuyển trạng thái đơn có khoá (compare-and-set) | Xong | `order.controller.js:801-980` | `tests/07`, `tests/11` |
| Thanh toán VNPay / MoMo + xác thực chữ ký IPN | Xong (VNPay có IPN/return từ 21/12; sandbox cần mã merchant hợp lệ) | `controllers/payment.controller.js`, `services/payment.service.js` | `tests/09-payment-security` (5 ca), `tests/66-vnpay` (8 ca) |
| Đổi trả: yêu cầu, duyệt, hoàn kho, thu hồi điểm | Xong | `controllers/return.controller.js` | `tests/07` |
| Khách hàng thân thiết (tích điểm, hạng, đổi điểm) | Xong | `earnPointsForOrder` trong `order.controller.js` | `tests/08-loyalty-notifications` |
| Chat thời gian thực 2 kênh + thông báo | Xong | `controllers/chat.controller.js`, Socket.IO trong `server.js` | `tests/07`, `tests/08` |
| Nhật ký thao tác (audit log) | Xong | `writeAuditLog` | ghi ở mọi lệnh tạo đơn |
| **Truy hồi lai**: full-text + trigram + vector, hợp nhất bằng RRF | Xong | `backend/ai/retrieval.js` | `tests/13-retrieval`, Recall@5 100% |
| **Function calling**: bot tự đọc giá, tồn kho, phí ship từ DB | Xong | `backend/ai/tools.js` | `docs/rag-evaluation.md` |
| **Phòng thủ tiêm lệnh ba lớp** (gồm tiêm gián tiếp qua mô tả người bán) | Xong | `backend/ai/guard.js` | `tests/12-ai-guard` 15/15 |
| **Trả lời theo luồng (SSE)** | Xong | `controllers/aiAssistant.controller.js` | sự kiện `token`/`replace`/`done` |
| Chatbot RAG điều phối chung | Xong | `backend/ai/agent.js` | `docs/rag-evaluation.md` |
| Tìm kiếm bằng hình ảnh | Xong, đã đo | `ai/imageSearch.js`, `controllers/productImageSearch.controller.js` | `scripts/evaluate-image-search.js`, 100% (20/20) |
| So sánh sản phẩm bằng AI (trả JSON có cấu trúc) | Xong | `ai/productComparison.js` | — |
| Kiểm duyệt đánh giá tự động | Xong | `ai/reviewModeration.js` | `docs/ai-evaluation.md` mục 2 |
| Thu thập phản hồi chất lượng trả lời AI | Xong | `controllers/aiFeedback.controller.js` | — |
| Gợi ý cá nhân hoá (lọc cộng tác chạy nền) | Xong, đã đo | `jobs/computeProductSimilarity.js`, `jobs/computeUserRecommendations.js`, `jobs/scheduler.js` | `scripts/evaluate-recommendations.js`, nDCG@5 0.756-0.828; `tests/72-reco-exclude-purchased` (không gợi ý lại hàng đã mua) |
| Hardening API (helmet, rate limit, guard ID, error handler) | Xong | `middleware/` | `tests/10-api-contract` |
| Đóng gói Docker + seed dữ liệu mẫu | Xong | `docker-compose.yml`, `seed/index.js` | `tests/demo-readiness` |
| Tài liệu kiến trúc + ERD sinh tự động | Xong | `docs/architecture.md`, `docs/erd.md` | `npm run docs:erd` |

---

## 2. Số đo thực tế so với KPI trong đề cương

Nguồn: `backend/docs/rag-evaluation.md` (`npm run eval:rag`, tập gắn nhãn 30 câu)
và `backend/docs/ai-evaluation.md` (`npm run eval:ai`).

| KPI đề cương | Mục tiêu | Trước 09/09 | Đo được 09/09 | Kết luận |
|---|---|---|---|---|
| Truy hồi đúng sản phẩm trong top 5 | > 75% | 62.5% | **100%** (30/30) | Đạt |
| MRR của truy hồi | - | chưa đo | **0.919** | Có số |
| Faithfulness (Ragas) | > 0.75 | chưa đo | **1.0** | Đạt |
| Answer Relevance (Ragas) | > 0.75 | chưa đo | **0.925** (2026-11-05, cỡ mẫu 8; các lần trong ngày 0.725-1.0) | Đạt |
| Context Relevance (Ragas) | - | chưa đo | **0.625** (2026-11-05; từ 0.275 ban đầu, 0.425 trước khi sửa nội dung embedding, xem T9) | Đạt mốc tự đặt 0.5 |
| Thời gian tới ký tự đầu tiên | < 1.5 s | không có streaming | **1.17-1.87 s** trung vị 30 câu qua 3 lần đo cùng mã (2026-11-05; một lần 3.06 s lúc Gemini quá tải). Phần do hệ thống: truy hồi ~2 ms ở 13/30 câu hỏi theo tên (bỏ embedding), ~0.5 s ở câu còn lại; phần LLM Gemini 0.9-2.8 s mỗi lượt | Đạt khi Gemini bình thường, không ổn định |
| Thời gian hoàn tất | < 8 s | p50 = 9.0 s | **1.4-2.2 s** trung vị 30 câu (2026-11-05) | Đạt |
| Độ chính xác giá / tồn kho | > 85% | chưa đo được | khớp tuyệt đối với DB | Đạt, xem ghi chú |
| Chặn tấn công tiêm lệnh | 100% | chưa có | **11/11**, chặn nhầm 0/10 | Đạt |
| Phát hiện bình luận vi phạm | > 80% | 100% (n = 10) | 100% (4/4) | Đạt, cỡ mẫu độc hại nhỏ |
| Chặn nhầm bình luận sạch | < 5% | chưa đo | **0%** (0/30, `npm run eval:ai`, 2026-11-05) | Đạt |
| API danh sách sản phẩm, 200 người đồng thời | p95 < 500 ms | 594 ms | **424 ms** (0 lỗi; `/products/:id` 191 ms, `/categories` 101 ms; lần đo trước 431 ms) | Đạt |
| Ổn định ở 300 người đồng thời | 0 lỗi, p95 < 500 ms | chưa đo | **0 lỗi / 4500 request**, p95 danh sách 222–289 ms (3 lần, 1 URL), 132 ms (20 URL trộn); trước khi gộp request: 964 ms (2026-11-28) | Đạt |
| Nhận diện đúng khi tìm bằng ảnh | > 70% | chưa đo | **95%** (19/20, `npm run eval:image`, 2026-11-05; ca trượt là Gemini Vision không trả lời, lần trước 20/20) | Đạt |
| nDCG của gợi ý cá nhân hoá | > 0.60 | chưa đo | **0.756-0.828** (13 ca, `npm run eval:reco`, 4 lần seed mới, 2026-12-22; 0.794 nếu đo sau `npm test`). Seed cũ: 0.660-0.675 | Đạt |

**Ghi chú ba con số cần giải thích khi bảo vệ:**

- **Context Relevance 0.275 không phải lỗi.** Chỉ số này của Ragas phạt việc lấy
  về thừa: hệ thống luôn trả 5 ứng viên, trong khi câu hỏi kiểu "Dell XPS 15 giá
  bao nhiêu" chỉ cần 1. Bốn sản phẩm còn lại bị tính là nhiễu. Muốn nâng thì
  giảm `topK` động theo độ chắc chắn của truy hồi, đánh đổi với Recall.
- **Độ chính xác giá / tồn kho.** Không còn là phép đo xác suất nữa: giá và tồn
  kho đưa vào ngữ cảnh đọc trực tiếp từ cùng một truy vấn, và dùng chung hàm
  `calculateProductPrices` với API sản phẩm. Sai số chỉ xảy ra nếu model đọc sai
  con số đã cho, và đó chính là thứ Faithfulness 0.875 đang đo.
- **TTFT đạt mốc 1.5 s: 1.16 s trung vị 30 câu** (2026-11-28, `gemini-3.5-flash-lite`,
  0 lỗi). Cùng ngày `gemini-3.1-flash-lite` hay trả 503 / treo tới 97 s, TTFT 10.5 s.
  Đuôi vẫn phụ thuộc Gemini: `eval:ai` có một câu chat mất 99 s mà không báo lỗi;
  chưa có timeout chờ token đầu. Xem T7.

---

## 3. Khoảng trống kỹ thuật

### Đã đóng (09/09/2026)

| Mã | Vấn đề | Đã xử lý thế nào | Bằng chứng |
|---|---|---|---|
| G1 | Chatbot không có giá / tồn kho thời gian thực | Giá và tồn kho nạp sẵn vào ngữ cảnh từ chính truy vấn truy hồi, cộng ba công cụ `lookup_product`, `check_stock`, `get_shop_policy` cho phần ngữ cảnh không có. Dùng chung `calculateProductPrices` với API sản phẩm | `ai/tools.js`, Faithfulness 0.875 |
| G2 | Hybrid search thô, cộng điểm thủ công | Ba nhánh full-text `ts_rank`, trigram `word_similarity`, vector pgvector; hợp nhất bằng Reciprocal Rank Fusion | `ai/retrieval.js`, `tests/13-retrieval`, Recall@5 100% |
| G3 | Tìm kiếm không chịu lỗi chính tả | Nhánh trigram dùng `word_similarity` thay vì `similarity`. **Ngày 09/09 mới chỉ sửa đường của chatbot**; ô tìm kiếm sản phẩm vẫn kẹt ở `contains` cho tới khi chuyển khả năng tìm kiếm sang `lib/productSearch.js` để cả hai dùng chung | `tests/13`; kiểm tra thực tế: `iphon`, `macbok pro`, `dell xsp 15`, `playstaton` đều ra đúng sản phẩm ở vị trí đầu |
| G4 | Không có phòng thủ tiêm lệnh | Ba lớp: đầu vào, ngữ cảnh (nonce + vô hiệu hoá câu lệnh trong mô tả người bán), đầu ra | `ai/guard.js`, `tests/12-ai-guard` 15/15 |
| G5 | Không có streaming | Endpoint SSE `POST /:chatId/messages/stream`, endpoint cũ giữ làm dự phòng | `controllers/aiAssistant.controller.js` |
| G6 | Khung đánh giá chưa chuẩn hoá | Tập gắn nhãn 30 câu, Recall@5 và MRR đo khách quan, RAG Triad chấm theo phương pháp Ragas | `eval/dataset.json`, `npm run eval:rag` |
| G7 | Thiếu ca biên thanh toán | Hai người mua tranh mặt hàng cuối; IPN phát lại không ghi đè bản ghi thanh toán | `tests/14-concurrency` |

**Một lỗi phát sinh trong lúc làm, đã sửa:** chữ "đ" và "Đ" không tách được bằng
`normalize("NFD")` vì là ký tự có gạch ngang chứ không phải nguyên âm mang dấu,
nên bước lọc `[^a-z0-9]` xoá luôn cả chữ: `"điện thoại"` thành `"ien thoai"`.
Phía Postgres thì `unaccent` ánh xạ đúng thành `"dien thoai"`. Hai bên lệch nhau
nghĩa là token gửi xuống không khớp được với thứ đã lập chỉ mục — mọi câu hỏi
tiếng Việt có chữ "đ" đều bị ảnh hưởng. Gom về `lib/vietnamese.js`, sửa luôn cả
`frontend/src/client/utils/productSlug.ts`.

### Đã đóng (2026-10-27)

| Mã | Vấn đề | Đã xử lý thế nào | Bằng chứng |
|---|---|---|---|
| G8 | Chưa có bộ nhớ đệm, TTFT chưa đạt | Cache thứ hạng RRF (id + điểm, KHÔNG cache giá/tồn kho — luôn đọc lại tươi qua `fetchRowsByIds`); chỉ `bindTools()` khi cần; cổng từ khoá bỏ lượt gọi embedding (~0.5 s) khi full-text + trigram cùng chọn một sản phẩm và tên khớp ≥ 2 token, chiếm ≥ 1/2 token có nghĩa, không phải câu phụ kiện/so sánh. TTFT 4.0 s → 1.17-1.87 s trung vị 30 câu; phần còn lại là độ trễ Gemini | `ai/retrieval.js` (rankCache, `isLexicalDecisive`), `ai/agent.js` (`needsTools`), `tests/16-retrieval-cache.test.mjs`, `npm run eval:rag` |
| G9 | Hai KPI vẫn chưa có phép đo | Tìm ảnh: dùng chính ảnh thứ hai trong thư viện sản phẩm seed (đã có sẵn, nhiều CDN thật) làm ảnh truy vấn, không cần gán nhãn tay — `scripts/evaluate-image-search.js`, **100% (20/20)**. Gợi ý cá nhân hoá: vì seed thật không có tín hiệu đồng mua/hành vi, dựng tập giả lập CÔ LẬP (4 nhóm sản phẩm cùng gu từ 20 sản phẩm seed thật, xoay vòng giấu 1 sản phẩm làm ground-truth), chạy qua đúng thuật toán CF thật rồi dọn sạch + tính lại `product_similarity` từ dữ liệu thật sau khi đo — `scripts/evaluate-recommendations.js`, **nDCG@5 = 0.610** (13 ca, sát ngưỡng) | `npm run eval:image`, `npm run eval:reco` |
| — (một phần của T9/G2) | Context Relevance thấp (0.275) | Chỉ giữ 1-2 ứng viên trong ngữ cảnh LLM khi cả 3 nhánh tìm kiếm cùng đồng ý hạng 1 (tín hiệu "hỏi đích danh sản phẩm"); **không** đụng vào `retrieveHybrid` vì Recall@5 đo trực tiếp trên hàm đó. Context Relevance tăng 0.275 → 0.425, Recall@5 không đổi (100%) | `ai/retrieval.js` (`pickConfidentSubset`), `npm run eval:rag` |

### Còn lại

**Voucher: dùng mã của sàn và mã của shop trong cùng một lần đặt — chờ quyết định.** Đề cương hứa
"áp dụng đồng thời", còn code và schema chỉ nhận một mã (`coupon_code`, `order_groups.coupon_id`).
Hoặc làm thêm (migration, checkout, test tách tiền), hoặc sửa câu này trong đề cương.

**Đo lại các số AI trên bộ dữ liệu 304 sản phẩm.** Số ở mục 2 đo trên bộ cũ, ít sản phẩm hơn. 14/30 câu
trong `backend/eval/dataset.json` nay có thêm sản phẩm cũng là đáp án đúng: gán nhãn lại trước, rồi
chạy `eval:rag`, `eval:image`, `eval:reco`, `eval:ai`.

**T7 — phần hệ thống đã gần sàn, phần còn lại thuộc Gemini.** Đo tách
(2026-11-05): full-text + trigram ~2 ms, gọi embedding ~0.5 s, LLM tới token
đầu 0.9-2.8 s tuỳ tải phía Google. Tắt "thinking" (`thinkingLevel: LOW`,
`thinkingBudget: 0`, có từ `@langchain/google-genai` 2.x) không nhanh hơn trên
`gemini-3.1-flash-lite`. Cổng từ khoá bỏ embedding ở 13/30 câu. Muốn chắc
dưới 1.5 s thì phải đổi model/nhà cung cấp hoặc đặt máy gần region của API.

**nDCG 0.756-0.828 trên DB vừa seed, nhưng nhạy với dữ liệu đơn hàng.** Cao hơn lần đo tháng 11
(0.660-0.675) là nhờ đơn mẫu mua kèm có quy luật (điện thoại đi với tai nghe, sạc...) thay vì ghép ngẫu
nhiên; thuật toán tính độ tương đồng không đổi, đừng trình bày đây là cải tiến thuật toán. Nếu
thay đổi thuật toán CF (`jobs/computeUserRecommendations.js`,
`jobs/computeProductSimilarity.js`) thì chạy lại `npm run eval:reco` để biết
có tụt dưới ngưỡng hay không.

---

## 4. Backlog theo thứ tự ưu tiên

### Đã xong 09/09/2026

| Mã | Việc | Nghiệm thu |
|---|---|---|
| T1 | Function calling: bot tự truy vấn giá và tồn kho | Trả lời khớp tuyệt đối với DB; công cụ chỉ đọc gian hàng đang hoạt động |
| T2 | Hybrid search chuẩn hoá + chịu lỗi chính tả | Recall@5 = 100% trên tập 30 câu, vượt mốc 75% |
| T3 | Streaming câu trả lời (SSE) | Endpoint stream phát `token` / `replace` / `done` kèm số đo TTFT |
| T4 | Chống prompt injection hai chiều | 11 câu tấn công chặn 100%, 10 câu mua hàng bình thường không bị chặn nhầm |
| T5 | Khung đánh giá theo RAG Triad | `npm run eval:rag` xuất Recall@5, MRR, Faithfulness, Answer Relevance, Context Relevance |
| T6 | Ca biên nghiệp vụ thanh toán | `tests/14-concurrency` xanh; test IPN phát lại được kiểm chứng là **đỏ khi gỡ guard** |

### Đã làm 2026-10-27 (một phần)

#### T7. Hạ thời gian tới ký tự đầu tiên xuống dưới 1.5 s — đạt khi Gemini bình thường

- **Đã làm**: (1) chỉ bind tool khi ngữ cảnh rỗng hoặc câu hỏi chạm màu/ship
  (`needsTools` trong `ai/agent.js`); (2) cache thứ hạng RRF theo câu hỏi đã
  chuẩn hoá, KHÔNG cache giá/tồn kho (`ai/retrieval.js`, `fetchRowsByIds`
  trong `lib/productSearch.js` đọc lại tươi mỗi lần).
- **Việc 3 (2026-11-05)**: tắt chế độ suy nghĩ — đã đo, không nhanh hơn trên
  `gemini-3.1-flash-lite`, không áp dụng. (4) Cổng từ khoá bỏ embedding ở câu
  hỏi theo tên (`isLexicalDecisive`).
- **Kết quả đo**: TTFT 4.0s → ~2.5-3.6s. Faithfulness không tụt (lên 1.0).
  **Chưa đạt 1.5s** — xem phân tích ở mục 3.
- **Nghiệm thu gốc**: TTFT trung vị dưới 1.5s trên tập 30 câu — `eval:rag` nay đo
  đủ 30 câu; đạt 1.17 s ở lần Gemini bình thường, 1.59-1.87 s ở các lần khác.

#### T8. Đo hai KPI còn thiếu — xong

- `scripts/evaluate-image-search.js` (`npm run eval:image`): dùng ảnh thứ hai
  trong thư viện mỗi sản phẩm seed làm ảnh truy vấn. **100% (20/20)**.
- `scripts/evaluate-recommendations.js` (`npm run eval:reco`): tập giả lập cô
  lập, dọn sạch sau khi đo. **nDCG@5 = 0.610**.
- **Nghiệm thu**: bảng ở mục 2 không còn ô "chưa đo". Đạt.

#### T9. Nâng Context Relevance — xong (2026-11-05)

- `pickConfidentSubset` trong `ai/retrieval.js`, áp dụng sau `retrieveHybrid`
  (không đụng chính hàm đó, vì Recall@5 đo trực tiếp trên nó). 0.275 → 0.425.
- **Lỗi gốc tìm thấy 2026-11-05**: `scripts/embed-products.js` đọc `specs_detail`
  (dạng nhóm `[{category, items}]`) như mảng phẳng, nên nội dung embedding của MỌI
  sản phẩm là `Specs: : "" | : ""`. Vector không biết thông số, và chatbot
  không thấy thông số trong ngữ cảnh (câu "laptop có card RTX 4060" bị chấm CR 0).
  Đã sửa + test; DB cũ cần `npm run embed:products:force`.
- Câu qua cổng từ khoá (tên đã khớp) chỉ đưa 1 ứng viên vào ngữ cảnh thay vì 2.
- **Kết quả đo**: Context Relevance **0.625**, Recall@5 100%, AR 0.925, F 1.0.
  `eval:rag` nay in điểm từng câu (mục 4 của `docs/rag-evaluation.md`).

### P2 — nếu còn thời gian

- **Xong (2026-11-05)** — Giữ chân + phễu chuyển đổi: `GET /api/dashboard/behavior?days=30` (admin), khối "Retention & phễu chuyển đổi" ở `/admin`. Test: `tests/17-behavior-analytics`.
- **Xong (2026-11-05)** — Tỉ lệ phản hồi tích cực so với mốc 80%: trang `/admin/ai-feedback`, hiện "Chưa đủ mẫu" khi n < 20 thay vì một tỉ lệ vô nghĩa.
- **Xong (2026-11-05)** — Nhật ký lượt bị chặn do nghi tiêm lệnh: lọc `AI_GUARD_BLOCK` ở `/admin/audit`.
- **Xong (2026-11-05)** — Giám sát: `middleware/metrics.middleware.js` đo p50/p95/5xx theo mẫu route (không đọc body/query/header), cảnh báo `console.error` có throttle 60s khi p95 > 500 ms hoặc ≥ 5 lỗi 5xx; `GET /api/health` (admin) trả số đo + số lượt gọi Gemini trong ngày. Test: `tests/18-metrics`. Màn hình `/admin/health` (menu System Health) hiện uptime, tổng 5xx, số route p95 > 500 ms, lượt gọi Gemini trong ngày và bảng route xếp theo p95, tự làm mới 15 s. Kênh thứ hai: thông báo in-app cho từng admin (`notifyAdmins`, không broadcast) khi một route vừa vượt ngưỡng, throttle chung 10 phút.

---


## 5. Bản đồ đề cương → thư mục code

| Mục đề cương | Nơi hiện thực |
|---|---|
| Tách đơn, voucher hai cấp, bất biến dòng tiền | `backend/controllers/order.controller.js` và `docs/architecture.md` mục 2 |
| Chatbot RAG trên cơ sở dữ liệu vector | `backend/ai/agent.js`, bảng `product_embeddings` |
| Quy tắc tính tiền, phân bổ, bất biến dòng tiền | `backend/services/pricing.service.js` |
| Tích điểm, hạng thành viên, voucher thăng hạng | `backend/services/loyalty.service.js` |
| Ghi nhật ký thao tác | `backend/services/audit.service.js` |
| Phân trang và chặn trên `limit` | `backend/lib/pagination.js` |
| Tìm kiếm sản phẩm (full-text, trigram, RRF) | `backend/lib/productSearch.js` |
| Đồng bộ bộ lọc từ thông số sản phẩm | `backend/services/filterSync.service.js` |
| Giải bộ lọc động ra danh sách sản phẩm | `backend/services/productFilter.service.js` |
| Xử lý lỗi tập trung, ánh xạ mã lỗi Prisma | `backend/middleware/error.middleware.js` |
| Truy hồi lai và hợp nhất RRF | `backend/ai/retrieval.js` |
| Function calling cho giá và tồn kho | `backend/ai/tools.js` |
| Phòng thủ tiêm lệnh ba lớp | `backend/ai/guard.js` |
| Chuẩn hoá tiếng Việt dùng chung | `backend/lib/vietnamese.js` |
| Khung đánh giá RAG Triad | `backend/scripts/evaluate-rag.js`, `backend/eval/dataset.json` |
| Tìm kiếm bằng hình ảnh | `backend/ai/imageSearch.js` |
| So sánh thông số có cấu trúc | `backend/ai/productComparison.js` |
| Lọc cộng tác gợi ý | `backend/jobs/compute*.js` |
| Kiểm duyệt đánh giá | `backend/ai/reviewModeration.js` |
| Phân quyền ba lớp | `backend/middleware/auth.middleware.js` |
| Bộ kiểm thử tự động | `backend/tests/*.test.mjs` |
| Số đo KPI | `backend/scripts/evaluate-ai.js` → `docs/ai-evaluation.md`, `evaluate-rag.js` → `docs/rag-evaluation.md` |

---

## 6. Nhật ký

| Ngày | Việc | Người / công cụ |
|---|---|---|
| 2026-09-08 | Lập file theo dõi tiến độ, rà soát hiện trạng so với đề cương, chốt backlog T1 - T7 | Claude Code |
| 2026-09-08 | Viết lại toàn văn đề cương theo góp ý của CBHD, xem `docs/de-cuong-chi-tiet-v2.md`. Kế hoạch mới rút giai đoạn cài đặt còn 2 tuần, dồn 13/11 - 27/11 cho T4 chống tiêm lệnh, T3 streaming và phần kiểm thử biên của T6 | Claude Code |
| 2026-09-09 | Hiện thực T1 - T6 theo góp ý của CBHD. Recall@5 đi từ 62.5% lên 100%, thời gian hoàn tất từ 9.0s xuống 4.5s. Thêm `ai/retrieval.js`, `ai/tools.js`, `ai/guard.js`, `lib/vietnamese.js`, `eval/dataset.json`, `scripts/evaluate-rag.js`, ba bộ test 12-14, migration `20260909_product_search_vector` | Claude Code |
| 2026-09-09 | Sửa lỗi chuẩn hoá chữ "đ" làm lệch token giữa JS và Postgres, ảnh hưởng mọi câu hỏi tiếng Việt có chữ này. Sửa cả backend lẫn `frontend/src/client/utils/productSlug.ts` | Claude Code |
| 2026-09-09 | Thêm guard chống ghi đè khi IPN bị phát lại. Test được kiểm chứng là đỏ khi gỡ guard, xanh khi có guard | Claude Code |
| 2026-09-09 | Dọn kiến trúc: lập tầng `services/`, gỡ 8 chỗ controller import controller. Tách quy tắc tính tiền khỏi `createOrder` thành `pricing.service.js`, nhờ đó bất biến dòng tiền kiểm thử được bằng 1100 giỏ hàng ngẫu nhiên trong 5ms thay vì phải đặt đơn thật qua HTTP | Claude Code |
| 2026-09-09 | 12/14 endpoint danh sách vốn bỏ qua `lib/pagination.js` và tự tính phân trang, nên `?limit=999999` kéo được cả bảng. Bổ sung `take` và `clampLimit` vào helper rồi đưa toàn bộ về dùng chung | Claude Code |
| 2026-09-09 | Bọc 129 handler bằng `asyncHandler`, gỡ 129 khối `try/catch` chỉ để log rồi trả 500. Hạ tầng xử lý lỗi đã viết sẵn từ trước nhưng chưa nơi nào dùng. Lỗi Prisma giờ được ánh xạ sang status có nghĩa thay vì 500 cho tất cả | Claude Code |
| 2026-09-09 | Chuyển khả năng tìm kiếm từ `ai/retrieval.js` sang `lib/productSearch.js`. Nhờ đó ô tìm kiếm sản phẩm dùng chung full-text + trigram với chatbot, đóng nốt phần còn lại của G3. Thêm `fetchRankedProducts` vì `where id in [...]` làm mất thứ hạng RRF | Claude Code |
| 2026-09-09 | Tách `syncFilterOptionsFromProducts` (179 dòng) và bộ giải bộ lọc động (186 dòng) ra khỏi controller thành `services/filterSync.service.js` và `services/productFilter.service.js` | Claude Code |
| 2026-10-27 | T7 (một phần): cache thứ hạng RRF (không cache giá/tồn kho) + chỉ bind tool khi cần. TTFT 4.0s → ~2.5-3.6s, chưa đạt 1.5s. `ai/retrieval.js`, `ai/agent.js`, `lib/productSearch.js` (`fetchRowsByIds`), `tests/16-retrieval-cache.test.mjs` | Claude Code |
| 2026-10-27 | T9: `pickConfidentSubset` giảm ngữ cảnh LLM còn 1-2 ứng viên khi cả 3 nhánh tìm kiếm đồng ý hạng 1 (tách khỏi `retrieveHybrid` để không ảnh hưởng Recall@5). Context Relevance 0.275 → 0.425, Recall@5 không đổi | Claude Code |
| 2026-10-27 | T8: đo xong 2 KPI còn thiếu. Tìm ảnh dùng ảnh thứ hai có sẵn của từng sản phẩm seed, không cần gán nhãn tay — 100% (20/20). nDCG@5 dùng tập giả lập cô lập, dọn sạch sau khi đo — 0.610. `scripts/evaluate-image-search.js`, `scripts/evaluate-recommendations.js`, export + guard `main()` trong `jobs/computeUserRecommendations.js` để eval import được mà không chạy nhầm job thật | Claude Code |
| 2026-11-05 | Đo tải 200 người đồng thời: danh sách sản phẩm p95 594 ms, vượt mốc 500 ms. CPU profile cho thấy nút cổ chai là parse kết quả Prisma + `JSON.stringify` trên một thread, không phải DB (nâng pool lên 60 còn tệ hơn). Bỏ `specs_detail` khỏi các endpoint danh sách (`lib/productQuery.js`, chỉ trang chi tiết đọc cột này qua `/products/:id`): payload 62 KB → 52 KB, p95 594 → 431 ms. Ở 300 người: 0 lỗi, p95 650 ms | Claude Code |
| 2026-11-05 | Review code + bảo mật diff chưa commit. Sửa trong `ai/retrieval.js`: cache thứ hạng có trần 1000 khoá (trước đó tăng vô hạn theo câu hỏi người dùng), khoá cache tách có/không nhánh vector, không cache khi một nhánh lỗi, cache hit bỏ sản phẩm đã xoá thay vì trả mục rỗng (từng sinh `product_id: NaN` trong công cụ). Sửa `getBehaviorAnalytics`: tử số giỏ hàng → đơn chỉ đếm người mua nằm trong tập đã thêm giỏ (trước đó có thể > 100%), bỏ khoá `sess:unknown` gộp mọi khách vô danh thành một | Claude Code |
| 2026-11-05 | `eval:rag` từng đo TTFT khi cache thứ hạng đã nóng từ phần A của chính script, nên con số ~2.5-3.6 s có thể thấp hơn thực tế. Thêm `scripts/_disable-rank-cache.js` (import đầu tiên), `AI_RETRIEVAL_CACHE_TTL_MS<=0` tắt hẳn cache. `eval:ai` và `eval:rag` chưa chạy lại được vì Gemini trả `503 Service Unavailable` (high demand) | Claude Code |
| 2026-11-05 | Đo lại sau khi Gemini hết 503. `eval:ai`: kiểm duyệt 34 mẫu (30 sạch, 4 độc hại), chặn nhầm 0/30, recall 4/4; mẫu lỗi gọi model được gọi lại tối đa 2 lần, cùng mẫu cùng nhãn. `eval:rag` (đã tắt cache): Recall@5 100%, MRR 0.919, F 1.0, AR 0.85, CR 0.363, TTFT 1.61 s, tổng 1.88 s. TTFT vẫn trên mốc 1.5 s; độ trễ phụ thuộc mạnh vào tải phía Gemini (cùng ngày có lúc một lượt kiểm duyệt mất 21 s) | Claude Code |
| 2026-11-05 | Dọn nợ: (1) màn hình `/admin/health`. (2) `tsc -b` frontend từ 27 lỗi về 0; xoá `PriceRangeFilter`/`ToggleFilter` không ai dùng; hook `useAdminFilterOption` trước trả `AxiosResponse` nên form sửa filter đọc nhầm lớp và để trống, nay unwrap `.data` trong hook. (3) `npm audit`: frontend 0 lỗ hổng (`audit fix` + `overrides` ép `minimatch ^11.0.4` cho `typescript-estree`/`glob`); backend nâng `@langchain/core` 1.3, `@langchain/google-genai` 2.3, `nodemailer` 10, còn 3 lỗ hổng high trong chuỗi CLI `prisma` 6 (`@prisma/config`, `effect`, `deepmerge-ts`), chỉ hết khi lên Prisma 7 (driver adapter + `prisma.config.ts`), để quyết riêng. Test 139/140 (ca đỏ vẫn là MoMo sandbox). `eval:rag` sau nâng cấp: Recall@5 100%, MRR 0.919, F 1, AR 0.875, CR 0.425, TTFT 1.42 s, tổng 1.81 s | Claude Code |
| 2026-11-05 | T7: đo tách TTFT (truy hồi từ khoá ~2 ms, embedding ~0.5 s, LLM 0.9-2.8 s). Tắt thinking không giúp. Thêm cổng từ khoá trong `retrieveHybrid`: bỏ embedding khi full-text + trigram cùng chọn hạng 1 và tên khớp đủ token (13/30 câu, Recall@5 vẫn 100%, MRR 0.919). Bản đầu chỉ xét đồng thuận đã mở nhầm cho "sạc nhanh cho iPhone" và làm AR tụt 0.725; siết thêm điều kiện tên + chặn câu phụ kiện/so sánh. `eval:rag` đo TTFT trên đủ 30 câu. Cảnh báo hiệu năng gửi in-app cho admin, chỉ khi route vừa vượt ngưỡng (c5xx là bộ đếm trọn đời, báo theo trạng thái sẽ lặp mãi). Test 144/145 | Claude Code |
| 2026-11-05 | T9: bảng điểm theo câu cho thấy câu hỏi theo thông số có CR 0. Nguyên nhân: nội dung embedding bỏ trống toàn bộ thông số (`buildContent` đọc sai dạng nhóm của `specs_detail`). Sửa + test + embed lại. Câu đã qua cổng tên chỉ giữ 1 ứng viên. CR 0.425 → 0.625, AR 0.925, TTFT 1.43 s trung vị 30 câu. Test 145/146 + 1 bỏ qua có chủ đích (bảng embedding rỗng ngay sau reseed) | Claude Code |
| 2026-11-05 | Đo lại sau khi sửa embedding: tìm bằng ảnh 19/20 (ca trượt do Gemini Vision lỗi). nDCG ra 0.568 < 0.60; thuật toán không đổi, nguyên nhân là 20 đơn ngẫu nhiên do `npm test` để lại làm nhiễu `product_similarity`. Sau `seed:full`: 0.660 và 0.675. `eval:reco` nay cảnh báo khi có đơn ngoài seed | Claude Code |
| 2026-11-28 | p95 danh sách ở 300 người: đo lại được 964 ms. `GET /products` gộp request giống hệt đang chạy (`lib/singleFlight.js`, khoá = vai trò + URL, không cache nên giá/tồn kho vẫn mới): p95 222–289 ms (1 URL), 132 ms (20 URL trộn), 0 lỗi. Test `57-single-flight`. Đo cần `RATE_LIMIT_ENABLED=0`; burst 300 kết nối mới đôi khi bị `ECONNREFUSED` trên Windows, `eval:load` nay in mã lỗi gốc | Claude Code |
| 2026-11-28 | TTFT: `eval:rag` với `gemini-3.1-flash-lite` ra 10.5 s (Gemini 503/treo). Đổi model chat mặc định sang `gemini-3.5-flash-lite` (`ai/geminiConfig.js`, `.env.example`, `docker-compose.yml`): TTFT 1.16 s, tổng 1.28 s, Recall@5 100%, MRR 0.936, F 1, AR 0.938, CR 0.6. `eval:ai`: kiểm duyệt 100% / FP 0%, trích dẫn 7/8. Tìm bằng ảnh giữ 3.1 vì chưa đo lại. `backend/.env` máy dev vẫn ghi đè 3.1, phải sửa tay | Claude Code |
| 2026-11-28 | Quên mật khẩu: UI modal đã có từ trước, backend có 3 lỗ hổng (404 lộ email đã đăng ký, mã 6 số không giới hạn lần sai, mã lưu plaintext trong `users`). Chuyển sang `services/passwordReset.service.js` dùng `otp_codes` (băm, cooldown 60 s, 5 mã/giờ, 5 lần sai, dùng một lần, audit). OTP số điện thoại lọc theo `purpose`. Test `58-password-reset` (7 ca), e2e `27-forgot-password`, sửa e2e `16` tìm ô đăng nhập theo nhãn | Claude Code |
| 2026-11-28 | Dọn việc còn lại: (1) đổi/reset mật khẩu thu hồi JWT cũ (cột `users.password_changed_at`, migration `20261128100000`, `isTokenRevoked` ở `protectRoute`/`optionalAuth`/Socket.IO, đổi mật khẩu trả token mới); (2) chatbot hết giờ chờ chunk đầu 8 s thì gọi lại một lần (`tests/59`); (3) tìm bằng ảnh chuyển `gemini-3.5-flash-lite`: `eval:image` 20/20; (4) giỏ hàng có voucher shop (Collect); (5) trang chủ không lặp sản phẩm giữa Recommended / New / Best; (6) checkout ghi "District (optional)" như sổ địa chỉ. Backend 349 test 0 fail, e2e 56/56. Còn chờ chủ dự án: D1–D4 (`.omc/autopilot/decisions-pending.md`), hiển thị giá VND | Claude Code |
| 2026-11-28 | Hiển thị giá VND: DB, checkout, voucher, loyalty vẫn lưu USD; chỉ đổi lúc hiển thị theo `USD_TO_VND_RATE`. Frontend `formatPrice` (`client/utils/formatMoney.ts`, thay `formatUsd` và mọi chỗ `$` viết tay ở client/seller/admin); backend `formatVnd`/`toDisplayVnd` (`lib/gatewayAmount.js`) cho dashboard, thông báo giảm giá, loyalty, và giá trợ lý AI (`ai/agent.js`, `ai/tools.js` trả VND, prompt yêu cầu nói giá bằng VND). Seed: nhãn bộ lọc giá và mô tả voucher ghi VND. Ô nhập giá/voucher của seller và admin vẫn nhập USD | Claude Code |
| 2026-11-28 | Seller/admin nhập tiền bằng VND: form sản phẩm (giá, giảm giá, flash, `price_delta` biến thể), voucher seller và admin (giá trị cố định, đơn tối thiểu, trần giảm), phí ship và ngưỡng free ship của shop. Form đổi USD→VND khi tải và VND→USD khi lưu (`usdToVnd`/`vndToUsd` trong `client/utils/formatMoney.ts`); API và DB không đổi. Cột `Decimal(10,2)` USD nên giá làm tròn tới bội số 250₫ (giá chẵn nghìn giữ nguyên). E2e `28-seller-vnd-input` | Claude Code |
| 2026-11-28 | (1) `authLimiter` chỉ đếm request ghi: trước đây đếm cả `GET /auth/me` (mỗi lần tải trang), nên người dùng chung IP (NAT, CGNAT di động) hết 300 lượt/15 phút và bị coi như đăng xuất; cũng là lý do e2e/test chạy lại trong 15 phút đỏ hàng loạt. Test `60-auth-limiter-scope` (đỏ trước khi sửa: 3 lần GET bị tính). (2) Hoá đơn HTML ghi VND ("Don vi tien te: VND"), CSV xuất đơn cột `shipping_fee_vnd`/`total_vnd`; thông báo MoMo bỏ "khoảng $X USD". (3) `architecture.md` mục "Tien te" | Claude Code |
| 2026-11-27 | Triển khai: ảnh Docker production, probe readiness/liveness cho Kubernetes, endpoint Prometheus `/metrics`; pipeline DevSecOps quét rồi ký đúng ảnh đã quét (cosign). Hạ tầng cluster ở repo `ngx-platform` | nguyencongduc |
| 2026-11-29 – 12-03 | CI: SLSA provenance, Dependabot, ghim image công cụ theo digest, lint + `tsc` frontend trong CI, DAST OWASP ZAP baseline trên ảnh prod (chặn khi có cảnh báo High), chỉ ký ảnh khi DAST xanh, OpenSSF Scorecard. DB: `immutable_unaccent` ghi rõ schema để backup `pg_dump` khôi phục được; index trigram mô tả tạo bằng migration thay vì lúc khởi động. Xong hiển thị VND ở voucher admin, loyalty, lỗi MoMo | nguyencongduc |
| 2026-12-03 | Giao diện: design system chung cho storefront + tách route (code splitting); chatbot dùng SSE ở UI, khách vãng lai xem thử, chuyển giữa nhiều cuộc chat; thanh freeship theo shop, thanh giỏ hàng mobile, wishlist trên thẻ sản phẩm; sửa lỗi audit giao diện. Sau đó PR #12 (modal đăng nhập có animation), #13 (Shop all không nhảy khi lọc) đã merge; PR #14 (trang chi tiết sản phẩm) còn conflict 3 file với `main` | nguyencongduc |
| 2026-12-17 | Địa chỉ 2 cấp có mã + GHN v3 (branch `feat/ghn-shipping`): danh mục 34 tỉnh / 3321 phường sau sáp nhập (`data/vn-admin-units.json`, `services/location.service.js`, `GET /api/locations/...`); cột `province_code`/`ward_code` ở `user_addresses` và `pickup_*_code` ở `shops`, mã sai → 400; báo phí/đặt hàng chuẩn hoá `shipping_address` theo mã (địa chỉ cũ chỉ có tên vẫn chạy như trước). Adapter GHN dùng danh mục phường v3, báo phí gửi cả điểm lấy hàng của shop. Frontend `AdminUnitPicker` thay `input + datalist` ở sổ địa chỉ, checkout, wizard shop, Shop Profile. Test `61`–`64`, e2e `14-address-book`, `29-shop-profile-pickup`. Chưa chạy GHN thật (chờ token sandbox, `npm run ghn:smoke`); GHTK có thể rơi về phí cố định với địa chỉ không còn quận/huyện | Claude Code |
| 2026-12-26 | GHN works with the real sandbox. The adapter was written without a token and guessed the v3 master data wrong (`ProvinceName`/`WardCode`/`DistrictID` instead of `_id`/`name`/`extension_names`), so every new address failed. It now sends `ward_id_v2` with `is_new_*_address`. Checked on the sandbox: quote, create, status, label, cancel; 3315 of 3321 wards are found. Tests: `64-ghn-adapter` with the real data shape (7 red on the old code) | Claude Code |
| 2026-12-17 | Checkout: xoá hết tên / SĐT / Street address người nhận thì bị tự điền lại từ hồ sơ (lỗi có sẵn trên `main`, mọi trình duyệt). Effect tự điền trong `Checkout.tsx` chỉ chạy một lần. E2e `08-partial-checkout` thêm ca "clearing receiver fields keeps them empty" (đỏ trước khi sửa). Còn mở: loyalty redeem kiểm số dư rồi mới trừ (`loyalty.controller.js`, chưa dùng cập nhật có điều kiện), VNPay chưa có IPN/return, test đỏ có sẵn `42-notifications` và e2e `10-buyer-orders`, GHN chưa chạy thật | Claude Code |
| 2026-12-20 | Loyalty: 5 lần đổi điểm cùng lúc với 100 điểm ra nhiều voucher và điểm âm (kiểm số dư ngoài giao dịch rồi mới trừ). Đổi điểm trừ bằng cập nhật có điều kiện trước khi tạo voucher, mã voucher thêm hậu tố ngẫu nhiên (trước đó trùng mili giây nhận 409). Cùng lỗi "đọc rồi ghi đè" ở thu hồi điểm khi huỷ/trả hàng (2 lần thu hồi song song mất một lần trừ; huỷ cùng đơn 2 lần trừ 2 lần), cộng điểm, admin sửa điểm/hạng: khoá dòng user bằng `FOR NO KEY UPDATE` (`lockUserPoints`). `FOR UPDATE` làm checkout và huỷ đơn cùng người xếp hàng tới quá 5s, test 53 đỏ. Test `65-loyalty-race` (4 ca, đỏ trên code cũ) | Claude Code |
| 2026-12-21 | Đo lại `eval:ai` 2 lần (8 câu RAG): p50 1.47 s / 1.72 s, p95 2.16 s / 2.55 s (lần đo 28/11 ra p95 99 s do một câu gặp Gemini 503/treo, trước khi đổi sang `gemini-3.5-flash-lite`). Trích dẫn 7/8 và 8/8, đúng nhóm hàng 7/8 cả hai lần (câu tai nghe chống ồn trích sai nhóm). Báo cáo `docs/ai-evaluation.md` ghi rõ: 8 câu thì p95 là câu chậm nhất, độ trễ là tới khi có cả câu trả lời; TTFT xem `rag-evaluation.md` | Claude Code |
| 2026-12-21 | Lọc khoảng giá và sắp xếp theo giá dùng giá người mua thấy (`final_price`, tính giảm giá thường và flash sale đang chạy) thay vì cột `price` gốc: sản phẩm flash sale trước đây nằm sai chỗ khi sắp xếp và bị loại khỏi khoảng giá. Cả 5 danh sách (`/products`, tìm kiếm, danh mục, trang shop, trang seller) đi qua `fetchProductListPage` (`lib/productQuery.js`). Test `67-flash-price-sort` (5 ca, đỏ trên code cũ); test 04 sửa kiểm `final_price` | Claude Code |
| 2026-12-21 | Xác minh danh tính người bán (KYC) để tự duyệt shop (branch `feat/shufti-kyc`, spec `docs/superpowers/specs/2026-12-21-shufti-kyc-design.md`): shop pending bấm Verify identity → Đạt thì shop tự active, Không đạt thì rejected kèm lý do, Nghi ngờ/lỗi giữ cho admin (lọc "Needs review", cột Identity). Hai chế độ `KYC_PROVIDER=mock` (trang giả lập tự chọn kết quả, mặc định) và `shufti` (Shufti Pro, kiểm chữ ký callback, hỏi `/status` khi mất callback). Admin vẫn duyệt tay; Shufti sập → 503, không trừ lượt, không tự lùi về giả lập. Bảng `shop_verifications`, `services/shopLifecycle.service.js` + `services/kyc/`. Test `68-shop-kyc` (12 ca), e2e `30-seller-kyc`. Đã chạy Shufti sandbox thật (tài khoản trial, `SHUFTI_SANDBOX=1`): Shufti trả `verification.accepted`, shop tự active, chủ shop thành seller, audit `SHOP_AUTO_APPROVE`. Shufti không nhận `localhost` làm redirect nên trang Shufti mở tab mới, tab sàn tự hỏi `/status`. Tài khoản trial: 50 lượt, hết hạn khoảng 05/01/2027 (trước buổi demo 06/01) → hôm demo có thể phải về `KYC_PROVIDER=mock` | Claude Code |
| 2026-12-21 | VNPay xác nhận thanh toán (branch `feat/vnpay-ipn`): tạo link lưu Payment (`txn_ref`, `amount_vnd`, migration `payment_gateway_ref`); `GET /payments/vnpay-ipn` (RspCode 97/01/04/02/00) và `GET /payments/vnpay-return` kiểm chữ ký HMAC-SHA512, đối chiếu tiền VND, ghi một lần; checkout có lựa chọn VNPay, trang kết quả hỏi server thay vì tin URL, "Pay now" tạo lại link VNPay, job hết hạn huỷ cả đơn VNPay. Ghi kết quả cổng gom vào `settleGatewayPayment`. Sửa kèm lỗi MoMo IPN so tiền VND với USD (`amount`), mọi IPN thật bị "Amount mismatch"; test 14/20/24 gửi VND như MoMo thật. Sandbox VNPay hiện trả mã 72 (không nhận mã merchant trong `.env`) cả khi đổi secret: cần đăng ký lại tài khoản sandbox | Claude Code |
| 2026-12-21 | Seed mới: 11 shop (thêm seller4–11), ~300 sản phẩm thật từ catalog công khai CellphoneS (`seed/data/catalog.json`, sinh bằng `scripts/build-seed-catalog.mjs`, ảnh hotlink CDN, 1.491/1.492 link kiểm tra OK), đủ thông số, màu, biến thể dung lượng, 2–5 đánh giá, voucher riêng mỗi shop, mỗi shop có đơn để demo. Catalog lớn làm lộ 2 lỗi tìm kiếm: `tokenize` bỏ số đơn ("Series 9"), trigram xếp theo max nên tên đúng bị LIMIT cắt — sửa + test `69-search-model-number`. Thêm dòng "Loại sản phẩm" tiếng Việt cho hàng catalog. `embed-products` giãn nhịp + thử lại khi Gemini trả vector rỗng. **Chưa đo lại** `eval:rag` / `eval:image` / `eval:reco` trên catalog mới: bộ 30 câu RAG chỉ gán nhãn 20 sản phẩm cũ (đo nhanh truy hồi khi chưa đủ embedding ra 21/30, phần lớn câu trượt vẫn trả sản phẩm hợp lý nhưng không có trong đáp án) | Claude Code |
| 2026-12-22 | Soát video demo và tài liệu, sửa các lỗi thấy được trên video. **AI:** so sánh sản phẩm nhận thẳng chữ người bán nhập, một câu giấu trong mô tả làm bảng so sánh ghi "các máy khác bị thu hồi" → thêm lớp gỡ câu lệnh + nonce như chatbot; `gemini-3.5-flash-lite` có lúc trả lời thành nhiều phần làm so sánh báo 502 và kiểm duyệt ẩn nhầm đánh giá sạch → `contentToText` dùng chung, so sánh bật chế độ JSON; nhận xét tìm bằng ảnh không cắt giữa từ (`tests/70-compare-ai-guard`, `71-ai-data-format`). **Gemini quá tải:** luồng trả lời bị đứt giữa chừng làm **sập cả backend** (lỗi không ai bắt trong thư viện Google) → bắt sẵn ở `createGeminiChatModel`; chatbot, so sánh, tìm bằng ảnh, kiểm duyệt tự chuyển sang `GEMINI_FALLBACK_MODEL` khi model chính treo hoặc lỗi (chatbot và so sánh: model dự phòng cũng hỏng thì quay lại model chính lần nữa); nhúng câu hỏi quá 3 giây thì trả lời bằng tìm từ khoá (trước đây Google treo là câu hỏi chờ hơn 2 phút); `npm run ai:check` cho biết model nào đang khoẻ (`tests/59-first-chunk-timeout`). So sánh AI trước đây nhận giá gốc USD, giờ nhận giá sau giảm bằng VND. **Giao diện:** tin của người bán hiện như tin của chính người mua trong khung chat (e2e `30-shop-chat`); điểm trên thanh điều hướng không đổi sau khi đổi điểm; khoản cộng điểm ADJUST hiện dấu trừ; hoá đơn ở trang đơn của seller ghi USD; nút Remove voucher tràn khung; ô tìm kiếm nháy "No matches" khi đang gõ; bảng so sánh ghi "Discount 458.4%" (số tiền USD gắn nhầm dấu %, e2e `31-compare-discount`); số "0" thừa trong danh sách chat của người bán; trang kết quả thanh toán thiếu dòng phí ship nên cộng không ra số đã trả (e2e `08-partial-checkout`); hạng thành viên lúc "Bronze" lúc "BRONZE"; ô giá biến thể cắt mất số; thẻ sản phẩm trong khung chat AI hiện "₫0 · 0.0 sao" khi sản phẩm đã gỡ hoặc shop bị đình chỉ → "No longer available", và không còn nháy link dở "http://" lúc chữ đang chạy (e2e `32-ai-chat-cards`); ô sản phẩm rộng 250 px mà tải ảnh cao 960 px nên trang chủ phải tải 13 MB ảnh, mạng yếu chờ hơn 10 giây → xin CDN bản cao 358 px, còn 1,7 MB (e2e `33-card-images`). **Đo thời gian tải trang** (đề cương hứa < 3 giây, trước giờ chưa đo): `npm run eval:page-load` → `docs/page-load.md`, 8 trang đều đạt, chậm nhất 0,68 giây ở mạng nội bộ và 2,57 giây ở 4G giả lập. **Demo:** tour quay 6 màn trên bản build thật (hết chớp trắng khi chuyển trang), thêm đổi điểm, chat hai chiều, màn terminal; seed cho alice 620 điểm, flash sale kéo dài 6–48 giờ, đơn và đánh giá rải trong 30–60 ngày kèm hành vi mẫu để dashboard admin có số so sánh; pin iPhone 16 nguồn ghi sai (4.300 → 3.561 mAh, bổ sung chip và IP68 cho Galaxy S25 Edge, sửa ở `ATTR_FIX`), thông số dài hơn 220 ký tự trước bị bỏ hẳn nên bảng so sánh ghi camera iPhone 16 là "N/A" → cắt ngắn thay vì bỏ, 35 sản phẩm có thêm 44 thông số; `test:demo` tự xoá phiên chat nó tạo; e2e 12 không còn ghi ảnh vào đường dẫn máy Windows (`E2E_SHOTS_DIR`); viết lại `docs/demo-recording.md`. **Gợi ý cá nhân hoá:** danh sách "Recommended for you" đưa lại đúng món khách vừa mua (7/12 món của john) → job bỏ hàng đã mua (`tests/72-reco-exclude-purchased`); seed ghi lịch sử xem, thêm giỏ của khách đã mua và cho đơn mẫu mua kèm hợp lý, trước đó sau `demo:reset` ai cũng chỉ thấy hàng bán chạy. Test backend 407 đạt / 0 lỗi / 4 bỏ qua. E2E 66/66 ở lần chạy cuối (19:41 ngày 22/12, giao diện không đổi từ đó); **chưa chạy lại** sau ba thay đổi backend cuối: lượt thử thứ ba của chatbot, thông số sản phẩm, gợi ý bỏ hàng đã mua | Claude Code |
| 2026-12-26 | Assistant: follow-up questions ("Máy đầu tiên còn mấy cái?", "Chơi game, tầm 30 triệu") now read the products of the last answer and the earlier request instead of an unrelated search; a question naming two products always reads both (iPhone 16 with Galaxy S25 Edge used to answer "iPhone is not sold here"). Search box and assistant list the product whose name was typed first (17 and 41 of 272 names were not first before). New `ai/turnContext.js`, `putNamedFirst` in `lib/productSearch.js`, test `73-assistant-turn-context` (19 cases, 14 red on the old code). `eval:rag` retrieval score unchanged (19/30, labels still from the old catalog) | Claude Code |
| 2026-12-26 | Vouchers: one checkout can use a platform voucher together with a voucher of every shop in it (it took a single `coupon_code` before, while the outline asks for both at once). `POST /orders` takes `coupon_codes`; shop vouchers come off first, the platform voucher is worked out on the rest and shared between the orders. Migration `two_level_vouchers`: `orders.shop_discount`, `orders.platform_discount`, `orders.coupon_id` now only holds the voucher of that order's shop (old orders are converted; checked on 6 orders placed with the old code, all amounts and uses unchanged). Cancelling an order gives its shop voucher back, the last order also the platform voucher; two orders cancelled at the same moment used to lose that use for good (now locked). Checkout page: a picker with a section per level, the best saved voucher of each level is chosen automatically; the result page and the order pages of buyer, seller and admin show what each voucher took off. The platform voucher still lowers the income of the shops, as before. Tests: `15-pricing`, `74-two-level-vouchers` (15 cases), e2e `34-two-vouchers` | Claude Code |
| 2026-12-26 | Platform income: the admin dashboard shows what the platform earns (fees from shops, cost of platform vouchers, profit) and Settings has "Platform fee (%)", limited to 0-50 (the rate existed but no page showed it). The platform now pays for its own vouchers instead of the shops, tax included. Migration `order_platform_fee`: `orders.platform_fee` keeps the fee of an order from the moment it is placed, so a new rate only counts for new orders; old orders are filled in at the current rate. Tests: `75-platform-income`, e2e `35-platform-income` | Claude Code |
| 2026-12-26 | Sample data: the seed puts platform vouchers on 18 sample checkouts (`seed/platformVouchers.js`), so the platform income on the admin dashboard has a voucher cost to show. Shops sell and pay the same as before. Test: `demo-readiness` | Claude Code |
| 2027-01-01 | Security: any signed-in user could read and write other people's chats through Socket.IO (`join_chat` and `send_message` did not check access, the HTTP API did). Both now use `canAccessChat` in `services/chat.service.js`. Test `76-chat-socket-access` (5 cases, 4 red on the old code). Seeded accounts take their passwords from `SEED_PASSWORD` / `SEED_ADMIN_PASSWORD`, so a public server does not run with the password printed in the README. New `deploy/azure/`: one VM, signed images, HTTPS with Caddy, backup before each release; two releases and a restore rehearsed locally. Test 72 also runs on Windows | Claude Code |
| 2027-01-01 | After-sales flow: returns close 15 days after delivery, take photos, need a reason when refused, and a refused buyer can ask the marketplace to decide (once, 7 days). New refund ledger (`refunds`, `/admin/refunds`): every paid order that is cancelled or returned is a debt an admin closes with the transfer reference; no automatic refund through VNPay/MoMo. Sellers can no longer mark orders shipped or delivered without a shipment. Orders need a valid receiver and a known payment method. UI: login keeps the product choice, checkout marks wrong fields and shows the colour, cash orders say "Order placed". Migration `returns_refunds_ledger`. Tests `77`, `78`, e2e `36`, `37` | Claude Code |
| 2027-01-02 | Money and accounts: admins refund MoMo and VNPay orders with one click (`POST /refunds/:id/gateway`, at most one request per refund, unknown answers wait for a person), cash buyers give a bank account for their refund, and sellers withdraw settled income (`payouts`, `/seller/finance`, `/admin/payouts`; the bank transfer stays manual). Weak passwords are refused, chat sockets close when the password, role or status of the account changes, a simulated KYC "Pass" needs an admin in production, and `npm audit` is clean in both apps. Migration `20270102090000_gateway_refunds_and_payouts`. Tests: `80-gateway-refunds`, `81-seller-payouts`, `82-passwords-and-sessions`, `68-shop-kyc`, e2e `37`, `38` | Claude Code |
| 2027-01-02 | Store rules: reward points are added at delivery instead of checkout, cash orders a shop ignores for 3 days are cancelled, buyers get order mail, checkout only offers payment methods that work (admin switches for MoMo and VNPay), the token of a deleted account is refused, private settings are no longer public. Messages shown to users are all in English. `provision.sh` keeps the keys on the VM. CI now runs the VNPay tests. Test: `83-store-rules` | Claude Code |
| 2027-01-02 | Real identity checks and bank transfers. `KYC_PROVIDER=documents`: applicants send photos of an ID document and a selfie, stored privately, an admin compares them (no Shufti account needed). Refunds and seller payouts: buyers and shops choose their bank from a list, admins pay by VietQR code or, with payOS keys, with one click; a job closes the row when the money has arrived. Migration `20270102130000_bank_transfers`. Tests: `84-bank-transfers`, `85-identity-photos` | Claude Code |
| 2027-01-02 | Continuous delivery to the Azure VM: the DevSecOps workflow ends with the job "Deploy to Azure", which waits for an approval on GitHub and then runs `deploy.sh`. OIDC sign-in, no stored Azure password; setup in `deploy/azure/setup-cd.sh`. Two releases at once are refused | Claude Code |
