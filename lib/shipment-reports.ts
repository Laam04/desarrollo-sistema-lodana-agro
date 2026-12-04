import { Prisma } from '@prisma/client'
import { runSerializable } from '@/lib/prisma'
import { buildReportPdf } from '@/lib/pdf-builder'
import { ProductionError } from '@/lib/production-api'
import { shipmentStatusLabels } from '@/lib/shipment-status'
import { getInstitutionConfig } from '@/lib/system-config'
import type { ReportPayload, ReportTable } from '@/lib/report-generator'
import type {
  ShipmentReportDto,
  ShipmentReportKind,
  ShipmentReportLine,
  ShipmentReportPayload,
  ShipmentReportUnitTotal,
} from '@/lib/shipment-report-types'

export type {
  ShipmentReportDto,
  ShipmentReportKind,
  ShipmentReportLine,
  ShipmentReportPayload,
  ShipmentReportUnitTotal,
}

const shipmentReportShipmentInclude = {
  items: {
    where: { deletedAt: null },
    orderBy: { id: 'asc' },
    include: {
      crop: { select: { id: true, name: true } },
      variety: { select: { name: true } },
      productionArea: { select: { name: true } },
      unit: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.ShipmentInclude

export function shipmentReportCode(kind: string, reportNumber: number): string {
  const prefix = kind === 'DISCREPANCY' ? 'INF-DIF' : 'INF-ENV'
  return `${prefix}-${String(reportNumber).padStart(4, '0')}`
}

function toDec(value: Prisma.Decimal.Value | null | undefined): Prisma.Decimal {
  if (value === null || value === undefined) return new Prisma.Decimal(0)
  return value instanceof Prisma.Decimal ? value : new Prisma.Decimal(value)
}

function fmt2(value: Prisma.Decimal): string {
  return value.toDecimalPlaces(2).toFixed(2)
}

function fmtUsd(value: string | number | Prisma.Decimal | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  return new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n)
}

function fmtDateIso(iso: string): string {
  const day = iso.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return iso
  const [y, m, d] = day.split('-')
  return `${d}/${m}/${y}`
}

export function buildDispatchPayload(shipment: {
  id: string
  code: string
  date: Date
  status: string
  notes: string | null
  noteImageName?: string | null
  items: {
    id: string
    quantity: Prisma.Decimal
    estimatedUnitPrice: Prisma.Decimal | null
    estimatedTotalAmount: Prisma.Decimal | null
    notes: string | null
    crop: { name: string }
    variety: { name: string } | null
    productionArea: { name: string } | null
    unit: { name: string }
  }[]
}): ShipmentReportPayload {
  const byUnit = new Map<string, Prisma.Decimal>()
  let estimatedTotalUsd = new Prisma.Decimal(0)

  const lines: ShipmentReportLine[] = shipment.items.map((item) => {
    const qty = toDec(item.quantity)
    const unitPrice = item.estimatedUnitPrice ? toDec(item.estimatedUnitPrice) : null
    const lineTotal = item.estimatedTotalAmount
      ? toDec(item.estimatedTotalAmount)
      : unitPrice
        ? qty.mul(unitPrice).toDecimalPlaces(2)
        : null
    if (lineTotal) estimatedTotalUsd = estimatedTotalUsd.plus(lineTotal)
    byUnit.set(item.unit.name, (byUnit.get(item.unit.name) ?? new Prisma.Decimal(0)).plus(qty))

    return {
      shipmentItemId: item.id,
      cropName: item.crop.name,
      varietyName: item.variety?.name ?? null,
      areaName: item.productionArea?.name ?? null,
      unitName: item.unit.name,
      quantitySent: fmt2(qty),
      estimatedUnitPrice: unitPrice ? fmt2(unitPrice) : null,
      estimatedTotalAmount: lineTotal ? fmt2(lineTotal) : null,
      notes: item.notes ?? null,
    }
  })

  const unitTotals: ShipmentReportUnitTotal[] = [...byUnit.entries()].map(([unitName, qty]) => ({
    unitName,
    quantitySent: fmt2(qty),
  }))

  return {
    version: 1,
    kind: 'DISPATCH',
    shipmentId: shipment.id,
    shipmentCode: shipment.code,
    shipmentDate: shipment.date.toISOString().slice(0, 10),
    shipmentStatus: shipment.status,
    shipmentStatusLabel: shipmentStatusLabels[shipment.status] ?? shipment.status,
    origin: 'Finca Experimental Lodana',
    destination: 'Agro Market',
    receiptNumber: null,
    receiptCode: null,
    closedWithDifferences: false,
    hasNoteImage: Boolean(shipment.noteImageName),
    shipmentNotes: shipment.notes ?? null,
    reportNotes: shipment.notes ?? null,
    discrepancyReason: null,
    lines,
    unitTotals,
    totalItemsCount: lines.length,
    affectedItemsCount: 0,
    estimatedTotalUsd: fmt2(estimatedTotalUsd),
    missingEstimatedTotalUsd: null,
    generatedAt: new Date().toISOString(),
  }
}

export function buildDispatchSummary(payload: ShipmentReportPayload): string {
  const unitsSummary = payload.unitTotals.map((u) => `${u.quantitySent} ${u.unitName}`).join(', ')
  return `${payload.totalItemsCount} producto(s) enviados (${unitsSummary || '0'}) · Valor estimado ${fmtUsd(payload.estimatedTotalUsd)}`
}

export const shipmentReportSelect = {
  id: true,
  reportNumber: true,
  shipmentId: true,
  receptionId: true,
  kind: true,
  title: true,
  summary: true,
  notes: true,
  evidenceImageName: true,
  payloadJson: true,
  createdBy: true,
  acknowledgedAt: true,
  acknowledgedBy: true,
  createdAt: true,
  updatedAt: true,
  shipment: { select: { id: true, code: true, date: true, status: true, noteImageName: true } },
} satisfies Prisma.ShipmentReportSelect

export function serializeShipmentReport(row: {
  id: string
  reportNumber: number
  shipmentId: string
  receptionId: string | null
  kind: string
  title: string
  summary: string | null
  notes: string | null
  evidenceImageName?: string | null
  payloadJson: Prisma.JsonValue
  createdBy: string
  acknowledgedAt: Date | null
  acknowledgedBy: string | null
  createdAt: Date
  updatedAt: Date
  shipment?: { id: string; code: string; date: Date; status: string; noteImageName?: string | null }
}): ShipmentReportDto {
  const kind: ShipmentReportKind = row.kind === 'DISCREPANCY' ? 'DISCREPANCY' : 'DISPATCH'
  const payload = row.payloadJson as unknown as ShipmentReportPayload
  const effectiveImageName =
    row.evidenceImageName ?? (kind === 'DISPATCH' ? row.shipment?.noteImageName ?? null : null)
  const hasEvidenceImage = Boolean(effectiveImageName)
  return {
    id: row.id,
    reportNumber: row.reportNumber,
    reportCode: shipmentReportCode(kind, row.reportNumber),
    shipmentId: row.shipmentId,
    receptionId: row.receptionId,
    kind,
    title: row.title,
    summary: row.summary,
    notes: row.notes,
    payload: kind === 'DISPATCH'
      ? { ...payload, shipmentStatusLabel: shipmentStatusLabels[payload.shipmentStatus] ?? payload.shipmentStatusLabel }
      : payload,
    createdBy: row.createdBy,
    acknowledgedAt: row.acknowledgedAt ? row.acknowledgedAt.toISOString() : null,
    acknowledgedBy: row.acknowledgedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    pdfUrl: `/api/shipment-reports/${row.id}/export`,
    hasEvidenceImage,
    evidenceImageName: effectiveImageName,
    evidenceImageUrl: hasEvidenceImage
      ? `/api/shipment-reports/${row.id}/photo?v=${row.updatedAt.getTime()}`
      : null,
    ...(row.shipment
      ? {
          shipment: {
            id: row.shipment.id,
            code: row.shipment.code,
            date: row.shipment.date.toISOString().slice(0, 10),
            status: row.shipment.status,
          },
        }
      : {}),
  }
}

export async function upsertDispatchReport(
  tx: Prisma.TransactionClient,
  shipment: Parameters<typeof buildDispatchPayload>[0],
  actor: string,
) {
  const payload = buildDispatchPayload(shipment)
  const title = `Informe de despacho ${shipment.code}`
  const summary = buildDispatchSummary(payload)

  const existing = await tx.shipmentReport.findFirst({
    where: { shipmentId: shipment.id, kind: 'DISPATCH' },
    orderBy: { createdAt: 'desc' },
  })

  if (existing) {
    return tx.shipmentReport.update({
      where: { id: existing.id },
      data: {
        title,
        summary,
        notes: shipment.notes,
        payloadJson: payload as unknown as Prisma.InputJsonValue,
      },
    })
  }

  return tx.shipmentReport.create({
    data: {
      shipmentId: shipment.id,
      kind: 'DISPATCH',
      title,
      summary,
      notes: shipment.notes,
      payloadJson: payload as unknown as Prisma.InputJsonValue,
      createdBy: actor,
    },
  })
}

export async function ensureDispatchReportForShipment(shipmentId: string, actor: string) {
  return runSerializable(async (tx) => {
    const existing = await tx.shipmentReport.findFirst({
      where: { shipmentId, kind: 'DISPATCH', shipment: { deletedAt: null } },
      select: shipmentReportSelect,
    })
    if (existing) return existing

    const shipment = await tx.shipment.findFirst({
      where: { id: shipmentId, deletedAt: null },
      include: shipmentReportShipmentInclude,
    })
    if (!shipment) throw new ProductionError('Envío no encontrado.', 404)

    const created = await upsertDispatchReport(tx, shipment, actor)
    return tx.shipmentReport.findUniqueOrThrow({
      where: { id: created.id },
      select: shipmentReportSelect,
    })
  })
}

export async function buildShipmentReportPdfBuffer(report: ShipmentReportDto): Promise<Buffer> {
  const institution = await getInstitutionConfig()
  const p = report.payload
  const isDiscrepancy = report.kind === 'DISCREPANCY'

  const tables: ReportTable[] = []

  if (isDiscrepancy) {
    tables.push({
      title: 'Comparativo de entrega por producto (Enviado vs Recibido)',
      subtitle: `Envío ${p.shipmentCode}${p.receiptCode ? ` · Recibo ${p.receiptCode}` : ''} · Estado: ${p.shipmentStatusLabel}`,
      columns: [
        { key: 'product', label: 'Producto / Variedad / Zona' },
        { key: 'unit', label: 'Unidad' },
        { key: 'sent', label: 'Enviado', align: 'right' },
        { key: 'received', label: 'Recibido', align: 'right' },
        { key: 'missing', label: 'Faltante', align: 'right' },
        { key: 'missingUsd', label: 'Valor faltante', align: 'right' },
      ],
      rows: p.lines.map((line) => ({
        product: [line.cropName, line.varietyName, line.areaName].filter(Boolean).join(' · '),
        unit: line.unitName,
        sent: line.quantitySent,
        received: line.quantityReceived ?? '0.00',
        missing: line.quantityMissing ?? '0.00',
        missingUsd: fmtUsd(line.missingEstimatedAmount),
      })),
    })

    tables.push({
      title: 'Totales consolidados por unidad de medida',
      columns: [
        { key: 'unit', label: 'Unidad' },
        { key: 'sent', label: 'Total enviado', align: 'right' },
        { key: 'received', label: 'Total recibido', align: 'right' },
        { key: 'missing', label: 'Total faltante', align: 'right' },
      ],
      rows: p.unitTotals.map((u) => ({
        unit: u.unitName,
        sent: u.quantitySent,
        received: u.quantityReceived ?? '0.00',
        missing: u.quantityMissing ?? '0.00',
      })),
    })
  } else {
    tables.push({
      title: 'Detalle de productos despachados hacia Agro Market',
      subtitle: `Guía de despacho ${p.shipmentCode} · Fecha de envío: ${fmtDateIso(p.shipmentDate)}`,
      columns: [
        { key: 'product', label: 'Producto / Variedad / Zona' },
        { key: 'unit', label: 'Unidad' },
        { key: 'qty', label: 'Cantidad', align: 'right' },
        { key: 'price', label: 'Precio unit. est.', align: 'right' },
        { key: 'total', label: 'Total estimado', align: 'right' },
      ],
      rows: p.lines.map((line) => ({
        product: [line.cropName, line.varietyName, line.areaName].filter(Boolean).join(' · '),
        unit: line.unitName,
        qty: line.quantitySent,
        price: fmtUsd(line.estimatedUnitPrice),
        total: fmtUsd(line.estimatedTotalAmount),
      })),
    })

    tables.push({
      title: 'Resumen por unidad de medida',
      columns: [
        { key: 'unit', label: 'Unidad' },
        { key: 'sent', label: 'Cantidad total enviada', align: 'right' },
      ],
      rows: p.unitTotals.map((u) => ({
        unit: u.unitName,
        sent: u.quantitySent,
      })),
    })
  }

  const observations: string[] = isDiscrepancy
    ? [
        `Informe ${report.reportCode} emitido por Agro Market hacia Finca Experimental Lodana por recepción incompleta del envío ${p.shipmentCode}.`,
        `Se detectaron diferencias en ${p.affectedItemsCount} de ${p.totalItemsCount} producto(s) enviados.`,
        ...(p.discrepancyReason ? [`Motivo reportado: ${p.discrepancyReason}`] : []),
        ...(p.reportNotes ? [`Observaciones de Agro Market: ${p.reportNotes}`] : []),
        ...(report.hasEvidenceImage
          ? ['Este informe incluye evidencia fotográfica adjunta consultable en la plataforma.']
          : []),
        ...(report.acknowledgedAt
          ? [`Revisado por Lodana el ${fmtDateIso(report.acknowledgedAt)}.`]
          : ['Estado de revisión en Lodana: Pendiente de revisión.']),
      ]
    : [
        `Informe ${report.reportCode} generado automáticamente al registrar el despacho ${p.shipmentCode} desde Finca Experimental Lodana hacia Agro Market.`,
        `Incluye ${p.totalItemsCount} línea(s) de producto por un valor estimado total de ${fmtUsd(p.estimatedTotalUsd)}.`,
        ...(p.shipmentNotes ? [`Observaciones del despacho: ${p.shipmentNotes}`] : []),
        ...(p.hasNoteImage ? ['Este despacho incluye una fotografía adjunta consultable en la plataforma.'] : []),
      ]

  const limitations: string[] = isDiscrepancy
    ? [
        'Este informe refleja las cantidades recibidas acumuladas al momento de su emisión.',
        p.closedWithDifferences
          ? 'El envío fue cerrado con diferencias por Agro Market; el saldo faltante no ingresó al inventario comercial.'
          : 'El envío permanece en recepción parcial; si llega el resto posteriormente, se emitirá un nuevo recibo.',
      ]
    : [
        'Las cantidades enviadas fueron reservadas automáticamente del inventario útil disponible de Finca Experimental Lodana.',
        'La recepción física final y posibles diferencias son confirmadas por Agro Market al recibir el despacho.',
      ]

  const reportPayload: ReportPayload = {
    version: 1,
    type: 'SHIPMENTS_RECEPTIONS',
    title: `${report.reportCode} · ${report.title}`,
    scope: isDiscrepancy ? 'Agro Market → Finca Experimental Lodana' : 'Finca Experimental Lodana → Agro Market',
    cadence: 'CUSTOM',
    period: {
      from: p.shipmentDate,
      to: p.shipmentDate,
      label: `Despacho ${p.shipmentCode} · ${fmtDateIso(p.shipmentDate)}`,
      previousFrom: null,
      previousTo: null,
      previousLabel: null,
      comparable: false,
    },
    filters: {
      cropId: null,
      cropName: p.shipmentCode,
      unitId: null,
      unitName: p.receiptCode ?? 'Todas las unidades del envío',
    },
    institution,
    generatedAt: report.createdAt,
    hasData: p.lines.length > 0,
    kpis: isDiscrepancy
      ? [
          { label: 'Código de envío', value: p.shipmentCode, detail: `Fecha ${fmtDateIso(p.shipmentDate)}` },
          { label: 'Productos con faltante', value: `${p.affectedItemsCount} de ${p.totalItemsCount}`, detail: p.receiptCode ?? 'Sin recibo asociado' },
          { label: 'Valor estimado enviado', value: fmtUsd(p.estimatedTotalUsd), detail: 'Precio de referencia de Producción' },
          { label: 'Valor estimado faltante', value: fmtUsd(p.missingEstimatedTotalUsd), detail: p.closedWithDifferences ? 'Cerrado con diferencias' : 'Recepción parcial' },
        ]
      : [
          { label: 'Código de envío', value: p.shipmentCode, detail: `Despachado el ${fmtDateIso(p.shipmentDate)}` },
          { label: 'Productos enviados', value: String(p.totalItemsCount), detail: p.unitTotals.map((u) => `${u.quantitySent} ${u.unitName}`).join(', ') },
          { label: 'Valor estimado total', value: fmtUsd(p.estimatedTotalUsd), detail: 'Precio unitario estimado de Lodana' },
          { label: 'Estado actual', value: p.shipmentStatusLabel, detail: 'Origen: Finca Lodana → Agro Market' },
        ],
    tables,
    charts: [],
    observations,
    limitations,
  }

  return buildReportPdf(reportPayload, {
    trigger: isDiscrepancy ? 'MANUAL' : 'AUTOMATIC',
    generatedAt: report.createdAt,
  })
}
