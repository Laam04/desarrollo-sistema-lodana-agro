'use client'

import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Send,
  Truck,
  X,
} from 'lucide-react'
import { ReceiptPhotoField, ReceiptPhotoModal } from '@/components/receipt-photo-field'
import { formatDate, invalidateProduction, productionFetch } from '@/lib/production-client'
import { units, usd, type MarketShipmentDetail } from '@/lib/market-data'
import {
  DISCREPANCY_REASON_PRESETS,
  type ShipmentReportDto,
} from '@/lib/shipment-report-types'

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

export function ShipmentReportModal({
  shipmentId,
  initialReportId,
  canAcknowledge = false,
  onClose,
  onAcknowledged,
}: {
  shipmentId: string | null
  initialReportId?: string | null
  canAcknowledge?: boolean
  onClose: () => void
  onAcknowledged?: (report: ShipmentReportDto) => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [activeId, setActiveId] = useState<string | null>(initialReportId ?? null)
  const [acking, setAcking] = useState(false)
  const [ackError, setAckError] = useState('')
  const [photoOpen, setPhotoOpen] = useState(false)

  const { data, error, isLoading, mutate } = useSWR<{ rows: ShipmentReportDto[] }>(
    shipmentId ? `/api/shipment-reports?shipmentId=${encodeURIComponent(shipmentId)}` : null,
    productionFetch,
  )

  const reports = data?.rows ?? []
  const selected =
    reports.find((r) => r.id === activeId) ??
    reports.find((r) => r.id === initialReportId) ??
    reports[0] ??
    null

  useEffect(() => {
    setActiveId(initialReportId ?? null)
    setAckError('')
    setPhotoOpen(false)
  }, [shipmentId, initialReportId])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!shipmentId || !dialog) return
    if (!dialog.open) dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [shipmentId])

  if (!shipmentId) return null

  async function handleAcknowledge(report: ShipmentReportDto) {
    if (acking) return
    setAcking(true)
    setAckError('')
    try {
      const updated = await productionFetch<ShipmentReportDto>(
        `/api/shipment-reports/${report.id}`,
        { method: 'PATCH' },
      )
      await mutate()
      void invalidateProduction('/api/shipment-reports', '/api/shipments', '/api/receptions')
      onAcknowledged?.(updated)
    } catch (err) {
      setAckError(err instanceof Error ? err.message : 'No se pudo marcar como revisado.')
    } finally {
      setAcking(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-label="Informes del envío"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      className="m-auto w-[calc(100%-1.5rem)] max-w-4xl bg-transparent p-0 text-foreground backdrop:bg-black/65 backdrop:backdrop-blur-sm"
    >
      <div className="flex max-h-[88vh] flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-2xl">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#e2f0e5] text-[#2c6048] dark:bg-[#1e3528] dark:text-[#a8d5b3]">
              <FileText className="size-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-base font-bold">
                {selected ? `${selected.reportCode} · ${selected.title}` : 'Informes del envío'}
              </h3>
              <p className="truncate text-xs text-muted-foreground">
                {selected
                  ? `${selected.payload.origin} → ${selected.payload.destination} · Emitido ${fmtDateTime(selected.createdAt)}`
                  : 'Cargando informes…'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {selected && (
              <>
                <a
                  href={selected.pdfUrl}
                  download
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#2c6048] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#234d39]"
                >
                  <Download className="size-3.5" aria-hidden />
                  Descargar PDF
                </a>
                <a
                  href={`${selected.pdfUrl}?inline=1`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted"
                >
                  <ExternalLink className="size-3.5" aria-hidden />
                  Abrir PDF
                </a>
              </>
            )}
            <button
              type="button"
              aria-label="Cerrar visor de informe"
              onClick={onClose}
              className="rounded-lg p-2 text-muted-foreground hover:bg-muted"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        </header>

        {reports.length > 1 && (
          <div className="flex flex-wrap gap-1.5 border-b border-border bg-muted/15 px-4 py-2.5 sm:px-5">
            {reports.map((rep) => {
              const isSelected = selected?.id === rep.id
              const isDiff = rep.kind === 'DISCREPANCY'
              return (
                <button
                  key={rep.id}
                  type="button"
                  onClick={() => setActiveId(rep.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    isSelected
                      ? isDiff
                        ? 'border-amber-600 bg-amber-100 text-amber-950 dark:border-amber-500 dark:bg-amber-950/60 dark:text-amber-100'
                        : 'border-[#2c6048] bg-[#e2f0e5] text-[#1f4834] dark:border-[#6eb58c] dark:bg-[#1e3528] dark:text-[#d5f0dc]'
                      : 'border-border bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                  }`}
                >
                  {isDiff ? (
                    <AlertTriangle className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                  ) : (
                    <Truck className="size-3.5 shrink-0 text-[#2c6048] dark:text-[#a8d5b3]" aria-hidden />
                  )}
                  <span>{rep.reportCode}</span>
                  <span className="opacity-75">
                    ({isDiff ? 'Faltantes' : 'Despacho'})
                  </span>
                  {isDiff && !rep.acknowledgedAt && (
                    <span className="size-2 rounded-full bg-red-600" aria-label="Sin revisar" />
                  )}
                </button>
              )
            })}
          </div>
        )}

        <div className="grid gap-4 overflow-y-auto p-4 sm:p-5">
          {isLoading && (
            <p role="status" className="py-10 text-center text-sm text-muted-foreground">
              Cargando informe…
            </p>
          )}
          {error && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
              {error.message || 'No se pudo cargar el informe.'}
            </div>
          )}

          {selected && (
            <>
              <div
                className={`rounded-2xl border p-4 ${
                  selected.kind === 'DISCREPANCY'
                    ? 'border-amber-300 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/25'
                    : 'border-[#c7d8ca] bg-[#f4faf5] dark:border-[#2d4537] dark:bg-[#142019]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="grid gap-1">
                    <span
                      className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        selected.kind === 'DISCREPANCY'
                          ? 'bg-amber-200 text-amber-950 dark:bg-amber-900/70 dark:text-amber-100'
                          : 'bg-[#d8ebdc] text-[#1f4834] dark:bg-[#234634] dark:text-[#d5f0dc]'
                      }`}
                    >
                      {selected.kind === 'DISCREPANCY' ? (
                        <>
                          <AlertTriangle className="size-3.5" aria-hidden />
                          Informe de recepción incompleta (Agro Market → Lodana)
                        </>
                      ) : (
                        <>
                          <Truck className="size-3.5" aria-hidden />
                          Informe oficial de despacho (Lodana → Agro Market)
                        </>
                      )}
                    </span>
                    <p className="text-sm font-semibold">
                      Envío {selected.payload.shipmentCode} · Despachado el{' '}
                      {formatDate(selected.payload.shipmentDate)}
                      {selected.payload.receiptCode ? ` · Recibo ${selected.payload.receiptCode}` : ''}
                    </p>
                    {selected.summary && (
                      <p className="text-xs text-muted-foreground">{selected.summary}</p>
                    )}
                  </div>

                  {selected.kind === 'DISCREPANCY' && (
                    <div className="flex flex-col items-end gap-1.5">
                      {selected.acknowledgedAt ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">
                          <CheckCircle2 className="size-3.5" aria-hidden />
                          Revisado por Lodana ({fmtDateTime(selected.acknowledgedAt)})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-900 dark:bg-red-950/60 dark:text-red-200">
                          Pendiente de revisión en Lodana
                        </span>
                      )}
                      {canAcknowledge && !selected.acknowledgedAt && (
                        <button
                          type="button"
                          disabled={acking}
                          onClick={() => void handleAcknowledge(selected)}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[#2c6048] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#234d39] disabled:opacity-60"
                        >
                          <CheckCircle2 className="size-4" aria-hidden />
                          {acking ? 'Confirmando…' : 'Marcar como revisado'}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {ackError && (
                  <p role="alert" className="mt-2 text-xs font-semibold text-red-700 dark:text-red-300">
                    {ackError}
                  </p>
                )}

                {(selected.payload.discrepancyReason || selected.payload.reportNotes) && (
                  <div className="mt-3 grid gap-1 rounded-xl border border-border/70 bg-background/85 p-3 text-sm">
                    {selected.payload.discrepancyReason && (
                      <p>
                        <strong>Motivo reportado:</strong> {selected.payload.discrepancyReason}
                      </p>
                    )}
                    {selected.payload.reportNotes && (
                      <p className="break-words text-muted-foreground">
                        <strong className="text-foreground">Observaciones:</strong>{' '}
                        {selected.payload.reportNotes}
                      </p>
                    )}
                  </div>
                )}

                {selected.hasEvidenceImage && selected.evidenceImageUrl && (
                  <div className="mt-3 flex flex-col gap-3 rounded-xl border border-border/70 bg-background/90 p-3 sm:flex-row sm:items-center">
                    <button
                      type="button"
                      onClick={() => setPhotoOpen(true)}
                      aria-label="Ampliar foto adjunta del informe"
                      className="group relative shrink-0 overflow-hidden rounded-xl border border-border bg-muted/40 focus-visible:outline-2 focus-visible:outline-emerald-600"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={selected.evidenceImageUrl}
                        alt={`Foto adjunta de ${selected.reportCode}`}
                        loading="lazy"
                        className="h-32 w-full object-cover transition duration-200 group-hover:scale-105 sm:h-24 sm:w-36"
                      />
                      <span className="absolute inset-x-0 bottom-0 bg-black/55 px-2 py-0.5 text-center text-[11px] font-semibold text-white">
                        Toca para ampliar
                      </span>
                    </button>
                    <div className="grid min-w-0 flex-1 gap-1.5">
                      <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-foreground">
                        <ImageIcon className="size-3.5 shrink-0" aria-hidden />
                        {selected.kind === 'DISCREPANCY'
                          ? 'Foto de evidencia enviada por Agro Market'
                          : 'Foto del envío adjuntada por Lodana'}
                      </p>
                      {selected.evidenceImageName && (
                        <p className="truncate text-xs text-muted-foreground">
                          {selected.evidenceImageName}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => setPhotoOpen(true)}
                          className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-semibold hover:bg-muted"
                        >
                          <ImageIcon className="size-3.5" aria-hidden />
                          Ver en grande
                        </button>
                        <a
                          href={selected.evidenceImageUrl}
                          download={selected.evidenceImageName || `${selected.reportCode.toLowerCase()}.jpg`}
                          className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-semibold hover:bg-muted"
                        >
                          <Download className="size-3.5" aria-hidden />
                          Descargar foto
                        </a>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-border bg-muted/20 p-3">
                  <p className="text-xs text-muted-foreground">Productos en el envío</p>
                  <p className="mt-0.5 text-lg font-bold tabular-nums">
                    {selected.kind === 'DISCREPANCY'
                      ? `${selected.payload.affectedItemsCount} incompleto(s) de ${selected.payload.totalItemsCount}`
                      : `${selected.payload.totalItemsCount} producto(s)`}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-muted/20 p-3">
                  <p className="text-xs text-muted-foreground">Valor estimado enviado</p>
                  <p className="mt-0.5 text-lg font-bold tabular-nums text-[#2c6048] dark:text-[#a8d5b3]">
                    {usd(selected.payload.estimatedTotalUsd)}
                  </p>
                </div>
                {selected.kind === 'DISCREPANCY' ? (
                  <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3 dark:border-amber-800 dark:bg-amber-950/30">
                    <p className="text-xs text-amber-900 dark:text-amber-200">Valor estimado faltante</p>
                    <p className="mt-0.5 text-lg font-bold tabular-nums text-amber-950 dark:text-amber-100">
                      {usd(selected.payload.missingEstimatedTotalUsd)}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-border bg-muted/20 p-3">
                    <p className="text-xs text-muted-foreground">Estado del despacho</p>
                    <p className="mt-0.5 text-base font-bold">
                      {selected.payload.shipmentStatusLabel}
                    </p>
                  </div>
                )}
              </div>

              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-sm">
                  <thead className="border-b border-border bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Producto</th>
                      <th className="px-3 py-2.5 font-semibold">Unidad</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Enviado</th>
                      {selected.kind === 'DISCREPANCY' ? (
                        <>
                          <th className="px-3 py-2.5 text-right font-semibold">Recibido</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Faltante</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Valor faltante</th>
                        </>
                      ) : (
                        <>
                          <th className="px-3 py-2.5 text-right font-semibold">Precio unit.</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Total est.</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {selected.payload.lines.map((line) => {
                      const hasMissing = Number(line.quantityMissing ?? 0) > 0
                      return (
                        <tr
                          key={line.shipmentItemId}
                          className={
                            selected.kind === 'DISCREPANCY' && hasMissing
                              ? 'bg-amber-50/50 dark:bg-amber-950/15'
                              : undefined
                          }
                        >
                          <td className="px-3 py-2.5">
                            <span className="font-semibold">{line.cropName}</span>
                            {(line.varietyName || line.areaName) && (
                              <span className="block text-xs text-muted-foreground">
                                {[line.varietyName, line.areaName].filter(Boolean).join(' · ')}
                              </span>
                            )}
                            {line.notes && (
                              <span className="block text-xs text-muted-foreground">
                                Nota: {line.notes}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">{line.unitName}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {units(line.quantitySent)}
                          </td>
                          {selected.kind === 'DISCREPANCY' ? (
                            <>
                              <td className="px-3 py-2.5 text-right tabular-nums">
                                {units(line.quantityReceived ?? 0)}
                              </td>
                              <td
                                className={`px-3 py-2.5 text-right font-bold tabular-nums ${
                                  hasMissing
                                    ? 'text-red-700 dark:text-red-300'
                                    : 'text-emerald-700 dark:text-emerald-300'
                                }`}
                              >
                                {units(line.quantityMissing ?? 0)}
                              </td>
                              <td className="px-3 py-2.5 text-right tabular-nums">
                                {usd(line.missingEstimatedAmount ?? 0)}
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="px-3 py-2.5 text-right tabular-nums">
                                {usd(line.estimatedUnitPrice)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                                {usd(line.estimatedTotalAmount)}
                              </td>
                            </>
                          )}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {selected.payload.unitTotals.length > 0 && (
                <div className="rounded-xl border border-border bg-muted/20 p-3 text-xs">
                  <p className="mb-1.5 font-semibold text-foreground">Resumen por unidad</p>
                  <div className="flex flex-wrap gap-2">
                    {selected.payload.unitTotals.map((u) => (
                      <span
                        key={u.unitName}
                        className="rounded-lg border border-border bg-background px-2.5 py-1 tabular-nums"
                      >
                        <strong>{u.unitName}:</strong> Enviado {units(u.quantitySent)}
                        {selected.kind === 'DISCREPANCY' && (
                          <>
                            {' · '}Recibido {units(u.quantityReceived ?? 0)} ·{' '}
                            <strong className="text-red-700 dark:text-red-300">
                              Faltante {units(u.quantityMissing ?? 0)}
                            </strong>
                          </>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
      <ReceiptPhotoModal
        receipt={
          photoOpen && selected?.hasEvidenceImage && selected.evidenceImageUrl
            ? {
                url: selected.evidenceImageUrl,
                title: `${selected.reportCode} · Envío ${selected.payload.shipmentCode}`,
                fileName: selected.evidenceImageName,
                heading:
                  selected.kind === 'DISCREPANCY'
                    ? 'Evidencia fotográfica de Agro Market'
                    : 'Foto adjunta del envío de Lodana',
              }
            : null
        }
        onClose={() => setPhotoOpen(false)}
      />
    </dialog>
  )
}

export function SendDiscrepancyReportModal({
  shipment,
  onClose,
  onSent,
}: {
  shipment: MarketShipmentDetail | null
  onClose: () => void
  onSent: (report: ShipmentReportDto) => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [reason, setReason] = useState<string>(DISCREPANCY_REASON_PRESETS[0])
  const [notes, setNotes] = useState('')
  const [photo, setPhoto] = useState<{ dataUrl: string; name: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const dialog = dialogRef.current
    if (!shipment || !dialog) return
    setReason(DISCREPANCY_REASON_PRESETS[0])
    setNotes('')
    setPhoto(null)
    setError('')
    if (!dialog.open) dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [shipment])

  if (!shipment) return null

  const missingItems = shipment.items.filter((item) => Number(item.pendingQuantity) > 0)

  async function submit() {
    if (!shipment || busy) return
    if (!reason.trim() && !notes.trim()) {
      setError('Indica el motivo o una observación del faltante para Lodana.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const created = await productionFetch<ShipmentReportDto>('/api/shipment-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shipmentId: shipment.id,
          receptionId: shipment.receptions[0]?.id ?? null,
          reason: reason.trim(),
          notes: notes.trim(),
          ...(photo ? { evidenceImage: photo.dataUrl, evidenceImageName: photo.name } : {}),
        }),
      })
      void invalidateProduction('/api/shipment-reports', '/api/receptions', '/api/shipments')
      onSent(created)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar el informe a Lodana.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-label={`Enviar informe de faltantes a Lodana para ${shipment.code}`}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
      className="m-auto w-[calc(100%-1.5rem)] max-w-2xl bg-transparent p-0 text-foreground backdrop:bg-black/65 backdrop:backdrop-blur-sm"
    >
      <div className="flex max-h-[88vh] flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-2xl">
        <header className="flex items-center justify-between gap-2 border-b border-border bg-amber-50/70 px-4 py-3 dark:bg-amber-950/30 sm:px-5">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="size-5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden />
            <div>
              <h3 className="text-base font-bold">Enviar informe de faltantes a Lodana</h3>
              <p className="text-xs text-muted-foreground">
                Envío {shipment.code} · Despachado el {formatDate(shipment.date)}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            aria-label="Cerrar"
            onClick={onClose}
            className="rounded-lg p-2 text-muted-foreground hover:bg-muted disabled:opacity-50"
          >
            <X className="size-4" aria-hidden />
          </button>
        </header>

        <div className="grid gap-4 overflow-y-auto p-4 sm:p-5">
          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/25 dark:text-amber-100">
            Este informe quedará registrado y visible de inmediato en Producción Agrícola (Lodana) junto con su versión descargable en PDF.
          </div>

          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-semibold">Producto faltante</th>
                  <th className="px-3 py-2 text-right font-semibold">Enviado</th>
                  <th className="px-3 py-2 text-right font-semibold">Recibido</th>
                  <th className="px-3 py-2 text-right font-semibold">Faltante</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {missingItems.map((item) => (
                  <tr key={item.id}>
                    <td className="px-3 py-2">
                      <span className="font-semibold">{item.crop.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {[item.variety?.name, item.productionArea?.name].filter(Boolean).join(' · ')}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {units(item.quantity)} {item.unit.name}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {units(item.receivedQuantity)} {item.unit.name}
                    </td>
                    <td className="px-3 py-2 text-right font-bold tabular-nums text-red-700 dark:text-red-300">
                      {units(item.pendingQuantity)} {item.unit.name}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid gap-2">
            <p className="text-sm font-medium">Motivo principal</p>
            <div className="flex flex-wrap gap-1.5">
              {DISCREPANCY_REASON_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={busy}
                  onClick={() => setReason(preset)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                    reason === preset
                      ? 'border-amber-600 bg-amber-100 text-amber-950 dark:border-amber-500 dark:bg-amber-950/60 dark:text-amber-100'
                      : 'border-border bg-background text-muted-foreground hover:bg-muted'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={reason}
              maxLength={200}
              disabled={busy}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Escribe o ajusta el motivo del faltante"
              className="min-h-10 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>

          <label className="grid gap-1.5 text-sm font-medium">
            Detalle adicional para Lodana (opcional)
            <textarea
              rows={3}
              maxLength={2000}
              disabled={busy}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Al abrir el transporte faltaban 2 cajas de tomate y 1 llegó aplastada."
              className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
            />
          </label>

          <div className="grid gap-1.5">
            <p className="text-sm font-medium">Foto de evidencia para Lodana (opcional)</p>
            <ReceiptPhotoField
              compact
              previewUrl={photo?.dataUrl ?? null}
              fileName={photo?.name ?? null}
              onChange={setPhoto}
              helperText="Toma una foto con tu cámara o sube una imagen del producto faltante o dañado."
            />
          </div>

          {error && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
              {error}
            </p>
          )}
        </div>

        <footer className="flex flex-wrap justify-end gap-2 border-t border-border bg-muted/20 px-4 py-3 sm:px-5">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="inline-flex min-h-10 items-center rounded-xl border border-border px-4 py-2 text-sm font-semibold hover:bg-muted disabled:opacity-60"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={busy || missingItems.length === 0}
            onClick={() => void submit()}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-amber-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-amber-800 disabled:opacity-60"
          >
            <Send className="size-4" aria-hidden />
            {busy ? 'Enviando informe…' : 'Enviar informe a Lodana'}
          </button>
        </footer>
      </div>
    </dialog>
  )
}

export function LodanaDiscrepancyInbox({
  compact = false,
  onOpenReport,
}: {
  compact?: boolean
  onOpenReport: (shipmentId: string, reportId: string) => void
}) {
  const { data } = useSWR<{ rows: ShipmentReportDto[]; unreadDiscrepancyCount: number }>(
    '/api/shipment-reports?kind=DISCREPANCY&limit=10',
    productionFetch,
  )

  const unread = (data?.rows ?? []).filter((r) => !r.acknowledgedAt)
  const totalUnread = data?.unreadDiscrepancyCount ?? unread.length

  if (totalUnread === 0) return null

  return (
    <section
      aria-label="Informes de entregas incompletas desde Agro Market"
      className="rounded-2xl border-2 border-amber-300 bg-amber-50/90 p-4 shadow-sm dark:border-amber-800 dark:bg-amber-950/30 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-amber-200 text-amber-900 dark:bg-amber-900/70 dark:text-amber-100">
            <AlertTriangle className="size-5" aria-hidden />
          </span>
          <div>
            <h3 className="text-sm font-bold text-amber-950 dark:text-amber-100 sm:text-base">
              {totalUnread === 1
                ? 'Agro Market envió 1 informe de entrega incompleta'
                : `Agro Market envió ${totalUnread} informes de entregas incompletas`}
            </h3>
            <p className="text-xs text-amber-900/85 dark:text-amber-200/85">
              Revisa qué productos faltaron y confirma cuando estés al tanto.
            </p>
          </div>
        </div>
      </div>

      <ul className="mt-3 grid gap-2">
        {unread.slice(0, compact ? 3 : 5).map((rep) => (
          <li
            key={rep.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white/90 px-3 py-2.5 dark:border-amber-900/70 dark:bg-[#18211c]"
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">
                {rep.reportCode} · Envío {rep.payload.shipmentCode}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {rep.summary ?? rep.title}
              </p>
              {rep.payload.discrepancyReason && (
                <p className="mt-0.5 truncate text-xs text-amber-900 dark:text-amber-200">
                  Motivo: {rep.payload.discrepancyReason}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onOpenReport(rep.shipmentId, rep.id)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-800"
              >
                <FileText className="size-3.5" aria-hidden />
                Ver informe
              </button>
              <a
                href={rep.pdfUrl}
                download
                className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-border bg-background px-2.5 py-1.5 text-xs font-semibold hover:bg-muted"
              >
                <Download className="size-3.5" aria-hidden />
                PDF
              </a>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
