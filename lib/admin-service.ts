import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { roleLabels } from '@/lib/account-profile'
import { accountAttemptLimit, attemptWindowMs, clientAttemptLimit } from '@/lib/user-accounts'
import { getSystemConfig } from '@/lib/system-config'
import { isProfile } from '@/lib/profile-session'
import { ecuadorToday, isValidIsoDay } from '@/lib/report-periods'
import { serializeShipmentReport, shipmentReportSelect } from '@/lib/shipment-reports'

export type IntegrityCheck = {
  id: string
  severity: 'ok' | 'warning' | 'error'
  title: string
  description: string
  count: number
  samples: string[]
}

export async function getAdminOverview() {
  const now = new Date()
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 86_400_000)
  const lockoutCutoff = new Date(now.getTime() - attemptWindowMs)
  const today = ecuadorToday(now)
  const currentMonthStart = new Date(`${today.slice(0, 7)}-01T00:00:00.000Z`)

  const [
    activeCrops,
    inactiveCrops,
    activeUnits,
    activeZones,
    totalHarvests,
    recentHarvests,
    activeLosses,
    monthCostsAgg,
    activeShipments,
    recoverableTrash,
    activeSessions,
    lockedAttempts,
    disabledUsers,
    reportsSummary,
    lastAutomationRun,
    recentAudit,
    config,
    totalShipmentReports,
  ] = await Promise.all([
    prisma.crop.count({ where: { deletedAt: null, active: true } }),
    prisma.crop.count({ where: { deletedAt: null, active: false } }),
    prisma.unit.count({ where: { deletedAt: null, active: true } }),
    prisma.zone.count(),
    prisma.harvest.count({ where: { deletedAt: null, status: 'ACTIVE' } }),
    prisma.harvest.count({ where: { deletedAt: null, status: 'ACTIVE', date: { gte: thirtyDaysAgo } } }),
    prisma.loss.count({ where: { deletedAt: null, status: 'ACTIVE' } }),
    prisma.cost.aggregate({
      where: { deletedAt: null, date: { gte: currentMonthStart } },
      _sum: { amountUsd: true },
      _count: true,
    }),
    prisma.shipment.count({ where: { deletedAt: null, status: { not: 'CANCELLED' } } }),
    prisma.trashEntry.count({ where: { restoredAt: null, purgeAt: { gt: now } } }),
    prisma.profileSession.count({ where: { revokedAt: null, expiresAt: { gt: now } } }),
    prisma.profileLoginAttempt.count({
      where: {
        windowStart: { gt: lockoutCutoff },
        OR: [{ profile: 'account', attempts: { gt: accountAttemptLimit } }, { profile: 'client', attempts: { gt: clientAttemptLimit } }],
      },
    }),
    prisma.appUser.count({ where: { active: false } }),
    prisma.generatedReport.groupBy({
      by: ['trigger', 'status'],
      _count: { _all: true },
    }),
    prisma.reportAutomationRun.findFirst({ orderBy: { startedAt: 'desc' } }),
    prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 12,
      select: {
        id: true,
        entity: true,
        entityId: true,
        action: true,
        actor: true,
        createdAt: true,
      },
    }),
    getSystemConfig(),
    prisma.shipmentReport.count({
      where: { kind: 'DISPATCH', shipment: { deletedAt: null } },
    }),
  ])

  let totalReports = 0
  let autoReports = 0
  let manualReports = 0
  let failedReports = 0
  for (const row of reportsSummary) {
    totalReports += row._count._all
    if (row.trigger === 'AUTOMATIC') autoReports += row._count._all
    if (row.trigger === 'MANUAL') manualReports += row._count._all
    if (row.status === 'FAILED') failedReports += row._count._all
  }

  return {
    generatedAt: now.toISOString(),
    ecuadorDate: today,
    institution: config.institution,
    kpis: {
      crops: { active: activeCrops, inactive: inactiveCrops, units: activeUnits, zones: activeZones },
      harvests: { total: totalHarvests, last30Days: recentHarvests, activeLosses },
      costs: {
        currentMonthUsd: monthCostsAgg._sum.amountUsd?.toNumber() ?? 0,
        currentMonthCount: monthCostsAgg._count,
      },
      shipments: { active: activeShipments, totalShipmentReports },
      trash: { recoverable: recoverableTrash },
      security: {
        disabledUsers,
        activeSessions,
        lockedClients: lockedAttempts,
      },
      reports: {
        total: totalReports,
        automatic: autoReports,
        manual: manualReports,
        failed: failedReports,
        autoWeeklyEnabled: config.reporting.autoWeeklyEnabled,
        autoMonthlyEnabled: config.reporting.autoMonthlyEnabled,
        lastRun: lastAutomationRun
          ? {
              id: lastAutomationRun.id,
              source: lastAutomationRun.source,
              status: lastAutomationRun.status,
              createdCount: lastAutomationRun.createdCount,
              failedCount: lastAutomationRun.failedCount,
              startedAt: lastAutomationRun.startedAt.toISOString(),
            }
          : null,
      },
    },
    modules: [
      {
        id: 'lodana',
        name: 'Producción agrícola',
        href: '/lodana',
        status: activeCrops > 0 ? 'Operativo' : 'Sin cultivos activos',
        detail: `${activeCrops} cultivos activos · ${totalHarvests} cosechas`,
      },
      {
        id: 'reportes',
        name: 'Reportes automáticos',
        href: '/reportes',
        status: failedReports > 0 ? 'Requiere atención' : 'Operativo',
        detail: `${totalReports} generados (${autoReports} automáticos, ${manualReports} manuales)`,
      },
      {
        id: 'consultas',
        name: 'Consultas públicas',
        href: '/consultas',
        status: 'Publicado',
        detail: 'Series mensuales cerradas con umbral de privacidad (≥3 registros)',
      },
    ],
    recentActivity: recentAudit.map((row) => ({
      ...row,
      actorLabel: row.actor && isProfile(row.actor) ? roleLabels[row.actor] : (row.actor ?? 'Sistema'),
      createdAt: row.createdAt.toISOString(),
    })),
  }
}

export async function getAdminOperations() {
  const now = new Date()

  const [
    shipmentsRaw,
    cancelledShipmentsRaw,
    trashEntriesRaw,
    overAllocatedHarvests,
    overReceivedShipments,
    invalidCostAllocations,
    unclassifiedLossesCount,
    shipmentReportsRaw,
  ] = await Promise.all([
    prisma.shipment.findMany({
      where: { deletedAt: null, status: { not: 'CANCELLED' } },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 40,
      select: {
        id: true, code: true, date: true, status: true, notes: true, noteImageName: true, updatedAt: true,
        items: {
          where: { deletedAt: null },
          orderBy: { id: 'asc' },
          select: {
            id: true, quantity: true,
            crop: { select: { name: true } },
            variety: { select: { name: true } },
            unit: { select: { name: true } },
          },
        },
      },
    }),
    prisma.shipment.findMany({
      where: { deletedAt: null, status: 'CANCELLED' },
      orderBy: { updatedAt: 'desc' },
      take: 25,
      select: { id: true, code: true, date: true, notes: true, createdBy: true, updatedAt: true },
    }),
    prisma.trashEntry.findMany({
      where: { restoredAt: null, purgeAt: { gt: now } },
      orderBy: { deletedAt: 'desc' },
      take: 40,
    }),
    // Integrity check 1: Harvests where affecting losses + shipment allocations exceed harvested quantity
    prisma.$queryRaw<{ id: string; crop: string; excess: Prisma.Decimal }[]>`
      SELECT h.id, c.name AS crop,
        (COALESCE(l.lost, 0) + COALESCE(a.allocated, 0) - h.quantity) AS excess
      FROM "Harvest" h
      JOIN "Crop" c ON c.id = h."cropId"
      LEFT JOIN (
        SELECT "harvestId", SUM(quantity) AS lost
        FROM "Loss"
        WHERE "deletedAt" IS NULL AND status = 'ACTIVE' AND "affectsHarvest" IS TRUE
        GROUP BY "harvestId"
      ) l ON l."harvestId" = h.id
      LEFT JOIN (
        SELECT sa."harvestId", SUM(sa.quantity) AS allocated
        FROM "ShipmentAllocation" sa
        JOIN "ShipmentItem" si ON si.id = sa."shipmentItemId"
        JOIN "Shipment" s ON s.id = si."shipmentId"
        WHERE sa."deletedAt" IS NULL AND si."deletedAt" IS NULL AND s."deletedAt" IS NULL AND s.status <> 'CANCELLED'
        GROUP BY sa."harvestId"
      ) a ON a."harvestId" = h.id
      WHERE h."deletedAt" IS NULL AND h.status = 'ACTIVE'
        AND (COALESCE(l.lost, 0) + COALESCE(a.allocated, 0)) > h.quantity
      LIMIT 10
    `,
    // Integrity check 3: Shipment items received beyond shipped quantity
    prisma.$queryRaw<{ code: string; crop: string; excess: Prisma.Decimal }[]>`
      SELECT s.code, c.name AS crop, (COALESCE(r.received, 0) - si.quantity) AS excess
      FROM "ShipmentItem" si
      JOIN "Shipment" s ON s.id = si."shipmentId"
      JOIN "Crop" c ON c.id = si."cropId"
      LEFT JOIN (
        SELECT ri."shipmentItemId", SUM(ri."receivedQuantity") AS received
        FROM "ReceptionItem" ri
        JOIN "Reception" rec ON rec.id = ri."receptionId"
        WHERE ri."deletedAt" IS NULL AND rec."deletedAt" IS NULL
        GROUP BY ri."shipmentItemId"
      ) r ON r."shipmentItemId" = si.id
      WHERE si."deletedAt" IS NULL AND s."deletedAt" IS NULL AND s.status <> 'CANCELLED'
        AND COALESCE(r.received, 0) > si.quantity
      LIMIT 10
    `,
    // Integrity check 4: Cost allocation consistency
    prisma.$queryRaw<{ id: string; description: string; issue: string }[]>`
      SELECT c.id, c.description,
        CASE
          WHEN c."applicationType" = 'GENERAL' AND COUNT(ca.id) > 0 THEN 'Costo general con asignaciones activas'
          WHEN c."applicationType" = 'CROP' AND COUNT(ca.id) = 0 THEN 'Costo por cultivo sin asignaciones'
          WHEN c."applicationType" = 'CROP' AND COUNT(ca.percent) = COUNT(ca.id) AND ABS(COALESCE(SUM(ca.percent), 0) - 100) > 0.01 THEN 'Porcentajes no suman 100%'
          WHEN c."applicationType" = 'CROP' AND COUNT(ca."amountUsd") = COUNT(ca.id) AND ABS(COALESCE(SUM(ca."amountUsd"), 0) - c."amountUsd") > 0.01 THEN 'Montos asignados no coinciden con total'
          ELSE NULL
        END AS issue
      FROM "Cost" c
      LEFT JOIN "CostAllocation" ca ON ca."costId" = c.id AND ca."deletedAt" IS NULL
      WHERE c."deletedAt" IS NULL
      GROUP BY c.id, c.description, c."applicationType", c."amountUsd"
      HAVING (
        (c."applicationType" = 'GENERAL' AND COUNT(ca.id) > 0) OR
        (c."applicationType" = 'CROP' AND COUNT(ca.id) = 0) OR
        (c."applicationType" = 'CROP' AND COUNT(ca.percent) = COUNT(ca.id) AND ABS(COALESCE(SUM(ca.percent), 0) - 100) > 0.01) OR
        (c."applicationType" = 'CROP' AND COUNT(ca."amountUsd") = COUNT(ca.id) AND ABS(COALESCE(SUM(ca."amountUsd"), 0) - c."amountUsd") > 0.01)
      )
      LIMIT 10
    `,
    prisma.loss.count({ where: { deletedAt: null, status: 'ACTIVE', affectsHarvest: null } }),
    prisma.shipmentReport.findMany({
      where: { kind: 'DISPATCH', shipment: { deletedAt: null } },
      select: shipmentReportSelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 60,
    }),
  ])

  const integrityChecks: IntegrityCheck[] = [
    {
      id: 'harvest-stock',
      severity: overAllocatedHarvests.length > 0 ? 'error' : 'ok',
      title: 'Consistencia de saldo en cosechas',
      description: 'Verifica que mermas aplicables más despachos asignados no excedan la cantidad cosechada.',
      count: overAllocatedHarvests.length,
      samples: overAllocatedHarvests.map((row) => `${row.crop} (${row.id.slice(-6)}): exceso ${row.excess.toFixed(2)}`),
    },
    {
      id: 'shipment-reception-qty',
      severity: overReceivedShipments.length > 0 ? 'error' : 'ok',
      title: 'Consistencia entre despachos y recepciones',
      description: 'Verifica que la suma recibida por línea de despacho no supere la cantidad despachada.',
      count: overReceivedShipments.length,
      samples: overReceivedShipments.map((row) => `${row.code} · ${row.crop}: exceso ${row.excess.toFixed(2)}`),
    },
    {
      id: 'cost-allocations',
      severity: invalidCostAllocations.length > 0 ? 'error' : 'ok',
      title: 'Integridad de asignaciones de costos',
      description: 'Verifica que costos generales no tengan cultivos asignados y que costos por cultivo cuadren al 100%.',
      count: invalidCostAllocations.length,
      samples: invalidCostAllocations.map((row) => `${row.description}: ${row.issue}`),
    },
    {
      id: 'unclassified-losses',
      severity: unclassifiedLossesCount > 0 ? 'warning' : 'ok',
      title: 'Mermas sin clasificación de descuento',
      description: 'Identifica mermas históricas sin definir si afectan existencias de cosecha.',
      count: unclassifiedLossesCount,
      samples: unclassifiedLossesCount > 0 ? [`${unclassifiedLossesCount} registros sin clasificar`] : [],
    },
  ]

  return {
    shipments: shipmentsRaw.map(({ date, updatedAt, noteImageName, items, ...row }) => ({
      ...row,
      date: date.toISOString().slice(0, 10),
      photoUrl: noteImageName ? `/api/shipments/${row.id}/photo?v=${updatedAt.getTime()}` : null,
      noteImageName,
      items: items.map((item) => ({
        id: item.id,
        crop: item.crop.name,
        variety: item.variety?.name ?? null,
        unit: item.unit.name,
        quantity: item.quantity.toNumber(),
      })),
    })),
    shipmentReports: shipmentReportsRaw.map(serializeShipmentReport),
    cancelledShipments: cancelledShipmentsRaw.map((row) => ({
      ...row,
      date: row.date.toISOString().slice(0, 10),
      updatedAt: row.updatedAt.toISOString(),
    })),
    trashEntries: trashEntriesRaw.map((row) => ({
      id: row.id,
      entityType: row.entityType,
      entityId: row.entityId,
      groupId: row.groupId,
      deletedBy: row.deletedBy,
      deletedAt: row.deletedAt.toISOString(),
      purgeAt: row.purgeAt.toISOString(),
    })),
    integrityChecks,
  }
}

export async function getAdminAuditLogs(params: URLSearchParams) {
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1)
  const pageSize = Math.min(100, Math.max(10, Number.parseInt(params.get('pageSize') ?? '30', 10) || 30))
  const entity = params.get('entity')?.trim() || undefined
  const action = params.get('action')?.trim() || undefined
  const actor = params.get('actor')?.trim() || undefined
  const q = params.get('q')?.trim() || undefined
  const from = params.get('from')?.trim() || undefined
  const to = params.get('to')?.trim() || undefined

  const where: Prisma.AuditLogWhereInput = {}
  if (entity) where.entity = entity
  if (action) where.action = action
  if (actor) where.actor = actor
  if (from && isValidIsoDay(from)) {
    where.createdAt = { ...(where.createdAt as Prisma.DateTimeFilter | undefined), gte: new Date(`${from}T05:00:00.000Z`) }
  }
  if (to && isValidIsoDay(to)) {
    const end = new Date(`${to}T05:00:00.000Z`)
    end.setUTCDate(end.getUTCDate() + 1)
    where.createdAt = { ...(where.createdAt as Prisma.DateTimeFilter | undefined), lt: end }
  }
  if (q) {
    where.OR = [
      { entity: { contains: q, mode: 'insensitive' } },
      { entityId: { contains: q, mode: 'insensitive' } },
      { action: { contains: q, mode: 'insensitive' } },
      { actor: { contains: q, mode: 'insensitive' } },
    ]
  }

  const [rows, total, distinctEntities, distinctActions] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: pageSize + 1,
      skip: (page - 1) * pageSize,
    }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ distinct: ['entity'], select: { entity: true }, orderBy: { entity: 'asc' } }),
    prisma.auditLog.findMany({ distinct: ['action'], select: { action: true }, orderBy: { action: 'asc' } }),
  ])

  const hasNext = rows.length > pageSize
  const pageRows = hasNext ? rows.slice(0, pageSize) : rows

  return {
    page,
    pageSize,
    total,
    hasNext,
    entities: distinctEntities.map((r) => r.entity),
    actions: distinctActions.map((r) => r.action),
    rows: pageRows.map((row) => ({
      id: row.id,
      entity: row.entity,
      entityId: row.entityId,
      action: row.action,
      actor: row.actor ?? 'system',
      actorLabel: row.actor && isProfile(row.actor) ? roleLabels[row.actor] : (row.actor ?? 'Sistema'),
      beforeJson: row.beforeJson,
      afterJson: row.afterJson,
      createdAt: row.createdAt.toISOString(),
    })),
  }
}
