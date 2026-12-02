CREATE TABLE "MarketStockAdjustment" (
    "id" TEXT NOT NULL,
    "receptionItemId" TEXT NOT NULL,
    "quantityBefore" DECIMAL(18,2) NOT NULL,
    "quantityAfter" DECIMAL(12,2) NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketStockAdjustment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MarketStockAdjustment_quantity_check" CHECK ("quantityAfter" >= 0 AND "quantityAfter" <> "quantityBefore"),
    CONSTRAINT "MarketStockAdjustment_reason_check" CHECK (length(btrim("reason")) > 0),
    CONSTRAINT "MarketStockAdjustment_receptionItemId_fkey" FOREIGN KEY ("receptionItemId") REFERENCES "ReceptionItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "MarketStockAdjustment_receptionItemId_createdAt_idx" ON "MarketStockAdjustment"("receptionItemId", "createdAt");
