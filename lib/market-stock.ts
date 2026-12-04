import { Prisma } from '@prisma/client'

export const activeMarketLot = {
  deletedAt: null,
  reception: { deletedAt: null, shipment: { deletedAt: null, status: { not: 'CANCELLED' } } },
  shipmentItem: { deletedAt: null },
} satisfies Prisma.ReceptionItemWhereInput

// These fragments use ri as the ReceptionItem alias.
export const marketStockBalance = Prisma.sql`
  (COALESCE(ri."saleQuantity", ri."receivedQuantity") - sales.sold - conversions.converted + adjustments.change)
`

export function marketStockMovements(excludeSaleId?: string | null) {
  return Prisma.sql`
    CROSS JOIN LATERAL (
      SELECT COALESCE(SUM(s.quantity), 0) AS sold
      FROM "MarketSale" s
      WHERE s."receptionItemId" = ri.id AND s."cancelledAt" IS NULL
        ${excludeSaleId ? Prisma.sql`AND s.id <> ${excludeSaleId}` : Prisma.empty}
    ) sales
    CROSS JOIN LATERAL (
      SELECT COALESCE(SUM(ch."convertedFromQty"), 0) AS converted
      FROM "ReceptionItem" ch WHERE ch."parentItemId" = ri.id AND ch."deletedAt" IS NULL
    ) conversions
    CROSS JOIN LATERAL (
      SELECT COALESCE(SUM(a."quantityAfter" - a."quantityBefore"), 0) AS change
      FROM "MarketStockAdjustment" a WHERE a."receptionItemId" = ri.id
    ) adjustments
  `
}

export async function marketLotBalance(tx: Prisma.TransactionClient, id: string, excludeSaleId?: string) {
  const [row] = await tx.$queryRaw<{ available: Prisma.Decimal }[]>`
    SELECT ${marketStockBalance} AS available
    FROM "ReceptionItem" ri
    ${marketStockMovements(excludeSaleId)}
    WHERE ri.id = ${id}
  `
  return row.available
}
