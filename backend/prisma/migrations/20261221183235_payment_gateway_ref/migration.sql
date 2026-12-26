-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "amount_vnd" INTEGER,
ADD COLUMN     "txn_ref" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "payments_txn_ref_key" ON "payments"("txn_ref");

