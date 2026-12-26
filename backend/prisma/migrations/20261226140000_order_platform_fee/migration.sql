-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "platform_fee" DECIMAL(10,2) NOT NULL DEFAULT 0.0;

-- Orders placed before this column existed get the fee at the rate of today, the one their shops see now.
-- The platform pays for its own vouchers, so their share counts as income of the shop.
UPDATE "orders"
SET "platform_fee" = ROUND((COALESCE("total_amount", 0) + "platform_discount") * COALESCE((
  SELECT CASE WHEN "value" ~ '^[0-9]+(\.[0-9]+)?$' THEN "value"::numeric END
  FROM "settings"
  WHERE "key" = 'platform_commission_rate' AND "deleted_at" IS NULL
), 0.05), 2);
