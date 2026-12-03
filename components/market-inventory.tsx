'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useDeferredValue, useEffect, useRef, useState } from 'react'
import { AlertTriangle, ChevronDown, Package, Search, Settings2, SlidersHorizontal } from 'lucide-react'
import useSWR from 'swr'
import { MarketDialog, MarketError, MarketPagination, marketUi } from '@/components/market-ui'
import { MarketLowStockBanner, StockAlertConfigDialog, marketAlertsApi } from '@/components/market-stock-alerts'
import { cents, decimalInput, marketInventoryApi, receiptCode, units, type MarketInventoryAdjustment, type MarketInventoryLot, type MarketStockAlertsResponse, type MarketStockGroup, type PageResult } from '@/lib/market-data'
import { ApiError, createRequestId, formatTimestampDate, invalidateProduction, productionFetch } from '@/lib/production-client'

type AdjustmentTarget = { lot: MarketInventoryLot; group: MarketStockGroup }

const adjustmentDate = new Intl.DateTimeFormat('es-EC', {
  timeZone: 'America/Guayaquil', dateStyle: 'short', timeStyle: 'short',
})

export function MarketInventory() {
  const searchParams = useSearchParams()
  const initialStatus = searchParams.get('estado')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState(
    initialStatus && ['available', 'low', 'empty', 'all'].includes(initialStatus)
      ? initialStatus
      : 'available',
  )
  const [page, setPage] = useState(1)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [adjusting, setAdjusting] = useState<AdjustmentTarget | null>(null)
  const [configOpen, setConfigOpen] = useState(false)
  const [configGroup, setConfigGroup] = useState<MarketStockGroup | null>(null)
  const [notice, setNotice] = useState('')
  const search = useDeferredValue(query)

  useEffect(() => {
    if (initialStatus && ['available', 'low', 'empty', 'all'].includes(initialStatus)) {
      setStatus(initialStatus)
      setPage(1)
    }
  }, [initialStatus])

  const { data, error, mutate } = useSWR<PageResult<MarketStockGroup>>(
    marketInventoryApi + '?' + new URLSearchParams({ page: String(page), q: search, status }),
    productionFetch,
    { keepPreviousData: true },
  )
  const { data: alertsData } = useSWR<MarketStockAlertsResponse>(marketAlertsApi, productionFetch, {
    keepPreviousData: true,
  })
  const alertConfig = alertsData?.config ?? { enabled: true, defaultThreshold: 5, overrides: {} }

  function saved(adjustment: MarketInventoryAdjustment) {
    if (!adjusting) return
    const nextQty = Number(adjustment.quantityAfter)
    const threshold = adjusting.group.threshold ?? alertConfig.defaultThreshold
    const lowNote =
      alertConfig.enabled && threshold > 0 && nextQty > 0 && nextQty <= threshold
        ? ` · Alerta: stock bajo (mínimo ${units(threshold)}).`
        : nextQty === 0
          ? ' · Este lote quedó agotado.'
          : ''
    setNotice(`Ajuste guardado en ${receiptCode(adjusting.lot.receiptNumber)}. Nuevo saldo del lote: ${units(adjustment.quantityAfter)} ${adjusting.group.unit}${lowNote}`)
    setAdjusting(null)
    void invalidateProduction(marketInventoryApi, '/api/market-sales', '/api/admin/operations', '/api/admin/overview', '/api/admin/audit')
  }

  return (
    <div className="grid gap-4">
      <MarketLowStockBanner
        onConfigure={() => {
          setConfigGroup(null)
          setConfigOpen(true)
        }}
        onSelectFilterLow={() => {
          setStatus('low')
          setPage(1)
        }}
      />
      <section className={`${marketUi.panel} overflow-hidden`} aria-labelledby="market-inventory-heading">
        <header className={`${marketUi.header} flex flex-wrap items-center justify-between gap-2`}>
          <h3 id="market-inventory-heading" className="flex items-center gap-2 font-semibold">
            <Package className="size-5 text-emerald-700 dark:text-emerald-300" aria-hidden /> Existencias por producto
          </h3>
          <button
            type="button"
            onClick={() => {
              setConfigGroup(null)
              setConfigOpen(true)
            }}
            className={marketUi.button}
          >
            <Settings2 className="size-4" aria-hidden />
            Alertas de stock ({alertConfig.enabled ? `mín. ${units(alertConfig.defaultThreshold)}` : 'apagadas'})
          </button>
        </header>
        <div className="grid gap-4 p-4 sm:p-5">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem]">
            <label className="grid gap-1 text-sm font-medium">
              Buscar en el inventario
              <span className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" aria-hidden />
                <input type="search" value={query} maxLength={120} placeholder="Producto, variedad, unidad o recibo" className={`${marketUi.input} pl-9`} onChange={(event) => { setQuery(event.target.value); setPage(1) }} />
              </span>
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Estado del stock
              <select value={status} className={marketUi.input} onChange={(event) => { setStatus(event.target.value); setPage(1) }}>
                <option value="available">Con existencias</option>
                <option value="low">Stock bajo ({alertsData?.lowStockCount ?? 0})</option>
                <option value="empty">Agotados</option>
                <option value="all">Todos</option>
              </select>
            </label>
          </div>

          {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">{notice}</p>}
          {error && <MarketError message={error.message} retry={() => void mutate()} />}
          {!error && !data && <p role="status" className="text-sm text-muted-foreground">Cargando existencias…</p>}
          {data?.rows.length === 0 && <p className="text-sm text-muted-foreground">No hay productos para los filtros seleccionados.</p>}
          {Boolean(data?.rows.length) && (
            <ul className="grid gap-2">
              {data?.rows.map((group) => {
                const id = [group.cropId, group.varietyId, group.unitId].join(':')
                const isExpanded = expanded === id
                const isCrit = group.severity === 'critical'
                const isLow = group.severity === 'low'
                return (
                  <li
                    key={id}
                    className={`overflow-hidden rounded-xl border ${
                      isCrit
                        ? 'border-red-300 dark:border-red-900'
                        : isLow
                          ? 'border-amber-300 dark:border-amber-800'
                          : 'border-border'
                    }`}
                  >
                    <button type="button" aria-expanded={isExpanded} onClick={() => setExpanded(isExpanded ? null : id)} className="flex w-full items-center gap-3 p-3 text-left hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-600 sm:px-4">
                      <span className="min-w-0 flex-1 break-words font-semibold">
                        <span className="flex flex-wrap items-center gap-2">
                          <span>{group.crop}</span>
                          {(isCrit || isLow) && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                isCrit
                                  ? 'bg-red-100 text-red-900 dark:bg-red-950/70 dark:text-red-200'
                                  : 'bg-amber-100 text-amber-950 dark:bg-amber-950/70 dark:text-amber-200'
                              }`}
                            >
                              <AlertTriangle className="size-3" aria-hidden />
                              {isCrit ? 'Stock crítico' : 'Stock bajo'}
                            </span>
                          )}
                          {group.hasNegativeLot && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-900 dark:bg-red-950/70 dark:text-red-200">
                              <AlertTriangle className="size-3" aria-hidden />
                              Lote con saldo negativo
                            </span>
                          )}
                        </span>
                        {group.variety && <span className="block text-sm font-normal text-muted-foreground">{group.variety}</span>}
                      </span>
                      <span className="max-w-[45%] break-words text-right text-sm font-semibold tabular-nums">
                        <span
                          className={
                            isCrit
                              ? 'text-red-700 dark:text-red-300'
                              : isLow
                                ? 'text-amber-800 dark:text-amber-300'
                                : 'text-emerald-800 dark:text-emerald-200'
                          }
                        >
                          {units(group.available)} {group.unit}
                        </span>
                        {group.threshold != null && alertConfig.enabled && (
                          <span className="block text-[11px] font-normal text-muted-foreground">
                            Mín. {units(group.threshold)}{group.isCustomThreshold ? ' *' : ''}
                          </span>
                        )}
                      </span>
                      <ChevronDown className={`size-4 shrink-0 text-muted-foreground ${isExpanded ? 'rotate-180' : ''}`} aria-hidden />
                    </button>
                    {isExpanded && (
                      <InventoryLots
                        group={group}
                        onAdjust={(lot) => setAdjusting({ group, lot })}
                        onConfigureThreshold={() => {
                          setConfigGroup(group)
                          setConfigOpen(true)
                        }}
                      />
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          <MarketPagination page={page} hasNext={data?.hasNext} selectPage={setPage} />
        </div>
        {adjusting && <AdjustInventory target={adjusting} onCancel={() => setAdjusting(null)} onSaved={saved} />}
        {configOpen && (
          <StockAlertConfigDialog
            config={alertConfig}
            targetGroup={configGroup}
            onClose={() => {
              setConfigOpen(false)
              setConfigGroup(null)
            }}
            onSaved={(msg) => {
              setConfigOpen(false)
              setConfigGroup(null)
              setNotice(msg)
            }}
          />
        )}
      </section>
    </div>
  )
}

function InventoryLots({
  group,
  onAdjust,
  onConfigureThreshold,
}: {
  group: MarketStockGroup
  onAdjust: (lot: MarketInventoryLot) => void
  onConfigureThreshold: () => void
}) {
  const [page, setPage] = useState(1)
  const [history, setHistory] = useState<string | null>(null)
  const { data, error, mutate } = useSWR<PageResult<MarketInventoryLot>>(
    marketInventoryApi + '?' + new URLSearchParams({
      view: 'lots', cropId: group.cropId, varietyId: group.varietyId ?? '', unitId: group.unitId, page: String(page),
    }), productionFetch,
  )

  return (
    <div className="grid gap-2 border-t border-border bg-muted/30 p-3 sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1 text-xs">
        <span className="text-muted-foreground">
          Mínimo de alerta para este producto:{' '}
          <strong className="text-foreground">
            {units(group.threshold ?? 5)} {group.unit}
          </strong>
          {group.isCustomThreshold ? ' (personalizado)' : ' (general)'}
        </span>
        <button type="button" onClick={onConfigureThreshold} className="inline-flex items-center gap-1 font-semibold text-[#2c6048] hover:underline dark:text-[#a8d5b3]">
          <Settings2 className="size-3.5" aria-hidden />
          Cambiar mínimo de alerta
        </button>
      </div>
      {error && <MarketError message={error.message} retry={() => void mutate()} />}
      {!data && !error && <p role="status" className="text-sm text-muted-foreground">Cargando lotes…</p>}
      {data?.rows.length === 0 && <p className="text-sm text-muted-foreground">No hay lotes para este producto.</p>}
      {data?.rows.map((lot) => (
        <div key={lot.id} className="grid gap-2 rounded-lg border border-border bg-background p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold">{receiptCode(lot.receiptNumber)} · {lot.shipmentCode}</p>
              <p className="text-xs text-muted-foreground">{formatTimestampDate(lot.receivedAt)}{lot.area && ` · ${lot.area}`}</p>
            </div>
            <p className="text-sm font-semibold tabular-nums">{units(lot.available)} {group.unit} <span className="font-normal text-muted-foreground">en el lote</span></p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {lot.isConvertedParent ? (
              <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
                Convertido a otra presentación
              </span>
            ) : (
              <button type="button" className={marketUi.button} onClick={() => onAdjust(lot)}><SlidersHorizontal className="size-4" aria-hidden /> Ajustar stock</button>
            )}
            {Number(lot.available) > 0 && <Link className={marketUi.button} href={`/agro-market?seccion=ventas&lote=${encodeURIComponent(lot.id)}`} prefetch={false}>Registrar venta</Link>}
            {lot.adjustmentCount > 0 && (
              <button type="button" className={marketUi.button} aria-expanded={history === lot.id} onClick={() => setHistory(history === lot.id ? null : lot.id)}>
                Historial de ajustes ({lot.adjustmentCount})
              </button>
            )}
          </div>
          {history === lot.id && <AdjustmentHistory lot={lot} unit={group.unit} />}
        </div>
      ))}
      <MarketPagination page={page} hasNext={data?.hasNext} selectPage={setPage} />
    </div>
  )
}

function AdjustmentHistory({ lot, unit }: { lot: MarketInventoryLot; unit: string }) {
  const [page, setPage] = useState(1)
  const { data, error, mutate } = useSWR<PageResult<MarketInventoryAdjustment>>(
    marketInventoryApi + '?' + new URLSearchParams({ view: 'adjustments', itemId: lot.id, page: String(page) }), productionFetch,
  )

  return (
    <div className="grid gap-2 border-t border-border pt-2 text-sm">
      {error && <MarketError message={error.message} retry={() => void mutate()} />}
      {!data && !error && <p role="status" className="text-muted-foreground">Cargando ajustes…</p>}
      {data?.rows.map((adjustment) => (
        <div key={adjustment.id} className="rounded-lg bg-muted/50 px-3 py-2">
          <p className="font-medium">De {units(adjustment.quantityBefore)} a {units(adjustment.quantityAfter)} {unit}</p>
          <p className="break-words">{adjustment.reason}</p>
          <p className="text-xs text-muted-foreground">
            <time dateTime={adjustment.createdAt}>{adjustmentDate.format(new Date(adjustment.createdAt))}</time>
            {' · '}{adjustment.createdBy === 'admin' ? 'Administración' : 'Agro Market'}
          </p>
        </div>
      ))}
      <MarketPagination page={page} hasNext={data?.hasNext} selectPage={setPage} />
    </div>
  )
}

function AdjustInventory({ target, onCancel, onSaved }: {
  target: AdjustmentTarget; onCancel: () => void; onSaved: (adjustment: MarketInventoryAdjustment) => void
}) {
  const [quantity, setQuantity] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [staleConflict, setStaleConflict] = useState(false)
  const [error, setError] = useState('')
  const replay = useRef<{ draft: string; id: string } | null>(null)
  const { group, lot } = target

  async function save() {
    if (busy || staleConflict) return
    const input = { receptionItemId: lot.id, expectedQuantity: lot.available, countedQuantity: decimalInput(quantity), reason: reason.trim() }
    if (cents(input.countedQuantity) === null || !input.reason) {
      setError('Indica la cantidad contada, con hasta dos decimales, y el motivo del ajuste.')
      return
    }
    const draft = JSON.stringify(input)
    if (replay.current?.draft !== draft) replay.current = { draft, id: createRequestId() }
    setBusy(true)
    setError('')
    try {
      const adjustment = await productionFetch<MarketInventoryAdjustment>(marketInventoryApi, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...input, requestId: replay.current.id }),
      })
      onSaved(adjustment)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo guardar el ajuste de inventario.')
      if (failure instanceof ApiError && (failure.status === 409 || failure.status === 404)) {
        setStaleConflict(true)
        void invalidateProduction(marketInventoryApi)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <MarketDialog title="Ajustar stock del lote" action={staleConflict ? 'Cerrar y actualizar' : 'Guardar ajuste'} busy={busy} onCancel={onCancel} onConfirm={() => (staleConflict ? onCancel() : void save())}>
      <p className="font-medium">{[group.crop, group.variety, receiptCode(lot.receiptNumber), lot.shipmentCode].filter(Boolean).join(' · ')}</p>
      <p className="text-muted-foreground">Saldo registrado de <strong className="text-foreground">{units(lot.available)} {group.unit}</strong>.</p>
      <label className="grid gap-1 font-medium">
        Cantidad contada ({group.unit})
        <input inputMode="decimal" className={marketUi.input} value={quantity} maxLength={13} disabled={busy} onChange={(event) => setQuantity(event.target.value)} />
      </label>
      <label className="grid gap-1 font-medium">
        Motivo del ajuste
        <textarea className={marketUi.input} value={reason} rows={2} maxLength={500} disabled={busy} onChange={(event) => setReason(event.target.value)} />
      </label>
      {error && <MarketError message={error} />}
    </MarketDialog>
  )
}
