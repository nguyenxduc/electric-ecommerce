-- Bank chosen from a list (bin), and payOS transfers for seller payouts
ALTER TABLE "refunds" ADD COLUMN "bank_bin" TEXT;

ALTER TABLE "payouts" ADD COLUMN "bank_bin" TEXT,
ADD COLUMN "gateway_request_id" TEXT,
ADD COLUMN "gateway_error" TEXT;
