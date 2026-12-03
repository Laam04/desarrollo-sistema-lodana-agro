import { Prisma } from '@prisma/client'
import type {
  MarketStockAlertItem,
  MarketStockAlertsResponse,
  MarketStockGroup,
  MarketStockSeverity,
} from '@/lib/market-data'
import { marketStockBalance, marketStockMovements } from '@/lib/market-stock'
import { prisma } from '@/lib/prisma'
import {
  getMarketStockAlertConfig,
  stockGroupKey,
  thresholdForStockGroup,
  type MarketStockAlertConfig,
} from '@/lib/system-config'

export function classifyStockSeverity(
  availableNum: number,
  threshold: number,
  enabled: boolean,
): MarketStockSeverity {
  if (availableNum <= 0) return 'empty'
  if (!enabled || threshold <= 0) return 'ok'
  if (availableNum <= threshold) {
    if (availableNum <= Math.max(1, threshold * 0.4)) return 'critical'
    return 'low'
  }
  return 'ok'
}

export function decorateStockGroup(
  row: Omit<MarketStockGroup, 'available' | 'threshold' | 'isCustomThreshold' | 'isLowStock' | 'severity'> & {
    available: Prisma.Decimal | string | number
  },
  config: MarketStockAlertConfig,
): MarketStockGroup {
  const key = stockGroupKey(row.cropId, row.varietyId, row.unitId)
  const { threshold, isCustom } = thresholdForStockGroup(config, key)
  const availableNum = Number(row.available)
  const severity = classifyStockSeverity(availableNum, threshold, config.enabled)
  return {
    ...row,
    available:
      row.available instanceof Prisma.Decimal
        ? row.available.toFixed(2)
        : String(row.available),
    threshold,
    isCustomThreshold: isCustom,
    isLowStock: severity === 'low' || severity === 'critical',
    severity,
  }
}

export async function getMarketStockAlerts(now = new Date()): Promise<MarketStockAlertsResponse> {
  const [config, rows] = await Promise.all([
    getMarketStockAlertConfig(),
    prisma.$queryRaw<
      {
        cropId: string
        crop: string
        varietyId: string | null
        variety: string | null
        unitId: string
        unit: string
        available: Prisma.Decimal
      }[]
    >`
      SELECT c.id AS "cropId", c.name AS crop, v.id AS "varietyId", v.name AS variety, u.id AS "unitId", u.name AS unit,
        SUM(GREATEST(${marketStockBalance}, 0)) AS available
      FROM "ReceptionItem" ri
      JOIN "Reception" r ON r.id = ri."receptionId"
      JOIN "Shipment" sh ON sh.id = r."shipmentId"
      JOIN "ShipmentItem" si ON si.id = ri."shipmentItemId"
      JOIN "Crop" c ON c.id = si."cropId"
      LEFT JOIN "Variety" v ON v.id = si."varietyId"
      JOIN "Unit" u ON u.id = COALESCE(ri."saleUnitId", si."unitId")
      ${marketStockMovements()}
      WHERE ri."deletedAt" IS NULL AND r."deletedAt" IS NULL AND si."deletedAt" IS NULL
        AND sh."deletedAt" IS NULL AND sh.status <> 'CANCELLED' AND r."receivedAt" <= ${now}
      GROUP BY c.id, c.name, v.id, v.name, u.id, u.name
      ORDER BY c.name, v.name, u.name
    `,
  ])

  const alerts: MarketStockAlertItem[] = []
  let outOfStockCount = 0

  for (const row of rows) {
    const availNum = row.available.toNumber()
    if (availNum <= 0) {
      outOfStockCount += 1
      continue
    }
    if (!config.enabled) continue
    const key = stockGroupKey(row.cropId, row.varietyId, row.unitId)
    const { threshold, isCustom } = thresholdForStockGroup(config, key)
    if (threshold <= 0 || availNum > threshold) continue
    const severity = availNum <= Math.max(1, threshold * 0.4) ? 'critical' : 'low'
    const seenEntry = config.seenAlerts[key]
    // Se considera vista mientras el stock no haya vuelto a bajar por debajo del saldo visto
    const seen = Boolean(seenEntry && availNum >= seenEntry.seenAvailable)
    alerts.push({
      groupKey: key,
      cropId: row.cropId,
      crop: row.crop,
      varietyId: row.varietyId,
      variety: row.variety,
      unitId: row.unitId,
      unit: row.unit,
      available: row.available.toFixed(2),
      threshold,
      isCustomThreshold: isCustom,
      severity,
      seen,
      seenAt: seen && seenEntry ? seenEntry.seenAt : null,
      seenBy: seen && seenEntry ? seenEntry.seenBy : null,
    })
  }

  alerts.sort((a, b) => {
    if (a.seen !== b.seen) return a.seen ? 1 : -1
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1
    const ratioA = Number(a.available) / Math.max(a.threshold, 1)
    const ratioB = Number(b.available) / Math.max(b.threshold, 1)
    if (ratioA !== ratioB) return ratioA - ratioB
    return a.crop.localeCompare(b.crop, 'es-EC')
  })

  const unread = alerts.filter((a) => !a.seen)

  return {
    config: {
      enabled: config.enabled,
      defaultThreshold: config.defaultThreshold,
      overrides: config.overrides,
    },
    lowStockCount: alerts.length,
    unreadCount: unread.length,
    criticalCount: alerts.filter((a) => a.severity === 'critical').length,
    unreadCriticalCount: unread.filter((a) => a.severity === 'critical').length,
    outOfStockCount,
    alerts,
  }
}
