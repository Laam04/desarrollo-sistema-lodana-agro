'use client'

import { useDeferredValue, useRef, useState, type FormEvent } from 'react'
import useSWR from 'swr'
import Link from 'next/link'
import { AlertTriangle, ArrowLeftRight, CheckCircle2, ClipboardCheck, Download, FileText, Image as ImageIcon, Inbox, PackageCheck, Search, Send, Truck } from 'lucide-react'
import { ApiError, createRequestId, formatDate, formatTimestampDate, invalidateProduction, productionFetch } from '@/lib/production-client'
import { cents, decimalInput, farmSupplier, formatMarkup, marketInventoryApi, markupPercent, receiptCode, suggestRetailSalePrice, units, usd, type MarketShipment, type MarketShipmentDetail, type PageResult } from '@/lib/market-data'
import { DISCREPANCY_REASON_PRESETS, type ShipmentReportDto } from '@/lib/shipment-report-types'
import { receivableStatuses, shipmentStatusLabels } from '@/lib/shipment-status'
import { MarketDialog, MarketError, MarketPagination, marketUi } from '@/components/market-ui'
import { ReceiptPhotoField, ReceiptPhotoModal } from '@/components/receipt-photo-field'
import { SendDiscrepancyReportModal, ShipmentReportModal } from '@/components/shipment-report-modal'

type DraftLine = {
  quantity: string
  notes: string
  customerUnitPrice: string
  convertUnit: boolean
  saleUnitId: string
  saleUnitName: string
  saleQuantity: string
}
type ReceiptRequest = {
  requestId: string
  shipmentId: string
  notes: string
  closesWithDifferences: boolean
  sendDiscrepancyReport?: boolean
  discrepancyReason?: string
  discrepancyImage?: string
  discrepancyImageName?: string
  items: {
    shipmentItemId: string
    receivedQuantity: string
    customerUnitPrice: string
    saleUnitId?: string
    saleUnitName?: string
    saleQuantity?: string
    notes: string
  }[]
}

function Status({ status }: { status: string }) {
  const tone = status === 'PARTIALLY_RECEIVED' || status === 'RECEIVED_WITH_DIFFERENCES' ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'
    : status === 'CANCELLED' ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200'
      : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'
  return <span className={`inline-flex w-fit rounded-full px-2.5 py-1 text-xs font-semibold ${tone}`}>{shipmentStatusLabels[status] ?? 'Registrado'}</span>
}

export function MarketReceptions({ historical }: { historical: boolean }) {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState('')
  const [notice, setNotice] = useState('')
  const [reportModal, setReportModal] = useState<{ shipmentId: string; reportId?: string | null } | null>(null)
  const [discrepancyModalShipment, setDiscrepancyModalShipment] = useState<MarketShipmentDetail | null>(null)
  const detailRef = useRef<HTMLDivElement>(null)
  const search = useDeferredValue(query)
  const { data, error, mutate } = useSWR<PageResult<MarketShipment>>(
    '/api/receptions?' + new URLSearchParams({ view: historical ? 'history' : 'pending', q: search, page: String(page) }),
    productionFetch,
    { keepPreviousData: true },
  )
  const { data: detail, error: detailError, mutate: reloadDetail } = useSWR<MarketShipmentDetail>(
    selected ? '/api/receptions?' + new URLSearchParams({ shipmentId: selected }) : null,
    productionFetch,
  )

  function received(number: number, discrepancyReport?: ShipmentReportDto | null) {
    setNotice(
      discrepancyReport
        ? `Recibo ${receiptCode(number)} registrado y se envió el informe ${discrepancyReport.reportCode} de recepción incompleta a Lodana.`
        : `Recibo ${receiptCode(number)} registrado. Las cantidades recibidas quedaron disponibles para ventas.`,
    )
    if (page > 1 && data?.rows.length === 1) setPage(1)
    void invalidateProduction('/api/receptions', '/api/shipment-reports', '/api/market-sales', marketInventoryApi, '/api/shipments', '/api/production-summary', '/api/units')
  }

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(240px,300px)_minmax(0,1fr)]">
      <section className={`${marketUi.panel} overflow-hidden`} aria-labelledby="market-shipment-list">
        <header className={marketUi.header}>
          <h3 id="market-shipment-list" className="flex items-center gap-2 font-semibold"><Truck className="size-5 text-emerald-700 dark:text-emerald-300" aria-hidden />{historical ? 'Envíos con recibos' : 'Envíos pendientes'}</h3>
        </header>
        <div className="grid gap-3 p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" aria-hidden />
            <input type="search" aria-label="Buscar por código o producto" placeholder="Buscar código o producto" value={query} maxLength={120} onChange={(event) => { setQuery(event.target.value); setPage(1) }} className={`${marketUi.input} pl-9`} />
          </div>
          {error && <MarketError message={error.message} retry={() => void mutate()} />}
          {!error && !data && <p role="status" className="text-sm text-muted-foreground">Cargando envíos…</p>}
          {data?.rows.length === 0 && <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">{query ? 'La búsqueda no encontró envíos.' : historical ? 'Las recepciones confirmadas aparecerán aquí.' : 'Todos los envíos registrados están al día.'}</p>}
          {data?.rows.length ? (
            <ul className="grid gap-2">
              {data.rows.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    aria-pressed={selected === row.id}
                    onClick={() => {
                      setSelected(row.id)
                      setNotice('')
                      if (window.matchMedia('(width < 80rem)').matches) {
                        requestAnimationFrame(() => detailRef.current?.scrollIntoView({ block: 'start' }))
                      }
                    }}
                    className={`grid w-full gap-1 rounded-xl border p-3 text-left transition focus-visible:outline-2 focus-visible:outline-emerald-600 ${selected === row.id
                      ? 'border-emerald-600 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-950/40'
                      : 'border-border hover:bg-muted/60'}`}
                  >
                    <span className="flex flex-wrap items-center justify-between gap-1">
                      <strong className="text-sm">{row.code}</strong>
                      <span className="text-xs text-muted-foreground">{formatDate(row.date)}</span>
                    </span>
                    <span className="truncate text-xs text-muted-foreground">{[...new Set(row.items.map((item) => item.crop.name))].join(', ')}</span>
                    <Status status={row.status} />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <MarketPagination page={page} hasNext={data?.hasNext} selectPage={setPage} />
        </div>
      </section>
      <div ref={detailRef} className="grid min-w-0 scroll-mt-24 gap-4">
        {notice && <p role="status" className="flex gap-2 rounded-xl bg-emerald-100 p-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100"><PackageCheck className="size-5 shrink-0" aria-hidden />{notice}</p>}
        {detailError && <MarketError message={detailError.message} retry={() => void reloadDetail()} />}
        {detail ? (
          <>
            <ReceiptDetail
              key={detail.id}
              shipment={detail}
              historical={historical}
              onReceived={received}
              onRefresh={() => void reloadDetail()}
              onViewDispatchReport={() => {
                const dispatch = detail.reports?.find((r) => r.kind === 'DISPATCH')
                setReportModal({ shipmentId: detail.id, reportId: dispatch?.id ?? null })
              }}
              onSendDiscrepancyReport={() => setDiscrepancyModalShipment(detail)}
            />
            <section className={`${marketUi.panel} overflow-hidden`} aria-label="Informes del envío">
              <header className={`${marketUi.header} flex flex-wrap items-center justify-between gap-2`}>
                <h3 className="flex items-center gap-2 font-semibold">
                  <FileText className="size-4 text-emerald-700 dark:text-emerald-300" aria-hidden />
                  Informes del envío
                </h3>
                {detail.items.some((item) => Number(item.pendingQuantity) > 0) &&
                  detail.status !== 'CANCELLED' && (
                    <button
                      type="button"
                      onClick={() => setDiscrepancyModalShipment(detail)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-950 transition hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
                    >
                      <Send className="size-3.5" aria-hidden />
                      Enviar informe de faltantes a Lodana
                    </button>
                  )}
              </header>
              <ul className="divide-y divide-border px-4 sm:px-5">
                {(detail.reports ?? []).map((rep) => {
                  const isDiff = rep.kind === 'DISCREPANCY'
                  return (
                    <li key={rep.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              isDiff
                                ? 'bg-amber-100 text-amber-950 dark:bg-amber-950/60 dark:text-amber-200'
                                : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200'
                            }`}
                          >
                            {isDiff ? <AlertTriangle className="size-3" aria-hidden /> : <Truck className="size-3" aria-hidden />}
                            {rep.reportCode} · {isDiff ? 'Faltantes a Lodana' : 'Despacho de Lodana'}
                          </span>
                          {isDiff && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                rep.acknowledgedAt
                                  ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                                  : 'bg-muted text-muted-foreground'
                              }`}
                            >
                              {rep.acknowledgedAt ? (
                                <>
                                  <CheckCircle2 className="size-3" aria-hidden />
                                  Revisado por Lodana
                                </>
                              ) : (
                                'Pendiente de revisión en Lodana'
                              )}
                            </span>
                          )}
                        </div>
                        {rep.summary && (
                          <p className="mt-1 text-xs text-muted-foreground">{rep.summary}</p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setReportModal({ shipmentId: detail.id, reportId: rep.id })}
                          className={marketUi.button}
                        >
                          <FileText className="size-4" aria-hidden />
                          Ver informe
                        </button>
                        <a href={rep.pdfUrl} download className={marketUi.button}>
                          <Download className="size-4" aria-hidden />
                          PDF
                        </a>
                      </div>
                    </li>
                  )
                })}
                {!(detail.reports?.length) && (
                  <li className="py-3 text-sm text-muted-foreground">
                    Sin informes generados todavía.
                  </li>
                )}
              </ul>
            </section>
            {!!detail.receptions.length && (
              <section className={`${marketUi.panel} overflow-hidden`} aria-label="Recibos del envío">
                <h3 className={`${marketUi.header} font-semibold`}>Recibos del envío</h3>
                <ul className="divide-y divide-border px-4 sm:px-5">
                  {detail.receptions.map((receipt) => (
                    <li key={receipt.id} className="py-3">
                      <details>
                        <summary className="cursor-pointer text-sm font-medium">{receiptCode(receipt.receiptNumber)} · {formatTimestampDate(receipt.receivedAt)}</summary>
                        {receipt.notes && <p className="mt-2 break-words text-sm text-muted-foreground">{receipt.notes}</p>}
                        <ul className="mt-2 grid gap-2 text-sm">
                          {receipt.items.map((entry) => {
                            const item = detail.items.find((product) => product.id === entry.shipmentItemId)
                            return (
                              <li key={entry.id} className="rounded-lg bg-muted/50 px-3 py-2">
                                <strong>{item?.crop.name ?? 'Producto'}</strong>
                                {entry.parentItemId ? (
                                  <>
                                    {' '}· Conversión a <strong>{units(entry.saleQuantity ?? 0)} {entry.saleUnit?.name}</strong>
                                    {entry.convertedFromQty && <span> (desde {units(entry.convertedFromQty)})</span>}
                                  </>
                                ) : (
                                  <>
                                    {' '}· {units(entry.receivedQuantity)} {item?.unit.name}
                                    {entry.saleUnit && entry.saleQuantity && (
                                      <span className="ml-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">
                                        → Venta en {units(entry.saleQuantity)} {entry.saleUnit.name}
                                      </span>
                                    )}
                                  </>
                                )}
                                {entry.customerUnitPrice != null && <span> · Precio sugerido {usd(entry.customerUnitPrice)}</span>}
                                {entry.notes && <p className="break-words text-xs text-muted-foreground">{entry.notes}</p>}
                              </li>
                            )
                          })}
                        </ul>
                      </details>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        ) : !detailError && (
          <section className={`${marketUi.panel} grid min-h-56 place-items-center p-6 text-center`}>
            <div className="grid justify-items-center gap-2">
              <Inbox className="size-8 text-emerald-700 dark:text-emerald-300" aria-hidden />
              <p className="text-sm text-muted-foreground">{selected ? 'Cargando detalle del envío…' : 'Selecciona un envío para ver sus productos.'}</p>
            </div>
          </section>
        )}
      </div>
      <ShipmentReportModal
        shipmentId={reportModal?.shipmentId ?? null}
        initialReportId={reportModal?.reportId}
        onClose={() => setReportModal(null)}
      />
      <SendDiscrepancyReportModal
        shipment={discrepancyModalShipment}
        onClose={() => setDiscrepancyModalShipment(null)}
        onSent={(created) => {
          setDiscrepancyModalShipment(null)
          setNotice(`Se envió el informe ${created.reportCode} de entrega incompleta a Lodana.`)
          void reloadDetail()
          setReportModal({ shipmentId: created.shipmentId, reportId: created.id })
        }}
      />
    </div>
  )
}

function ReceiptDetail({ shipment, historical, onReceived, onRefresh, onViewDispatchReport, onSendDiscrepancyReport }: {
  shipment: MarketShipmentDetail
  historical: boolean
  onReceived: (number: number, discrepancyReport?: ShipmentReportDto | null) => void
  onRefresh: () => void
  onViewDispatchReport: () => void
  onSendDiscrepancyReport: () => void
}) {
  const canReceive = !historical && receivableStatuses.includes(shipment.status) && shipment.items.some((item) => Number(item.pendingQuantity) > 0)
  const hasPendingShortage = shipment.items.some((item) => Number(item.pendingQuantity) > 0) && shipment.status !== 'CANCELLED'
  const [lines, setLines] = useState<Partial<Record<string, DraftLine>>>({})
  const [notes, setNotes] = useState('')
  const [closeWithDifferences, setCloseWithDifferences] = useState(false)
  const [sendDiscrepancyReport, setSendDiscrepancyReport] = useState(true)
  const [discrepancyReason, setDiscrepancyReason] = useState<string>(DISCREPANCY_REASON_PRESETS[0])
  const [discrepancyPhoto, setDiscrepancyPhoto] = useState<{ dataUrl: string; name: string } | null>(null)
  const [review, setReview] = useState<ReceiptRequest | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [retryError, setRetryError] = useState('')
  const [photoOpen, setPhotoOpen] = useState(false)
  const replay = useRef<{ draft: string; id: string } | null>(null)
  const { data: unitOptions = [] } = useSWR<{ id: string; name: string }[]>(
    canReceive ? '/api/units' : null,
    productionFetch,
  )

  function line(id: string): DraftLine {
    return (
      lines[id] ?? {
        quantity: '',
        notes: '',
        customerUnitPrice: '',
        convertUnit: false,
        saleUnitId: '',
        saleUnitName: '',
        saleQuantity: '',
      }
    )
  }

  function change(id: string, value: Partial<DraftLine>) {
    setLines((current) => ({ ...current, [id]: { ...line(id), ...value } }))
  }

  const hasDifference = shipment.items.some((item) => (cents(line(item.id).quantity) ?? 0) < (cents(item.pendingQuantity) ?? 0))

  function prepare(event: FormEvent) {
    event.preventDefault()
    setError('')
    const items: ReceiptRequest['items'] = []
    for (const item of shipment.items) {
      const value = line(item.id)
      if (!value.quantity.trim()) continue
      const quantity = cents(value.quantity)
      const maximum = cents(item.pendingQuantity) ?? 0
      if (quantity === null || quantity > maximum) {
        setError(`Revisa la cantidad de ${item.crop.name}. El saldo pendiente es de ${units(item.pendingQuantity)} ${item.unit.name}.`)
        return
      }
      if (quantity > 0) {
        if (value.customerUnitPrice.trim() && !cents(value.customerUnitPrice)) {
          setError(`Revisa el precio al cliente de ${item.crop.name}. Usa hasta dos decimales.`)
          return
        }
        let saleUnitId: string | undefined
        let saleUnitName: string | undefined
        let saleQuantity: string | undefined
        if (value.convertUnit) {
          const convertedQty = cents(value.saleQuantity)
          const hasTargetUnit = value.saleUnitId === '__custom__' ? Boolean(value.saleUnitName.trim()) : Boolean(value.saleUnitId)
          if (!hasTargetUnit || !convertedQty) {
            setError(`Para cambiar la presentación de ${item.crop.name}, elige la nueva unidad y la cantidad equivalente.`)
            return
          }
          if (value.saleUnitId === '__custom__') saleUnitName = value.saleUnitName.trim()
          else saleUnitId = value.saleUnitId
          saleQuantity = decimalInput(value.saleQuantity)
        }
        items.push({
          shipmentItemId: item.id,
          receivedQuantity: decimalInput(value.quantity),
          customerUnitPrice: decimalInput(value.customerUnitPrice),
          ...(saleQuantity ? { saleUnitId, saleUnitName, saleQuantity } : {}),
          notes: value.notes,
        })
      }
    }
    const closingPartialOnly = !items.length && shipment.status === 'PARTIALLY_RECEIVED' && hasDifference && closeWithDifferences
    if (!items.length && !closingPartialOnly) {
      setError('Indica una cantidad recibida mayor que cero en al menos un producto.')
      return
    }
    setRetryError('')
    const draftPayload = {
      shipmentId: shipment.id,
      notes,
      closesWithDifferences: hasDifference && closeWithDifferences,
      sendDiscrepancyReport: hasDifference && sendDiscrepancyReport,
      ...(hasDifference && sendDiscrepancyReport ? { discrepancyReason: discrepancyReason.trim() } : {}),
      ...(hasDifference && sendDiscrepancyReport && discrepancyPhoto
        ? {
            discrepancyImage: discrepancyPhoto.dataUrl,
            discrepancyImageName: discrepancyPhoto.name,
          }
        : {}),
      items,
    }
    const snapshot = JSON.stringify(draftPayload)
    if (replay.current?.draft !== snapshot) {
      replay.current = { draft: snapshot, id: createRequestId() }
    }
    setReview({ requestId: replay.current.id, ...draftPayload })
  }

  async function confirm() {
    if (!review || busy) return
    setBusy(true)
    setRetryError('')
    try {
      const result = await productionFetch<{
        reception: { receiptNumber: number }
        discrepancyReport?: ShipmentReportDto | null
      }>('/api/receptions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(review),
      })
      replay.current = null
      setLines({})
      setNotes('')
      setCloseWithDifferences(false)
      setSendDiscrepancyReport(true)
      setDiscrepancyReason(DISCREPANCY_REASON_PRESETS[0])
      setDiscrepancyPhoto(null)
      setReview(null)
      onReceived(result.reception.receiptNumber, result.discrepancyReport ?? null)
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'No se pudo confirmar la recepción.'
      if (failure instanceof ApiError && failure.status >= 400 && failure.status < 500) {
        replay.current = null
        setError(message)
        setReview(null)
        onRefresh()
      } else {
        setRetryError(message + ' Reintenta desde esta confirmación.')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={`${marketUi.panel} overflow-hidden`} aria-labelledby="market-shipment-heading">
      <form onSubmit={prepare}>
        <header className={`${marketUi.header} flex flex-wrap items-start justify-between gap-3`}>
          <div>
            <h3 id="market-shipment-heading" className="text-lg font-semibold">{shipment.code}</h3>
            <p className="text-sm text-muted-foreground">{farmSupplier} · Enviado el {formatDate(shipment.date)}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onViewDispatchReport}
              className={marketUi.button}
            >
              <FileText className="size-4 text-emerald-700 dark:text-emerald-300" aria-hidden />
              Ver informe de despacho
            </button>
            <Status status={shipment.status} />
          </div>
        </header>
        {shipment.hasNoteImage && shipment.noteImageUrl ? (
          <div className="px-4 pt-4 sm:px-5">
            <div className="flex flex-col gap-3 rounded-2xl border border-[#c7d8ca] bg-[#f7fbf7] p-3.5 dark:border-[#2d4537] dark:bg-[#141d18] sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={() => setPhotoOpen(true)}
                aria-label="Ampliar foto enviada desde Producción"
                className="group relative shrink-0 overflow-hidden rounded-xl border border-border bg-muted/40 focus-visible:outline-2 focus-visible:outline-emerald-600"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={shipment.noteImageUrl}
                  alt={`Foto del envío ${shipment.code}`}
                  loading="lazy"
                  className="h-36 w-full object-cover transition duration-200 group-hover:scale-105 sm:h-24 sm:w-36"
                />
                <span className="absolute inset-x-0 bottom-0 bg-black/55 px-2 py-1 text-center text-[11px] font-semibold text-white">
                  Toca para ampliar
                </span>
              </button>
              <div className="grid min-w-0 flex-1 gap-1.5">
                <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#2c6048] dark:text-[#a8d5b3]">
                  <ImageIcon className="size-3.5 shrink-0" aria-hidden />
                  Foto enviada desde Lodana
                </p>
                {shipment.notes && (
                  <p className="break-words text-sm text-foreground">{shipment.notes}</p>
                )}
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setPhotoOpen(true)}
                    className={marketUi.button}
                  >
                    <ImageIcon className="size-4" aria-hidden />
                    Ver en grande
                  </button>
                  {shipment.noteImageName && (
                    <span className="truncate text-xs text-muted-foreground">
                      {shipment.noteImageName}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          shipment.notes && (
            <p className="break-words px-4 pt-4 text-sm text-muted-foreground sm:px-5">
              {shipment.notes}
            </p>
          )
        )}
        <ReceiptPhotoModal
          receipt={
            photoOpen && shipment.noteImageUrl
              ? {
                  url: shipment.noteImageUrl,
                  title: `${shipment.code} · ${formatDate(shipment.date)}`,
                  fileName: shipment.noteImageName,
                  heading: 'Foto adjunta del envío',
                }
              : null
          }
          onClose={() => setPhotoOpen(false)}
        />
        {canReceive && (
          <p className="px-4 py-3 text-xs text-muted-foreground sm:px-5">Ingresa la cantidad que llegó físicamente. El precio al cliente es opcional y se sugiere al registrar la venta.</p>
        )}
        <div className={canReceive ? 'overflow-x-auto' : 'mt-4 overflow-x-auto'} tabIndex={0} role="region" aria-label="Productos en el envío">
          <table className="w-full text-sm">
            <thead className={marketUi.tableHead}>
              <tr>
                {['Producto', 'Unidad', 'Enviado', 'Recibido', shipment.status === 'RECEIVED_WITH_DIFFERENCES' ? 'Diferencia' : 'Pendiente', 'Precio de Producción ($)'].map((label) => <th key={label} scope="col" className="whitespace-nowrap px-3 py-3 font-semibold">{label}</th>)}
                {canReceive && <th scope="col" className="min-w-44 whitespace-nowrap px-3 py-3 font-semibold">Recibir ahora</th>}
                {canReceive && <th scope="col" className="min-w-40 whitespace-nowrap px-3 py-3 font-semibold">Precio al cliente ($)</th>}
              </tr>
            </thead>
            <tbody>
              {shipment.items.map((item) => {
                const draft = line(item.id)
                const parsedQty = Number(decimalInput(draft.quantity))
                const parsedSaleQty = Number(decimalInput(draft.saleQuantity))
                const proportionalCost =
                  draft.convertUnit &&
                  item.estimatedUnitPrice &&
                  Number.isFinite(parsedQty) &&
                  parsedQty > 0 &&
                  Number.isFinite(parsedSaleQty) &&
                  parsedSaleQty > 0
                    ? (Number(item.estimatedUnitPrice) * parsedQty) / parsedSaleQty
                    : null
                const retailSuggestion = suggestRetailSalePrice(
                  proportionalCost !== null ? proportionalCost.toFixed(2) : item.estimatedUnitPrice,
                )

                return (
                <tr key={item.id} className={marketUi.row}>
                  <th scope="row" className="min-w-34 px-3 py-3 text-left align-top">
                    <span className="font-semibold">{item.crop.name}</span>
                    <span className="block text-xs font-normal text-muted-foreground">{[item.variety?.name, item.productionArea?.name].filter(Boolean).join(' · ')}</span>
                    {item.notes && <span className="block break-words text-xs font-normal text-muted-foreground">{item.notes}</span>}
                  </th>
                  <td className="px-3 py-3 align-top">{item.unit.name}</td>
                  <td className="px-3 py-3 align-top tabular-nums">{units(item.quantity)}</td>
                  <td className="px-3 py-3 align-top tabular-nums">{units(item.receivedQuantity)}</td>
                  <td className="px-3 py-3 align-top font-medium tabular-nums">{units(item.pendingQuantity)}</td>
                  <td className="whitespace-nowrap px-3 py-3 align-top tabular-nums">{usd(item.estimatedUnitPrice)}</td>
                  {canReceive && <td className="space-y-1.5 px-3 py-2 align-top">
                    {Number(item.pendingQuantity) > 0 ? (
                      <>
                        <input inputMode="decimal" maxLength={13} placeholder="0" aria-label={`Cantidad a recibir de ${item.crop.name}`} value={draft.quantity} onChange={(event) => change(item.id, { quantity: event.target.value })} className={marketUi.input} />
                        <input placeholder="Observación" maxLength={500} aria-label={`Observación de ${item.crop.name}`} value={draft.notes} onChange={(event) => change(item.id, { notes: event.target.value })} className={marketUi.input} />
                        <button
                          type="button"
                          onClick={() => change(item.id, { convertUnit: !draft.convertUnit })}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#2c6048] hover:underline dark:text-[#a8d5b3]"
                        >
                          <ArrowLeftRight className="size-3.5" aria-hidden />
                          {draft.convertUnit ? 'Cancelar cambio de unidad' : 'Cambiar unidad (ej. fundas → unidades)'}
                        </button>
                        {draft.convertUnit && (
                          <div className="grid gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                            <select
                              aria-label={`Nueva unidad de venta de ${item.crop.name}`}
                              value={draft.saleUnitId}
                              onChange={(event) => change(item.id, { saleUnitId: event.target.value })}
                              className={marketUi.input}
                            >
                              <option value="">Nueva unidad…</option>
                              {unitOptions
                                .filter((u) => u.id !== item.unit.id)
                                .map((u) => (
                                  <option key={u.id} value={u.id}>
                                    {u.name}
                                  </option>
                                ))}
                              <option value="__custom__">+ Otra unidad…</option>
                            </select>
                            {draft.saleUnitId === '__custom__' && (
                              <input
                                placeholder="Ej. unidades, libras"
                                maxLength={40}
                                value={draft.saleUnitName}
                                onChange={(event) => change(item.id, { saleUnitName: event.target.value })}
                                className={marketUi.input}
                              />
                            )}
                            <input
                              inputMode="decimal"
                              maxLength={13}
                              placeholder="Cantidad equivalente (ej. 100)"
                              aria-label={`Cantidad equivalente de ${item.crop.name}`}
                              value={draft.saleQuantity}
                              onChange={(event) => change(item.id, { saleQuantity: event.target.value })}
                              className={marketUi.input}
                            />
                            {proportionalCost !== null && (
                              <p className="text-[11px] text-muted-foreground">
                                Costo base ajustado: <strong>{usd(proportionalCost.toFixed(2))}</strong> por unidad
                              </p>
                            )}
                          </div>
                        )}
                      </>
                    ) : <span className="text-xs text-muted-foreground">Completo</span>}
                  </td>}
                  {canReceive && <td className="px-3 py-2 align-top">
                    {Number(item.pendingQuantity) > 0 && (
                      <>
                        <input inputMode="decimal" maxLength={13} placeholder={retailSuggestion ? `Sugerido: ${retailSuggestion.price}` : ''} aria-label={`Precio referencial de ${item.crop.name}`} value={draft.customerUnitPrice} onChange={(event) => change(item.id, { customerUnitPrice: event.target.value })} className={marketUi.input} />
                        {retailSuggestion && (
                          <p className="mt-1 text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                            Sugerido venta: <strong>{usd(retailSuggestion.price)}</strong> ({retailSuggestion.reason})
                          </p>
                        )}
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Ganancia sobre costo {formatMarkup(markupPercent(draft.customerUnitPrice, proportionalCost !== null ? proportionalCost.toFixed(2) : item.estimatedUnitPrice))}
                        </p>
                      </>
                    )}
                  </td>}
                </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {canReceive && (
          <div className="grid gap-3 p-4 sm:p-5">
            {hasDifference && (
              <div className="grid gap-2.5">
                <label className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50/70 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/25">
                  <input
                    type="checkbox"
                    checked={sendDiscrepancyReport}
                    onChange={(event) => setSendDiscrepancyReport(event.target.checked)}
                    className="mt-1 accent-amber-700"
                  />
                  <span className="min-w-0 flex-1">
                    <strong>Enviar informe de entrega incompleta a Lodana</strong>
                    <span className="block text-xs text-muted-foreground">
                      Genera un informe oficial con el detalle de productos faltantes visible en Producción (Lodana) y descargable en PDF.
                    </span>
                  </span>
                </label>
                {sendDiscrepancyReport && (
                  <div className="grid gap-1.5 rounded-xl border border-border bg-muted/20 p-3">
                    <label className="grid gap-1 text-xs font-semibold text-foreground">
                      Motivo del faltante para Lodana
                      <input
                        type="text"
                        maxLength={200}
                        value={discrepancyReason}
                        onChange={(event) => setDiscrepancyReason(event.target.value)}
                        placeholder="Ej. Llegó menos cantidad de la despachada"
                        className={marketUi.input}
                      />
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {DISCREPANCY_REASON_PRESETS.slice(0, 4).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setDiscrepancyReason(preset)}
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                            discrepancyReason === preset
                              ? 'border-amber-600 bg-amber-100 text-amber-950 dark:border-amber-500 dark:bg-amber-950/60 dark:text-amber-100'
                              : 'border-border bg-background text-muted-foreground hover:bg-muted'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <div className="pt-1">
                      <p className="mb-1.5 text-xs font-semibold text-foreground">
                        Foto de evidencia para Lodana (opcional)
                      </p>
                      <ReceiptPhotoField
                        compact
                        previewUrl={discrepancyPhoto?.dataUrl ?? null}
                        fileName={discrepancyPhoto?.name ?? null}
                        onChange={setDiscrepancyPhoto}
                        helperText="Toma una foto con tu cámara o sube una imagen de lo que llegó incompleto o dañado."
                      />
                    </div>
                  </div>
                )}
                <label className="flex items-start gap-2 rounded-xl border border-border bg-muted/30 p-3 text-sm">
                  <input type="checkbox" checked={closeWithDifferences} onChange={(event) => setCloseWithDifferences(event.target.checked)} className="mt-1 accent-emerald-700" />
                  <span><strong>Cerrar envío con diferencias</strong><span className="block text-xs text-muted-foreground">Márcalo si el faltante ya no llegará. Quedará registrado para Producción.</span></span>
                </label>
              </div>
            )}
            <label className="grid gap-1.5 text-sm font-medium">
              Observación del recibo
              <textarea className={marketUi.input} rows={2} maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} />
            </label>
            {error && <MarketError message={error} />}
            <button type="submit" className={`${marketUi.primary} justify-self-start`}><ClipboardCheck className="size-4" aria-hidden /> Revisar recepción</button>
          </div>
        )}
        {!canReceive && shipment.receptions.length > 0 && (
          <div className="flex flex-wrap gap-2 p-4 sm:p-5">
            <Link className={marketUi.button} href="/agro-market?seccion=ventas">Ir al registro de ventas</Link>
            {hasPendingShortage && (
              <button type="button" onClick={onSendDiscrepancyReport} className={marketUi.button}>
                <Send className="size-4 text-amber-700 dark:text-amber-300" aria-hidden />
                Enviar informe de faltantes a Lodana
              </button>
            )}
          </div>
        )}
      </form>
      {review && (
        <MarketDialog title={`Confirmar recepción de ${shipment.code}`} action="Confirmar recepción" busy={busy} onConfirm={() => void confirm()} onCancel={() => setReview(null)}>
          <p className="text-muted-foreground">
            {review.closesWithDifferences
              ? review.items.length === 0
                ? 'Se cerrará el envío dejando el saldo pendiente registrado como diferencia para Producción.'
                : 'Se registrará lo recibido y el faltante quedará como diferencia del envío.'
              : 'Se generará un recibo por las cantidades ingresadas.'}
          </p>
          <ul className="grid gap-1.5">
            {review.items.map((row) => {
              const item = shipment.items.find((product) => product.id === row.shipmentItemId)
              const targetUnitLabel =
                row.saleUnitName || unitOptions.find((u) => u.id === row.saleUnitId)?.name
              return (
                <li key={row.shipmentItemId} className="flex justify-between gap-3 rounded-lg bg-muted/60 p-2">
                  <span>{item?.crop.name}{item?.productionArea ? ' · ' + item.productionArea.name : ''}</span>
                  <strong className="text-right">
                    {units(row.receivedQuantity)} {item?.unit.name}
                    {row.saleQuantity && targetUnitLabel && (
                      <small className="block text-emerald-700 dark:text-emerald-300">
                        → Venta: {units(row.saleQuantity)} {targetUnitLabel}
                      </small>
                    )}
                    {row.customerUnitPrice && <small className="block">Precio ref. {usd(row.customerUnitPrice)}</small>}
                  </strong>
                </li>
              )
            })}
          </ul>
          {retryError && <MarketError message={retryError} />}
        </MarketDialog>
      )}
    </section>
  )
}
