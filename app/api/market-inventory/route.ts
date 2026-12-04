import { Prisma, type MarketStockAdjustment } from '@prisma/client'
import { NextResponse } from 'next/server'
import type { MarketInventoryLot, MarketStockGroup } from '@/lib/market-data'
import { activeMarketLot, marketLotBalance, marketStockBalance, marketStockMovements } from '@/lib/market-stock'
import { decorateStockGroup, getMarketStockAlerts } from '@/lib/market-stock-alerts'
import { prisma, runSerializable } from '@/lib/prisma'
import { ProductionError, productionError, readBody, requireProfile } from '@/lib/production-api'
import { historyQuery, sqlFlexibleMatch } from '@/lib/production-history'
import { cleanName } from '@/lib/production-validation'
import { getMarketStockAlertConfig, saveMarketStockAlertConfig } from '@/lib/system-config'

const inventoryLots = Prisma.sql`
  FROM "ReceptionItem" ri
  JOIN "Reception" r ON r.id = ri."receptionId"
  JOIN "Shipment" sh ON sh.id = r."shipmentId"
  JOIN "ShipmentItem" si ON si.id = ri."shipmentItemId"
`

function activeInventoryLots(now: Date) {
  return Prisma.sql`
    ri."deletedAt" IS NULL AND r."deletedAt" IS NULL AND si."deletedAt" IS NULL
      AND sh."deletedAt" IS NULL AND sh.status <> 'CANCELLED' AND r."receivedAt" <= ${now}
  `
}

export async function GET(request: Request) {
  try {
    await requireProfile(['reception', 'admin'])
    const params = new URL(request.url).searchParams
    const { take, skip, searchTokens, result } = historyQuery(request, 25)
    const view = params.get('view')
    const now = new Date()

    if (view === 'alerts') {
      const summary = await getMarketStockAlerts(now)
      return NextResponse.json(summary)
    }

    if (view === 'adjustments') {
      const receptionItemId = params.get('itemId')
      if (!receptionItemId) throw new ProductionError('Selecciona un lote para consultar sus ajustes.')
      const rows = await prisma.marketStockAdjustment.findMany({
        where: { receptionItemId, receptionItem: activeMarketLot },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take, skip,
      })
      return NextResponse.json(result(rows))
    }

    if (view === 'lots') {
      const cropId = params.get('cropId')
      const varietyId = params.get('varietyId') || null
      const unitId = params.get('unitId')
      if (!cropId || !unitId) throw new ProductionError('Selecciona un producto y su unidad.')
      const rows = await prisma.$queryRaw<(Omit<MarketInventoryLot, 'available' | 'receivedAt'> & {
        available: Prisma.Decimal; receivedAt: Date
      })[]>`
        SELECT ri.id, r."receiptNumber", r."receivedAt", sh.code AS "shipmentCode", area.name AS area,
          ${marketStockBalance} AS available,
          (SELECT COUNT(*)::int FROM "MarketStockAdjustment" a WHERE a."receptionItemId" = ri.id) AS "adjustmentCount",
          (conversions.converted > 0) AS "isConvertedParent"
        ${inventoryLots}
        LEFT JOIN "ProductionArea" area ON area.id = si."productionAreaId"
        ${marketStockMovements()}
        WHERE ${activeInventoryLots(now)} AND si."cropId" = ${cropId}
          AND si."varietyId" IS NOT DISTINCT FROM ${varietyId}::text
          AND COALESCE(ri."saleUnitId", si."unitId") = ${unitId}
        ORDER BY (${marketStockBalance} > 0) DESC, r."receivedAt" ASC, ri.id ASC
        LIMIT ${take} OFFSET ${skip ?? 0}
      `
      return NextResponse.json(result(rows))
    }

    const status = params.get('status')
    const config = await getMarketStockAlertConfig()
    const available = Prisma.sql`SUM(GREATEST(${marketStockBalance}, 0))`

    if (status === 'low') {
      const allAvailable = await prisma.$queryRaw<(Omit<MarketStockGroup, 'available'> & { available: Prisma.Decimal })[]>`
        SELECT c.id AS "cropId", c.name AS crop, v.id AS "varietyId", v.name AS variety, u.id AS "unitId", u.name AS unit,
          ${available} AS available
        ${inventoryLots}
        JOIN "Crop" c ON c.id = si."cropId"
        LEFT JOIN "Variety" v ON v.id = si."varietyId"
        JOIN "Unit" u ON u.id = COALESCE(ri."saleUnitId", si."unitId")
        ${marketStockMovements()}
        WHERE ${activeInventoryLots(now)}
          ${sqlFlexibleMatch(
            Prisma.sql`concat_ws(' ', c.name, c."normalizedName", v.name, v."normalizedName", u.name, sh.code, 'REC-' || LPAD(r."receiptNumber"::text, GREATEST(3, LENGTH(r."receiptNumber"::text)), '0'))`,
            searchTokens,
          )}
        GROUP BY c.id, c.name, v.id, v.name, u.id, u.name
        HAVING ${available} > 0
        ORDER BY c.name, v.name, u.name, c.id, v.id, u.id
      `
      const lowRows = allAvailable
        .map((row) => decorateStockGroup(row, config))
        .filter((row) => row.isLowStock)
      const offset = skip ?? 0
      return NextResponse.json(result(lowRows.slice(offset, offset + take)))
    }

    const rows = await prisma.$queryRaw<(Omit<MarketStockGroup, 'available'> & { available: Prisma.Decimal; hasNegativeLot: boolean })[]>`
      SELECT c.id AS "cropId", c.name AS crop, v.id AS "varietyId", v.name AS variety, u.id AS "unitId", u.name AS unit,
        ${available} AS available,
        BOOL_OR(${marketStockBalance} < 0) AS "hasNegativeLot"
      ${inventoryLots}
      JOIN "Crop" c ON c.id = si."cropId"
      LEFT JOIN "Variety" v ON v.id = si."varietyId"
      JOIN "Unit" u ON u.id = COALESCE(ri."saleUnitId", si."unitId")
      ${marketStockMovements()}
      WHERE ${activeInventoryLots(now)}
        ${sqlFlexibleMatch(
          Prisma.sql`concat_ws(' ', c.name, c."normalizedName", v.name, v."normalizedName", u.name, sh.code, 'REC-' || LPAD(r."receiptNumber"::text, GREATEST(3, LENGTH(r."receiptNumber"::text)), '0'))`,
          searchTokens,
        )}
      GROUP BY c.id, c.name, v.id, v.name, u.id, u.name
      ${status === 'available' ? Prisma.sql`HAVING ${available} > 0` : Prisma.empty}
      ${status === 'empty' ? Prisma.sql`HAVING ${available} = 0` : Prisma.empty}
      ORDER BY c.name, v.name, u.name, c.id, v.id, u.id
      LIMIT ${take} OFFSET ${skip ?? 0}
    `
    return NextResponse.json(result(rows.map((row) => decorateStockGroup(row, config))))
  } catch (error) {
    return productionError(error, 'No se pudo consultar el inventario.')
  }
}

function adjustmentDraft(body: Record<string, unknown>) {
  const { requestId, receptionItemId, expectedQuantity, countedQuantity } = body
  const reason = cleanName(body.reason)
  if (typeof requestId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId) ||
    typeof receptionItemId !== 'string' || !receptionItemId) {
    throw new ProductionError('Selecciona un lote e indica una clave de ajuste válida.')
  }
  if (typeof countedQuantity !== 'string' || !/^\d{1,10}(?:\.\d{1,2})?$/.test(countedQuantity) ||
    typeof expectedQuantity !== 'string' || !/^-?\d{1,16}(?:\.\d{1,2})?$/.test(expectedQuantity)) {
    throw new ProductionError('Indica una cantidad contada de cero o más, con hasta dos decimales.')
  }
  if (!reason || reason.length > 500) throw new ProductionError('Indica un motivo de hasta 500 caracteres.')

  return {
    id: requestId.toLowerCase(), receptionItemId, reason,
    quantityBefore: new Prisma.Decimal(expectedQuantity), quantityAfter: new Prisma.Decimal(countedQuantity),
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireProfile(['reception', 'admin'])
    const input = adjustmentDraft(await readBody(request, 8192))

    function replay(existing: MarketStockAdjustment) {
      if (existing.createdBy !== actor || existing.receptionItemId !== input.receptionItemId ||
        existing.reason !== input.reason || !existing.quantityBefore.eq(input.quantityBefore) ||
        !existing.quantityAfter.eq(input.quantityAfter)) {
        throw new ProductionError('La clave de solicitud ya corresponde a otro ajuste.', 409)
      }
      return existing
    }

    try {
      const result = await runSerializable(async (tx) => {
        const existing = await tx.marketStockAdjustment.findUnique({ where: { id: input.id } })
        if (existing) return { adjustment: replay(existing), created: false }

        const lot = await tx.receptionItem.findFirst({
          where: {
            ...activeMarketLot, id: input.receptionItemId,
            reception: { ...activeMarketLot.reception, receivedAt: { lte: new Date() } },
          },
          select: {
            reception: { select: { receiptNumber: true } },
            conversions: { where: { deletedAt: null }, select: { id: true }, take: 1 },
          },
        })
        if (!lot) throw new ProductionError('El lote ya no está disponible.', 404)
        if (lot.conversions.length > 0) {
          throw new ProductionError(
            'Este lote ya fue convertido a otra presentación. Ajusta el saldo directamente en el lote de la nueva presentación.',
            409,
          )
        }

        const available = await marketLotBalance(tx, input.receptionItemId)
        if (!available.eq(input.quantityBefore)) {
          throw new ProductionError('El stock del lote cambió. Vuelve a abrir el ajuste y verifica el conteo.', 409)
        }
        if (available.eq(input.quantityAfter)) throw new ProductionError('La cantidad contada coincide con el saldo del lote.')

        const adjustment = await tx.marketStockAdjustment.create({ data: { ...input, createdBy: actor } })
        await tx.auditLog.create({
          data: {
            entity: 'MarketStockAdjustment', entityId: adjustment.id, action: 'CREATE', actor,
            beforeJson: { quantity: available.toFixed(2) },
            afterJson: {
              receptionItemId: input.receptionItemId, receiptNumber: lot.reception.receiptNumber,
              quantity: adjustment.quantityAfter.toFixed(2), reason: adjustment.reason,
            },
          },
        })
        return { adjustment, created: true }
      })
      return NextResponse.json(result.adjustment, { status: result.created ? 201 : 200 })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existing = await prisma.marketStockAdjustment.findUnique({ where: { id: input.id } })
        if (existing) return NextResponse.json(replay(existing))
      }
      throw error
    }
  } catch (error) {
    return productionError(error, 'No se pudo guardar el ajuste de inventario.')
  }
}

export async function PATCH(request: Request) {
  try {
    const actor = await requireProfile(['reception', 'admin'])
    const body = await readBody(request, 8192)
    const config = await saveMarketStockAlertConfig(
      {
        enabled: body.enabled,
        defaultThreshold: body.defaultThreshold,
        groupKey: body.groupKey,
        groupThreshold: body.groupThreshold,
        action: body.action,
        available: body.available,
        items: body.items,
      },
      actor,
    )
    return NextResponse.json(config)
  } catch (error) {
    return productionError(error, 'No se pudo actualizar la configuración de alertas de stock.')
  }
}
