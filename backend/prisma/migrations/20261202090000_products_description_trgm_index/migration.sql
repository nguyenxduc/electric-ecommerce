-- Index trigram cho mô tả sản phẩm (gợi ý sản phẩm tương tự). Trước đây
-- scripts/run-startup-tasks.js tạo lúc api khởi động; DDL đó cần quyền owner bảng,
-- nên api không chạy được bằng role DB chỉ có quyền đọc/ghi dữ liệu.
-- IF NOT EXISTS: DB đã chạy bản cũ có sẵn index này.
CREATE INDEX IF NOT EXISTS idx_products_description_gin_trgm
  ON products USING gin (description gin_trgm_ops);
