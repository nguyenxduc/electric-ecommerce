-- Mã đơn vị hành chính 2 cấp (tỉnh → phường/xã) cho sổ địa chỉ và địa chỉ lấy
-- hàng của shop. Cột cho phép null: địa chỉ cũ / tên tự do không có mã.
-- Lưu ý: bỏ các dòng DROP INDEX mà Prisma tự sinh cho index viết tay
-- (idx_products_description_gin_trgm, products_search_vector_idx).

-- AlterTable
ALTER TABLE "shops" ADD COLUMN     "pickup_province_code" TEXT,
ADD COLUMN     "pickup_ward_code" TEXT;

-- AlterTable
ALTER TABLE "user_addresses" ADD COLUMN     "province_code" TEXT,
ADD COLUMN     "ward_code" TEXT;
