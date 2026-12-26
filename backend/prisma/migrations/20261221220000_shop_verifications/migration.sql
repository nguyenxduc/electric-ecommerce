-- CreateTable
CREATE TABLE "shop_verifications" (
    "id" BIGSERIAL NOT NULL,
    "shop_id" BIGINT NOT NULL,
    "provider" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "decision_reason" TEXT,
    "verification_url" TEXT,
    "raw_response" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "shop_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shop_verifications_reference_key" ON "shop_verifications"("reference");

-- CreateIndex
CREATE INDEX "shop_verifications_shop_id_created_at_idx" ON "shop_verifications"("shop_id", "created_at");

-- AddForeignKey
ALTER TABLE "shop_verifications" ADD CONSTRAINT "shop_verifications_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

