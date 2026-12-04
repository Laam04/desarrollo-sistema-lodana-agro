import { prisma } from '@/lib/prisma'
import { isRecord, ProductionError } from '@/lib/production-api'
import { type Profile } from '@/lib/profile-session'

export type InstitutionConfig = {
  organizationName: string
  universityName: string
  farmName: string
  marketName: string
  location: string
}

export type ReportingConfig = {
  autoWeeklyEnabled: boolean
  autoMonthlyEnabled: boolean
  maxBackfillWeeks: number
  maxBackfillMonths: number
  includeEmptyAutoPeriods: boolean
  timezone: 'America/Guayaquil'
}

export type SeenStockAlertEntry = {
  seenAt: string
  seenBy: string
  seenAvailable: number
}

export type MarketStockAlertConfig = {
  enabled: boolean
  defaultThreshold: number
  overrides: Record<string, number>
  seenAlerts: Record<string, SeenStockAlertEntry>
}

export type SystemConfigBundle = {
  institution: InstitutionConfig
  reporting: ReportingConfig
}

export const defaultInstitutionConfig: InstitutionConfig = {
  organizationName: 'Lodana Agro',
  universityName: 'Universidad Laica Eloy Alfaro de Manabí (ULEAM)',
  farmName: 'Finca Experimental Lodana',
  marketName: 'Agro Market',
  location: 'Manabí, Ecuador',
}

export const defaultReportingConfig: ReportingConfig = {
  autoWeeklyEnabled: true,
  autoMonthlyEnabled: true,
  maxBackfillWeeks: 4,
  maxBackfillMonths: 6,
  includeEmptyAutoPeriods: false,
  timezone: 'America/Guayaquil',
}

export const defaultMarketStockAlertConfig: MarketStockAlertConfig = {
  enabled: true,
  defaultThreshold: 5,
  overrides: {},
  seenAlerts: {},
}

export function stockGroupKey(cropId: string, varietyId: string | null | undefined, unitId: string): string {
  return `${cropId}:${varietyId ?? ''}:${unitId}`
}

export function thresholdForStockGroup(config: MarketStockAlertConfig, key: string): {
  threshold: number
  isCustom: boolean
} {
  if (Object.hasOwn(config.overrides, key)) {
    return { threshold: config.overrides[key], isCustom: true }
  }
  return { threshold: config.defaultThreshold, isCustom: false }
}

function cleanText(value: unknown, fallback: string, maxLen = 140): string {
  if (typeof value !== 'string') return fallback
  const trimmed = value.trim().replace(/\s+/g, ' ')
  if (!trimmed) return fallback
  return trimmed.slice(0, maxLen)
}

function parseInstitution(raw: unknown): InstitutionConfig {
  if (!isRecord(raw)) return { ...defaultInstitutionConfig }
  return {
    organizationName: cleanText(raw.organizationName, defaultInstitutionConfig.organizationName, 80),
    universityName: cleanText(raw.universityName, defaultInstitutionConfig.universityName, 140),
    farmName: cleanText(raw.farmName, defaultInstitutionConfig.farmName, 100),
    marketName: cleanText(raw.marketName, defaultInstitutionConfig.marketName, 100),
    location: cleanText(raw.location, defaultInstitutionConfig.location, 100),
  }
}

function parseReporting(raw: unknown): ReportingConfig {
  if (!isRecord(raw)) return { ...defaultReportingConfig }
  const weeks = typeof raw.maxBackfillWeeks === 'number' && Number.isInteger(raw.maxBackfillWeeks)
    ? Math.min(26, Math.max(1, raw.maxBackfillWeeks))
    : defaultReportingConfig.maxBackfillWeeks
  const months = typeof raw.maxBackfillMonths === 'number' && Number.isInteger(raw.maxBackfillMonths)
    ? Math.min(24, Math.max(1, raw.maxBackfillMonths))
    : defaultReportingConfig.maxBackfillMonths

  return {
    autoWeeklyEnabled: typeof raw.autoWeeklyEnabled === 'boolean'
      ? raw.autoWeeklyEnabled
      : defaultReportingConfig.autoWeeklyEnabled,
    autoMonthlyEnabled: typeof raw.autoMonthlyEnabled === 'boolean'
      ? raw.autoMonthlyEnabled
      : defaultReportingConfig.autoMonthlyEnabled,
    maxBackfillWeeks: weeks,
    maxBackfillMonths: months,
    includeEmptyAutoPeriods: typeof raw.includeEmptyAutoPeriods === 'boolean'
      ? raw.includeEmptyAutoPeriods
      : defaultReportingConfig.includeEmptyAutoPeriods,
    timezone: 'America/Guayaquil',
  }
}

export async function getSystemConfig(): Promise<SystemConfigBundle> {
  const rows = await prisma.systemSetting.findMany({
    where: { key: { in: ['institution', 'reporting'] } },
  })
  const byKey = new Map(rows.map((row) => [row.key, row.value]))
  return {
    institution: parseInstitution(byKey.get('institution')),
    reporting: parseReporting(byKey.get('reporting')),
  }
}

export async function getInstitutionConfig(): Promise<InstitutionConfig> {
  const row = await prisma.systemSetting.findUnique({ where: { key: 'institution' } })
  return parseInstitution(row?.value)
}

export async function getReportingConfig(): Promise<ReportingConfig> {
  const row = await prisma.systemSetting.findUnique({ where: { key: 'reporting' } })
  return parseReporting(row?.value)
}

function parseMarketStockAlerts(raw: unknown): MarketStockAlertConfig {
  if (!isRecord(raw)) return { ...defaultMarketStockAlertConfig, overrides: {}, seenAlerts: {} }
  const enabled = typeof raw.enabled === 'boolean' ? raw.enabled : defaultMarketStockAlertConfig.enabled
  const defaultThreshold =
    typeof raw.defaultThreshold === 'number' &&
    Number.isFinite(raw.defaultThreshold) &&
    raw.defaultThreshold >= 0 &&
    raw.defaultThreshold <= 100000
      ? Math.round(raw.defaultThreshold * 100) / 100
      : defaultMarketStockAlertConfig.defaultThreshold
  const overrides: Record<string, number> = {}
  if (isRecord(raw.overrides)) {
    for (const [k, v] of Object.entries(raw.overrides)) {
      if (k.length <= 160 && typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100000) {
        overrides[k] = Math.round(v * 100) / 100
      }
    }
  }
  const seenAlerts: Record<string, SeenStockAlertEntry> = {}
  if (isRecord(raw.seenAlerts)) {
    for (const [k, v] of Object.entries(raw.seenAlerts)) {
      if (
        k.length <= 160 &&
        isRecord(v) &&
        typeof v.seenAt === 'string' &&
        typeof v.seenBy === 'string' &&
        typeof v.seenAvailable === 'number' &&
        Number.isFinite(v.seenAvailable)
      ) {
        seenAlerts[k] = {
          seenAt: v.seenAt,
          seenBy: v.seenBy,
          seenAvailable: Math.round(v.seenAvailable * 100) / 100,
        }
      }
    }
  }
  return { enabled, defaultThreshold, overrides, seenAlerts }
}

export async function getMarketStockAlertConfig(): Promise<MarketStockAlertConfig> {
  const row = await prisma.systemSetting.findUnique({ where: { key: 'market_stock_alerts' } })
  return parseMarketStockAlerts(row?.value)
}

export async function saveMarketStockAlertConfig(
  patch: {
    enabled?: unknown
    defaultThreshold?: unknown
    groupKey?: unknown
    groupThreshold?: unknown
    action?: unknown
    available?: unknown
    items?: unknown
  },
  actor: Profile,
): Promise<MarketStockAlertConfig> {
  const current = await getMarketStockAlertConfig()
  const next: MarketStockAlertConfig = {
    enabled: current.enabled,
    defaultThreshold: current.defaultThreshold,
    overrides: { ...current.overrides },
    seenAlerts: { ...current.seenAlerts },
  }

  const nowIso = new Date().toISOString()

  if (patch.action === 'mark_seen') {
    if (typeof patch.groupKey !== 'string' || !/^[^:\s]+:[^:\s]*:[^:\s]+$/.test(patch.groupKey) || patch.groupKey.length > 160) {
      throw new ProductionError('Clave de producto no válida para marcar como vista.')
    }
    const avail = Number(patch.available)
    if (!Number.isFinite(avail) || avail < 0) {
      throw new ProductionError('Saldo no válido para marcar la alerta como vista.')
    }
    next.seenAlerts[patch.groupKey] = {
      seenAt: nowIso,
      seenBy: actor,
      seenAvailable: Math.round(avail * 100) / 100,
    }
  } else if (patch.action === 'mark_unseen') {
    if (typeof patch.groupKey === 'string') {
      delete next.seenAlerts[patch.groupKey]
    }
  } else if (patch.action === 'mark_all_seen') {
    if (!Array.isArray(patch.items)) {
      throw new ProductionError('Indica las alertas a marcar como vistas.')
    }
    for (const entry of patch.items.slice(0, 200)) {
      if (
        isRecord(entry) &&
        typeof entry.groupKey === 'string' &&
        /^[^:\s]+:[^:\s]*:[^:\s]+$/.test(entry.groupKey) &&
        entry.groupKey.length <= 160
      ) {
        const avail = Number(entry.available)
        if (Number.isFinite(avail) && avail >= 0) {
          next.seenAlerts[entry.groupKey] = {
            seenAt: nowIso,
            seenBy: actor,
            seenAvailable: Math.round(avail * 100) / 100,
          }
        }
      }
    }
  } else {
    if (patch.enabled !== undefined) {
      if (typeof patch.enabled !== 'boolean') {
        throw new ProductionError('El estado de las alertas de stock debe ser verdadero o falso.')
      }
      next.enabled = patch.enabled
    }

    if (patch.defaultThreshold !== undefined) {
      const val = Number(patch.defaultThreshold)
      if (!Number.isFinite(val) || val < 0 || val > 100000) {
        throw new ProductionError('El mínimo general de alerta debe ser un número entre 0 y 100.000.')
      }
      next.defaultThreshold = Math.round(val * 100) / 100
    }

    if (patch.groupKey !== undefined) {
      if (typeof patch.groupKey !== 'string' || !/^[^:\s]+:[^:\s]*:[^:\s]+$/.test(patch.groupKey) || patch.groupKey.length > 160) {
        throw new ProductionError('Clave de producto no válida para configurar la alerta.')
      }
      if (patch.groupThreshold === null || patch.groupThreshold === '') {
        delete next.overrides[patch.groupKey]
      } else {
        const val = Number(patch.groupThreshold)
        if (!Number.isFinite(val) || val < 0 || val > 100000) {
          throw new ProductionError('El mínimo de alerta del producto debe ser un número entre 0 y 100.000.')
        }
        next.overrides[patch.groupKey] = Math.round(val * 100) / 100
      }
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.systemSetting.upsert({
      where: { key: 'market_stock_alerts' },
      create: { key: 'market_stock_alerts', value: next, updatedBy: actor },
      update: { value: next, updatedBy: actor },
    })
    if (!patch.action) {
      await tx.auditLog.create({
        data: {
          entity: 'SystemSetting',
          entityId: 'market_stock_alerts',
          action: 'UPDATE',
          actor,
          beforeJson: current,
          afterJson: next,
        },
      })
    }
  })

  return next
}

export async function saveSystemConfig(
  patch: { institution?: unknown; reporting?: unknown },
  actor: Profile,
): Promise<SystemConfigBundle> {
  const current = await getSystemConfig()
  const nextInstitution = patch.institution !== undefined
    ? validateInstitutionInput(patch.institution, current.institution)
    : current.institution
  const nextReporting = patch.reporting !== undefined
    ? validateReportingInput(patch.reporting, current.reporting)
    : current.reporting

  await prisma.$transaction(async (tx) => {
    if (patch.institution !== undefined) {
      await tx.systemSetting.upsert({
        where: { key: 'institution' },
        create: { key: 'institution', value: nextInstitution, updatedBy: actor },
        update: { value: nextInstitution, updatedBy: actor },
      })
      await tx.auditLog.create({
        data: {
          entity: 'SystemSetting',
          entityId: 'institution',
          action: 'UPDATE',
          actor,
          beforeJson: current.institution,
          afterJson: nextInstitution,
        },
      })
    }

    if (patch.reporting !== undefined) {
      await tx.systemSetting.upsert({
        where: { key: 'reporting' },
        create: { key: 'reporting', value: nextReporting, updatedBy: actor },
        update: { value: nextReporting, updatedBy: actor },
      })
      await tx.auditLog.create({
        data: {
          entity: 'SystemSetting',
          entityId: 'reporting',
          action: 'UPDATE',
          actor,
          beforeJson: current.reporting,
          afterJson: nextReporting,
        },
      })
    }
  })

  return { institution: nextInstitution, reporting: nextReporting }
}

function validateInstitutionInput(raw: unknown, current: InstitutionConfig): InstitutionConfig {
  if (!isRecord(raw)) throw new ProductionError('La configuración institucional no es válida.')
  const organizationName = cleanText(raw.organizationName, '', 80)
  const universityName = cleanText(raw.universityName, '', 140)
  const farmName = cleanText(raw.farmName, '', 100)
  const marketName = cleanText(raw.marketName, '', 100)
  const location = cleanText(raw.location, '', 100)

  if (!organizationName || !universityName || !farmName || !marketName) {
    throw new ProductionError('Completa el nombre del sistema, institución, finca y mercado.')
  }

  return {
    organizationName,
    universityName,
    farmName,
    marketName,
    location: location || current.location,
  }
}

function validateReportingInput(raw: unknown, current: ReportingConfig): ReportingConfig {
  if (!isRecord(raw)) throw new ProductionError('La configuración de reportes no es válida.')
  const maxBackfillWeeks = raw.maxBackfillWeeks === undefined
    ? current.maxBackfillWeeks
    : Number(raw.maxBackfillWeeks)
  const maxBackfillMonths = raw.maxBackfillMonths === undefined
    ? current.maxBackfillMonths
    : Number(raw.maxBackfillMonths)

  if (!Number.isInteger(maxBackfillWeeks) || maxBackfillWeeks < 1 || maxBackfillWeeks > 26) {
    throw new ProductionError('La ventana de recuperación semanal debe estar entre 1 y 26 semanas.')
  }
  if (!Number.isInteger(maxBackfillMonths) || maxBackfillMonths < 1 || maxBackfillMonths > 24) {
    throw new ProductionError('La ventana de recuperación mensual debe estar entre 1 y 24 meses.')
  }

  return {
    autoWeeklyEnabled: typeof raw.autoWeeklyEnabled === 'boolean'
      ? raw.autoWeeklyEnabled
      : current.autoWeeklyEnabled,
    autoMonthlyEnabled: typeof raw.autoMonthlyEnabled === 'boolean'
      ? raw.autoMonthlyEnabled
      : current.autoMonthlyEnabled,
    maxBackfillWeeks,
    maxBackfillMonths,
    includeEmptyAutoPeriods: typeof raw.includeEmptyAutoPeriods === 'boolean'
      ? raw.includeEmptyAutoPeriods
      : current.includeEmptyAutoPeriods,
    timezone: 'America/Guayaquil',
  }
}
