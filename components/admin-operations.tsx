'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import useSWR from 'swr'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Search,
  ShieldAlert,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react'
import { formatDate, formatTimestampDate, productionFetch } from '@/lib/production-client'
import { receiptCode, units, usd } from '@/lib/market-data'
import type { ShipmentReportDto } from '@/lib/shipment-report-types'
import { MarketError, marketUi } from '@/components/market-ui'
import { ReceiptPhotoModal } from '@/components/receipt-photo-field'
import { ShipmentReportModal } from '@/components/shipment-report-modal'

type ShipmentMonitorRow = {
  id: string
  code: string
  date: string
  status: string
  statusLabel: string
  createdBy?: string | null
  notes: string | null
  hasNoteImage?: boolean
  noteImageName?: string | null
  noteImageUrl?: string | null
  estimatedTotalUsd?: number
  receiptCount?: number
  receptions?: {
    id: string
    receiptNumber: number
    receivedAt: string
    receivedBy: string | null
    notes: string | null
    closesWithDifferences: boolean
  }[]
  reports?: ShipmentReportDto[]
  dispatchReport?: ShipmentReportDto | null
  discrepancyReports?: ShipmentReportDto[]
  unreadDiscrepancyCount?: number
  items: {
    id: string
    crop: string
    variety: string | null
    area?: string | null
    unit: string
    sent: number
    received: number
    difference: number
    estimatedUnitPrice?: number | null
    estimatedTotalAmount?: number | null
    notes?: string | null
  }[]
}

type OperationsResponse = {
  pendingShipments: ShipmentMonitorRow[]
  differenceShipments: ShipmentMonitorRow[]
  shipmentReports: ShipmentReportDto[]
  unreadDiscrepancyCount: number
  cancelledShipments: { id: string; code: string; date: string; notes: string | null; createdBy: string | null; updatedAt: string }[]
  cancelledSales: { id: string; date: string; cancelledAt: string | null; receiptNumber: number; crop: string; unit: string; quantity: number; totalUsd: number; createdBy: string | null }[]
  trashEntries: { id: string; entityType: string; entityId: string; groupId: string; deletedBy: string | null; deletedAt: string; purgeAt: string }[]
  integrityChecks: { id: string; severity: 'ok' | 'warning' | 'error'; title: string; description: string; count: number; samples: string[] }[]
}

const tabs = [
  { id: 'integridad', label: 'Integridad' },
  { id: 'informes', label: 'Informes de despachos y faltantes' },
  { id: 'pendientes', label: 'Despachos pendientes / parciales' },
  { id: 'diferencias', label: 'Cerrados con diferencias' },
  { id: 'anulaciones', label: 'Operaciones anuladas' },
  { id: 'papelera', label: 'Papelera recuperable' },
] as const

const ecDateTime = new Intl.DateTimeFormat('es-EC', {
  timeZone: 'America/Guayaquil',
  dateStyle: 'short',
  timeStyle: 'short',
})

function fmtDateTime(iso: string | null | undefined) {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : ecDateTime.format(d)
}

function AdminShipmentCard({
  shipment,
  mode,
  onOpenReport,
  onViewPhoto,
}: {
  shipment: ShipmentMonitorRow
  mode: 'pending' | 'differences'
  onOpenReport: (shipmentId: string, reportId?: string | null) => void
  onViewPhoto: (photo: { url: string; title: string; fileName?: string | null; heading?: string }) => void
}) {
  const isDiff = mode === 'differences'
  const dispatchReport = shipment.dispatchReport ?? null
  const discrepancyReports = shipment.discrepancyReports ?? []
  const unreadCount = shipment.unreadDiscrepancyCount ?? 0
  const primaryReportId =
    discrepancyReports.find((r) => !r.acknowledgedAt)?.id ??
    discrepancyReports[0]?.id ??
    dispatchReport?.id ??
    null
  const primaryPdf = discrepancyReports[0]?.pdfUrl ?? dispatchReport?.pdfUrl ?? null

  return (
    <article className="rounded-xl border border-border bg-background/60 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">
              {shipment.code} · {formatDate(shipment.date)}
            </p>
            {shipment.estimatedTotalUsd != null && shipment.estimatedTotalUsd > 0 && (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
                Est. {usd(shipment.estimatedTotalUsd)}
              </span>
            )}
          </div>
          {shipment.createdBy && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              Registrado por: {shipment.createdBy === 'admin' ? 'Administración' : 'Producción agrícola (Lodana)'}
              {(shipment.receptions?.length ?? 0) > 0 && (
                <> · {shipment.receptions!.map((r) => receiptCode(r.receiptNumber)).join(', ')}</>
              )}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              isDiff
                ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-200'
                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200'
            }`}
          >
            {shipment.statusLabel}
          </span>
        </div>
      </div>

      {shipment.notes && (
        <div className="mt-3 rounded-xl border border-border/70 bg-muted/35 px-3 py-2 text-xs">
          <span className="font-semibold text-foreground">Descripción del envío (Lodana): </span>
          <span className="break-words text-muted-foreground">{shipment.notes}</span>
        </div>
      )}

      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border text-left text-muted-foreground">
              <th className="py-1.5 pr-3">Producto</th>
              <th className="py-1.5 px-3 text-right">Enviado</th>
              <th className="py-1.5 px-3 text-right">Recibido</th>
              <th className="py-1.5 px-3 text-right">{isDiff ? 'Diferencia' : 'Pendiente'}</th>
              <th className="py-1.5 pl-3 text-right">Total est.</th>
            </tr>
          </thead>
          <tbody>
            {shipment.items.map((item) => (
              <tr key={item.id} className="border-b border-border/50">
                <td className="py-1.5 pr-3">
                  <span className="font-medium">
                    {item.crop}
                    {item.variety ? ` · ${item.variety}` : ''}
                  </span>
                  {item.area && (
                    <span className="block text-[11px] text-muted-foreground">{item.area}</span>
                  )}
                  {item.notes && (
                    <span className="block break-words text-[11px] text-muted-foreground">
                      Nota: {item.notes}
                    </span>
                  )}
                </td>
                <td className="py-1.5 px-3 text-right tabular-nums">
                  {units(item.sent)} {item.unit}
                </td>
                <td className="py-1.5 px-3 text-right tabular-nums">
                  {units(item.received)} {item.unit}
                </td>
                <td
                  className={`py-1.5 px-3 text-right font-semibold tabular-nums ${
                    isDiff && item.difference > 0 ? 'text-red-700 dark:text-red-300' : ''
                  }`}
                >
                  {units(item.difference)} {item.unit}
                </td>
                <td className="py-1.5 pl-3 text-right tabular-nums text-muted-foreground">
                  {item.estimatedTotalAmount != null ? usd(item.estimatedTotalAmount) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {(shipment.receptions?.length ?? 0) > 0 && (
        <div className="mt-3 grid gap-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Recepciones registradas en Agro Market
          </p>
          {shipment.receptions!.map((rec) => (
            <div
              key={rec.id}
              className="rounded-lg border border-border/60 bg-muted/25 px-3 py-2 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  {receiptCode(rec.receiptNumber)} · {fmtDateTime(rec.receivedAt)}
                </span>
                {rec.closesWithDifferences && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
                    Cerró con diferencias
                  </span>
                )}
              </div>
              {rec.notes && (
                <p className="mt-1 break-words text-muted-foreground">
                  <strong className="text-foreground">Observación:</strong> {rec.notes}
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      {discrepancyReports.length > 0 && (
        <div className="mt-3 grid gap-2">
          {discrepancyReports.map((rep) => (
            <div
              key={rep.id}
              className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50/80 p-3 text-xs dark:border-amber-800 dark:bg-amber-950/30"
            >
              <div className="min-w-0 flex-1 grid gap-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 font-bold text-amber-950 dark:text-amber-100">
                    <AlertTriangle className="size-3.5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden />
                    {rep.reportCode} · Informe de faltantes (Agro Market → Lodana)
                  </span>
                  {rep.acknowledgedAt ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">
                      <CheckCircle2 className="size-3" aria-hidden />
                      Revisado por Lodana
                    </span>
                  ) : (
                    <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-900 dark:bg-red-950/60 dark:text-red-200">
                      Sin revisar en Lodana
                    </span>
                  )}
                  {rep.hasEvidenceImage && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-background/90 px-2 py-0.5 text-[11px] font-semibold text-foreground">
                      <ImageIcon className="size-3" aria-hidden />
                      Con foto de evidencia
                    </span>
                  )}
                </div>
                {rep.payload.discrepancyReason && (
                  <p className="text-amber-950 dark:text-amber-100">
                    <strong>Motivo:</strong> {rep.payload.discrepancyReason}
                  </p>
                )}
                {rep.payload.reportNotes && (
                  <p className="break-words text-muted-foreground">
                    <strong className="text-foreground">Descripción:</strong> {rep.payload.reportNotes}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onOpenReport(shipment.id, rep.id)}
                  className={marketUi.button}
                >
                  <FileText className="size-3.5" aria-hidden />
                  Ver informe
                </button>
                <a href={rep.pdfUrl} download className={marketUi.button}>
                  <Download className="size-3.5" aria-hidden />
                  PDF
                </a>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-border/70 pt-3">
        {shipment.hasNoteImage && shipment.noteImageUrl && (
          <button
            type="button"
            onClick={() =>
              onViewPhoto({
                url: shipment.noteImageUrl!,
                title: `${shipment.code} · ${formatDate(shipment.date)}`,
                fileName: shipment.noteImageName,
                heading: 'Foto del envío enviada desde Lodana',
              })
            }
            className={marketUi.button}
          >
            <ImageIcon className="size-4" aria-hidden />
            Ver foto del envío
          </button>
        )}
        <button
          type="button"
          onClick={() => onOpenReport(shipment.id, primaryReportId)}
          className={marketUi.button}
        >
          <FileText className="size-4 text-[#2c6048] dark:text-[#a8d5b3]" aria-hidden />
          {discrepancyReports.length > 0
            ? `Ver informes (${(dispatchReport ? 1 : 0) + discrepancyReports.length}${unreadCount > 0 ? ` · ${unreadCount} sin revisar` : ''})`
            : 'Ver informe de despacho'}
        </button>
        {dispatchReport?.pdfUrl ? (
          <a href={dispatchReport.pdfUrl} download className={marketUi.button}>
            <Download className="size-4" aria-hidden />
            Descargar PDF envío
          </a>
        ) : primaryPdf ? (
          <a href={primaryPdf} download className={marketUi.button}>
            <Download className="size-4" aria-hidden />
            Descargar PDF
          </a>
        ) : null}
      </div>
    </article>
  )
}

export function AdminOperationsPanel() {
  const { data, error, isLoading, mutate } = useSWR<OperationsResponse>('/api/admin/operations', productionFetch)
  const [tab, setTab] = useState<(typeof tabs)[number]['id']>('integridad')
  const [reportFilter, setReportFilter] = useState<'all' | 'DISPATCH' | 'DISCREPANCY' | 'unread'>('all')
  const [reportQuery, setReportQuery] = useState('')
  const [reportModal, setReportModal] = useState<{ shipmentId: string; reportId?: string | null } | null>(null)
  const [viewingPhoto, setViewingPhoto] = useState<{
    url: string
    title: string
    fileName?: string | null
    heading?: string
  } | null>(null)

  const filteredReports = useMemo(() => {
    const list = data?.shipmentReports ?? []
    const needle = reportQuery.trim().toLowerCase()
    return list.filter((rep) => {
      if (reportFilter === 'DISPATCH' && rep.kind !== 'DISPATCH') return false
      if (reportFilter === 'DISCREPANCY' && rep.kind !== 'DISCREPANCY') return false
      if (reportFilter === 'unread' && (rep.kind !== 'DISCREPANCY' || rep.acknowledgedAt !== null)) return false
      if (!needle) return true
      const haystack = [
        rep.reportCode,
        rep.title,
        rep.summary,
        rep.notes,
        rep.payload.shipmentCode,
        rep.payload.discrepancyReason,
        rep.payload.reportNotes,
        rep.payload.shipmentNotes,
        ...rep.payload.lines.map((l) => l.cropName),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return haystack.includes(needle)
    })
  }, [data?.shipmentReports, reportFilter, reportQuery])

  if (error) return <MarketError message={error.message} retry={() => mutate()} />
  if (isLoading || !data) {
    return <div className={`${marketUi.panel} p-6 text-sm text-muted-foreground`}>Analizando operaciones e integridad del sistema…</div>
  }

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={tab === item.id ? marketUi.primary : marketUi.button}
            >
              {item.label}
              {item.id === 'informes' && data.unreadDiscrepancyCount > 0 && (
                <span className="ml-1 rounded-full bg-amber-200 px-1.5 py-0.5 text-[11px] font-bold text-amber-950">
                  {data.unreadDiscrepancyCount}
                </span>
              )}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => mutate()} className={marketUi.button}>
          Actualizar verificación
        </button>
      </div>

      {tab === 'integridad' && (
        <section className="grid gap-4 md:grid-cols-2">
          {data.integrityChecks.map((check) => {
            const Icon = check.severity === 'error' ? XCircle : check.severity === 'warning' ? AlertTriangle : CheckCircle2
            const badgeClass =
              check.severity === 'error'
                ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-200'
                : check.severity === 'warning'
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200'
                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
            return (
              <article key={check.id} className={`${marketUi.panel} p-5`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Icon className={`size-5 shrink-0 ${check.severity === 'error' ? 'text-red-600' : check.severity === 'warning' ? 'text-amber-600' : 'text-emerald-600'}`} />
                    <h3 className="text-sm font-semibold">{check.title}</h3>
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeClass}`}>
                    {check.count === 0 ? 'Correcto' : `${check.count} hallazgo(s)`}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-5 text-muted-foreground">{check.description}</p>
                {check.samples.length > 0 && (
                  <ul className="mt-3 grid gap-1 rounded-xl bg-muted/40 p-3 text-xs">
                    {check.samples.map((sample) => (
                      <li key={sample} className="font-mono">{sample}</li>
                    ))}
                  </ul>
                )}
              </article>
            )
          })}
        </section>
      )}

      {tab === 'informes' && (
        <section className={marketUi.panel}>
          <div className={`${marketUi.header} flex flex-wrap items-center justify-between gap-3`}>
            <div className="flex items-center gap-2">
              <FileText className="size-4 text-[#2c6048] dark:text-[#a8d5b3]" />
              <h3 className="text-base font-semibold">
                Informes de despachos y entregas incompletas ({filteredReports.length})
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ['all', 'Todos'],
                  ['DISPATCH', 'Despachos (Lodana → Agro)'],
                  ['DISCREPANCY', 'Faltantes (Agro → Lodana)'],
                  ['unread', `Sin revisar (${data.unreadDiscrepancyCount})`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setReportFilter(id)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    reportFilter === id
                      ? 'border-[#2c6048] bg-[#2c6048] text-white'
                      : 'border-border bg-background text-muted-foreground hover:bg-muted'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 p-4">
            <div className="relative max-w-md">
              <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" aria-hidden />
              <input
                type="search"
                value={reportQuery}
                onChange={(e) => setReportQuery(e.target.value)}
                placeholder="Buscar por código, envío, producto o motivo…"
                className={`${marketUi.input} pl-9`}
              />
            </div>

            {filteredReports.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No hay informes que coincidan con los filtros seleccionados.
              </p>
            ) : (
              <div className="grid gap-3">
                {filteredReports.map((rep) => {
                  const isDiff = rep.kind === 'DISCREPANCY'
                  return (
                    <article
                      key={rep.id}
                      className={`rounded-xl border p-4 ${
                        isDiff
                          ? 'border-amber-300 bg-amber-50/45 dark:border-amber-800 dark:bg-amber-950/20'
                          : 'border-border bg-background/60'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 grid gap-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                isDiff
                                  ? 'bg-amber-200 text-amber-950 dark:bg-amber-900/70 dark:text-amber-100'
                                  : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200'
                              }`}
                            >
                              {isDiff ? (
                                <AlertTriangle className="size-3" aria-hidden />
                              ) : (
                                <Truck className="size-3" aria-hidden />
                              )}
                              {rep.reportCode} · {isDiff ? 'Faltantes (Agro Market → Lodana)' : 'Despacho (Lodana → Agro Market)'}
                            </span>
                            <span className="text-xs font-semibold text-foreground">
                              Envío {rep.payload.shipmentCode} · {formatDate(rep.payload.shipmentDate)}
                            </span>
                            {rep.payload.receiptCode && (
                              <span className="font-mono text-xs text-muted-foreground">
                                {rep.payload.receiptCode}
                              </span>
                            )}
                            {isDiff && (
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  rep.acknowledgedAt
                                    ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200'
                                    : 'bg-red-100 text-red-900 dark:bg-red-950/60 dark:text-red-200'
                                }`}
                              >
                                {rep.acknowledgedAt
                                  ? `Revisado (${fmtDateTime(rep.acknowledgedAt)})`
                                  : 'Pendiente de revisión en Lodana'}
                              </span>
                            )}
                            {rep.hasEvidenceImage && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-semibold">
                                <ImageIcon className="size-3" aria-hidden />
                                Foto adjunta
                              </span>
                            )}
                          </div>

                          {rep.summary && (
                            <p className="text-xs font-medium text-foreground">{rep.summary}</p>
                          )}

                          {(rep.payload.discrepancyReason || rep.payload.reportNotes || rep.payload.shipmentNotes) && (
                            <div className="mt-1 grid gap-0.5 rounded-lg border border-border/60 bg-background/80 px-3 py-2 text-xs">
                              {rep.payload.discrepancyReason && (
                                <p>
                                  <strong>Motivo:</strong> {rep.payload.discrepancyReason}
                                </p>
                              )}
                              {rep.payload.reportNotes && (
                                <p className="break-words text-muted-foreground">
                                  <strong className="text-foreground">Descripción / Observaciones:</strong>{' '}
                                  {rep.payload.reportNotes}
                                </p>
                              )}
                              {!isDiff && rep.payload.shipmentNotes && !rep.payload.reportNotes && (
                                <p className="break-words text-muted-foreground">
                                  <strong className="text-foreground">Descripción del envío:</strong>{' '}
                                  {rep.payload.shipmentNotes}
                                </p>
                              )}
                            </div>
                          )}

                          <p className="text-[11px] text-muted-foreground">
                            Emitido el {fmtDateTime(rep.createdAt)} · Productos:{' '}
                            {rep.payload.lines.map((l) => `${l.cropName} (${l.quantitySent} ${l.unitName})`).join(', ')}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setReportModal({ shipmentId: rep.shipmentId, reportId: rep.id })}
                            className={marketUi.button}
                          >
                            <FileText className="size-4" aria-hidden />
                            Ver informe
                          </button>
                          <a href={rep.pdfUrl} download className={marketUi.button}>
                            <Download className="size-4" aria-hidden />
                            Descargar PDF
                          </a>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {tab === 'pendientes' && (
        <section className={marketUi.panel}>
          <div className={`${marketUi.header} flex flex-wrap items-center justify-between gap-2`}>
            <div className="flex items-center gap-2">
              <Truck className="size-4 text-[#2c6048] dark:text-[#a8d5b3]" />
              <h3 className="text-base font-semibold">Despachos en tránsito o con recepción parcial ({data.pendingShipments.length})</h3>
            </div>
            <Link href="/agro-market?seccion=recepciones" className="inline-flex items-center gap-1 text-xs font-semibold text-[#2c6048] hover:underline dark:text-[#a8d5b3]">
              Ir a Recepciones <ExternalLink className="size-3.5" />
            </Link>
          </div>
          <div className="p-4">
            {data.pendingShipments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No existen despachos pendientes ni parciales.</p>
            ) : (
              <div className="grid gap-3">
                {data.pendingShipments.map((s) => (
                  <AdminShipmentCard
                    key={s.id}
                    shipment={s}
                    mode="pending"
                    onOpenReport={(shipmentId, reportId) => setReportModal({ shipmentId, reportId })}
                    onViewPhoto={setViewingPhoto}
                  />
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {tab === 'diferencias' && (
        <section className={marketUi.panel}>
          <div className={marketUi.header}>
            <div className="flex items-center gap-2">
              <ShieldAlert className="size-4 text-[#2c6048] dark:text-[#a8d5b3]" />
              <h3 className="text-base font-semibold">Despachos cerrados con diferencias ({data.differenceShipments.length})</h3>
            </div>
          </div>
          <div className="p-4">
            {data.differenceShipments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No se registran despachos cerrados con diferencias.</p>
            ) : (
              <div className="grid gap-3">
                {data.differenceShipments.map((s) => (
                  <AdminShipmentCard
                    key={s.id}
                    shipment={s}
                    mode="differences"
                    onOpenReport={(shipmentId, reportId) => setReportModal({ shipmentId, reportId })}
                    onViewPhoto={setViewingPhoto}
                  />
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {tab === 'anulaciones' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <section className={marketUi.panel}>
            <div className={marketUi.header}>
              <h3 className="text-base font-semibold">Despachos cancelados ({data.cancelledShipments.length})</h3>
            </div>
            <div className="overflow-x-auto p-4">
              {data.cancelledShipments.length === 0 ? (
                <p className="text-sm text-muted-foreground">Sin despachos cancelados.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className={marketUi.tableHead}>
                      <th className="px-3 py-2">Código</th>
                      <th className="px-3 py-2">Fecha</th>
                      <th className="px-3 py-2">Observación</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.cancelledShipments.map((s) => (
                      <tr key={s.id} className={marketUi.row}>
                        <td className="px-3 py-2 font-medium">{s.code}</td>
                        <td className="px-3 py-2 text-xs">{formatDate(s.date)}</td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">{s.notes ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>

          <section className={marketUi.panel}>
            <div className={marketUi.header}>
              <h3 className="text-base font-semibold">Ventas anuladas en Agro Market ({data.cancelledSales.length})</h3>
            </div>
            <div className="overflow-x-auto p-4">
              {data.cancelledSales.length === 0 ? (
                <p className="text-sm text-muted-foreground">Sin ventas anuladas.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className={marketUi.tableHead}>
                      <th className="px-3 py-2">Fecha</th>
                      <th className="px-3 py-2">Recibo</th>
                      <th className="px-3 py-2">Producto</th>
                      <th className="px-3 py-2 text-right">Cantidad</th>
                      <th className="px-3 py-2 text-right">Monto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.cancelledSales.map((s) => (
                      <tr key={s.id} className={marketUi.row}>
                        <td className="px-3 py-2 text-xs">{formatDate(s.date)}</td>
                        <td className="px-3 py-2 font-mono text-xs">{receiptCode(s.receiptNumber)}</td>
                        <td className="px-3 py-2">{s.crop}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{units(s.quantity)} {s.unit}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{usd(s.totalUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </div>
      )}

      {tab === 'papelera' && (
        <section className={marketUi.panel}>
          <div className={`${marketUi.header} flex flex-wrap items-center justify-between gap-2`}>
            <div className="flex items-center gap-2">
              <Trash2 className="size-4 text-[#2c6048] dark:text-[#a8d5b3]" />
              <h3 className="text-base font-semibold">Registros recuperables en papelera ({data.trashEntries.length})</h3>
            </div>
            <Link href="/lodana?seccion=papelera" className="inline-flex items-center gap-1 text-xs font-semibold text-[#2c6048] hover:underline dark:text-[#a8d5b3]">
              Gestionar restauración en Producción <ExternalLink className="size-3.5" />
            </Link>
          </div>
          <div className="overflow-x-auto p-4">
            {data.trashEntries.length === 0 ? (
              <p className="text-sm text-muted-foreground">La papelera no contiene registros pendientes de purga.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className={marketUi.tableHead}>
                    <th className="px-3 py-2">Tipo de entidad</th>
                    <th className="px-3 py-2">ID registro</th>
                    <th className="px-3 py-2">Eliminado por</th>
                    <th className="px-3 py-2">Eliminado</th>
                    <th className="px-3 py-2">Expira</th>
                  </tr>
                </thead>
                <tbody>
                  {data.trashEntries.map((row) => (
                    <tr key={row.id} className={marketUi.row}>
                      <td className="px-3 py-2 font-medium">{row.entityType}</td>
                      <td className="px-3 py-2 font-mono text-xs">{row.entityId}</td>
                      <td className="px-3 py-2 text-xs">{row.deletedBy ?? '—'}</td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">{formatTimestampDate(row.deletedAt)}</td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">{formatTimestampDate(row.purgeAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      <ShipmentReportModal
        shipmentId={reportModal?.shipmentId ?? null}
        initialReportId={reportModal?.reportId}
        canAcknowledge
        onClose={() => setReportModal(null)}
        onAcknowledged={() => void mutate()}
      />
      <ReceiptPhotoModal receipt={viewingPhoto} onClose={() => setViewingPhoto(null)} />
    </div>
  )
}
