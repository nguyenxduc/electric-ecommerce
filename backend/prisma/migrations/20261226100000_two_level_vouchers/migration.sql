-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "platform_discount" DECIMAL(10,2) NOT NULL DEFAULT 0.0,
ADD COLUMN     "shop_discount" DECIMAL(10,2) NOT NULL DEFAULT 0.0;

-- CreateIndex
CREATE INDEX "orders_coupon_id_idx" ON "orders"("coupon_id");


-- A checkout can now use one platform voucher and one voucher per shop, so each column keeps one kind:
--   order_groups.coupon_id = platform voucher of the checkout
--   orders.coupon_id       = voucher of the order's own shop
-- Until now both held the single voucher of the checkout, whichever kind it was. No voucher is forgotten below:
-- the amounts are filled in first, then each id stays in the column that fits it.

-- A shop voucher only ever took money off the order of its shop.
UPDATE "orders" o
SET "shop_discount" = g."coupon_discount"
FROM "order_groups" g
JOIN "coupons" c ON c."id" = g."coupon_id"
WHERE o."order_group_id" = g."id" AND o."shop_id" = c."shop_id";

-- A platform voucher's share of an order: its whole discount without its share of the member discount.
UPDATE "orders" o
SET "platform_discount" = GREATEST(0, ROUND(
  i."goods" + o."shipping_fee" - o."total_amount"
  - COALESCE(g."tier_discount" * i."goods" / NULLIF(g."subtotal_amount", 0), 0), 2))
FROM "order_groups" g
JOIN "coupons" c ON c."id" = g."coupon_id" AND c."shop_id" IS NULL,
(SELECT "order_id", SUM("total_price") AS "goods" FROM "order_items" GROUP BY "order_id") i
WHERE o."order_group_id" = g."id" AND i."order_id" = o."id";

UPDATE "orders" o SET "coupon_id" = NULL
FROM "coupons" c
WHERE o."coupon_id" = c."id" AND c."shop_id" IS DISTINCT FROM o."shop_id";

UPDATE "order_groups" g SET "coupon_id" = NULL
FROM "coupons" c
WHERE g."coupon_id" = c."id" AND c."shop_id" IS NOT NULL;
