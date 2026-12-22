# Thời gian tải trang

> Sinh từ `npm run eval:page-load` (trong `frontend/`) lúc 2026-12-22 19:39.

Đo **LCP** (lúc phần nội dung lớn nhất hiện ra) trên bản build thật, mỗi trang 3 lần, mỗi lần là một
phiên mới chưa có cache. Ảnh sản phẩm tải từ CDN bên ngoài.

| Trang | Mạng nội bộ: giữa / chậm nhất | 4G giả lập: giữa / chậm nhất |
|---|---|---|
| Trang chủ | 0.32 s / 0.41 s | 1.02 s / 1.04 s |
| Danh sách sản phẩm | 0.25 s / 0.34 s | 1.26 s / 1.27 s |
| Kết quả tìm kiếm "lap" | 0.27 s / 0.44 s | 1.48 s / 1.50 s |
| Chi tiết sản phẩm | 0.36 s / 0.38 s | 2.57 s / 2.57 s |
| Trang shop | 0.64 s / 0.68 s | 1.67 s / 1.79 s |
| Đơn hàng của tôi | 0.50 s / 0.60 s | 1.32 s / 1.34 s |
| Dashboard người bán | 0.58 s / 0.59 s | 1.44 s / 1.44 s |
| Dashboard quản trị | 0.61 s / 0.63 s | 1.58 s / 1.58 s |

- Mạng nội bộ: trang chậm nhất 0.68 s — đạt < 3 s
- 4G giả lập: trang chậm nhất 2.57 s — đạt < 3 s

Đo trên máy dev (darwin, 8 CPU), frontend và backend cùng máy, chưa phải môi trường deploy: đo lại sau khi
deploy. "4G giả lập" là mức Fast 4G của Chrome (9 Mbps, trễ 165 ms).
