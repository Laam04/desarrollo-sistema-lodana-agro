CREATE TABLE "ShipmentReport" (
    "id" TEXT NOT NULL,
    "reportNumber" SERIAL NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "receptionId" TEXT,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "notes" TEXT,
    "payloadJson" JSONB NOT NULL,
    "createdBy" TEXT NOT NULL,
    "acknowledgedAt" TIMESTAMPTZ(3),
    "acknowledgedBy" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShipmentReport_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ShipmentReport_kind_check" CHECK ("kind" IN ('DISPATCH', 'DISCREPANCY')),
    CONSTRAINT "ShipmentReport_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ShipmentReport_receptionId_fkey" FOREIGN KEY ("receptionId") REFERENCES "Reception"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ShipmentReport_reportNumber_key" ON "ShipmentReport"("reportNumber");
CREATE INDEX "ShipmentReport_shipmentId_kind_createdAt_idx" ON "ShipmentReport"("shipmentId", "kind", "createdAt");
CREATE INDEX "ShipmentReport_kind_acknowledgedAt_createdAt_idx" ON "ShipmentReport"("kind", "acknowledgedAt", "createdAt");
CREATE INDEX "ShipmentReport_receptionId_idx" ON "ShipmentReport"("receptionId");
