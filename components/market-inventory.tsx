'use client'

import Link from 'next/link'
import { useDeferredValue, useRef, useState } from 'react'
import { ChevronDown, Package, Search, SlidersHorizontal } from 'lucide-react'
import useSWR from 'swr'
import { MarketDialog, MarketError, MarketPagination, marketUi } from '@/components/market-ui'
import { cents, decimalInput, marketInventoryApi, receiptCode, units, type MarketInventoryAdjustment, type MarketInventoryLot, type MarketStockGroup, type PageResult } from '@/lib/market-data'
import { ApiError, createRequestId, formatTimestampDate, invalidateProduction, productionFetch } from '@/lib/production-client'

type AdjustmentTarget = { lot: MarketInventoryLot; group: MarketStockGroup }

const adjustmentDate = new Intl.DateTimeFormat('es-EC', {
  timeZone: 'America/Guayaquil', dateStyle: 'short', timeStyle: 'short',
})

export function MarketInventory() {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('available')
  const [page, setPage] = useState(1)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [adjusting, setAdjusting] = useState<AdjustmentTarget | null>(null)
  const [notice, setNotice] = useState('')
  const search = useDeferredValue(query)
  const { data, error, mutate } = useSWR<PageResult<MarketStockGroup>>(
    marketInventoryApi + '?' + new URLSearchParams({ page: String(page), q: search, status }), productionFetch,
  )

  function saved(adjustment: MarketInventoryAdjustment) {
    if (!adjusting) return
    setNotice(`Ajuste guardado en ${receiptCode(adjusting.lot.receiptNumber)}. Nuevo saldo del lote: ${units(adjustment.quantityAfter)} ${adjusting.group.unit}.`)
    setAdjusting(null)
    void invalidateProduction(marketInventoryApi, '/api/market-sales', '/api/admin/operations', '/api/admin/audit')
  }

  return (
    <section className={`${marketUi.panel} overflow-hidden`} aria-labelledby="market-inventory-heading">
      <header className={marketUi.header}>
        <h3 id="market-inventory-heading" className="flex items-center gap-2 font-semibold">
          <Package className="size-5 text-emerald-700 dark:text-emerald-300" aria-hidden /> Existencias por producto
        </h3>
      </header>
      <div className="grid gap-4 p-4 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <label className="grid gap-1 text-sm font-medium">
            Buscar en el inventario
            <span className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" aria-hidden />
              <input type="search" value={query} maxLength={120} placeholder="Producto, variedad o unidad" className={`${marketUi.input} pl-9`} onChange={(event) => { setQuery(event.target.value); setPage(1) }} />
            </span>
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Estado del stock
            <select value={status} className={marketUi.input} onChange={(event) => { setStatus(event.target.value); setPage(1) }}>
              <option value="available">Con existencias</option>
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
              return (
                <li key={id} className="overflow-hidden rounded-xl border border-border">
                  <button type="button" aria-expanded={isExpanded} onClick={() => setExpanded(isExpanded ? null : id)} className="flex w-full items-center gap-3 p-3 text-left hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-600 sm:px-4">
                    <span className="min-w-0 flex-1 break-words font-semibold">
                      {group.crop}
                      {group.variety && <span className="block text-sm font-normal text-muted-foreground">{group.variety}</span>}
                    </span>
                    <span className="max-w-[45%] break-words text-right text-sm font-semibold tabular-nums text-emerald-800 dark:text-emerald-200">
                      {units(group.available)} {group.unit}
                    </span>
                    <ChevronDown className={`size-4 shrink-0 text-muted-foreground ${isExpanded ? 'rotate-180' : ''}`} aria-hidden />
                  </button>
                  {isExpanded && <InventoryLots group={group} onAdjust={(lot) => setAdjusting({ group, lot })} />}
                </li>
              )
            })}
          </ul>
        )}
        <MarketPagination page={page} hasNext={data?.hasNext} selectPage={setPage} />
      </div>
      {adjusting && <AdjustInventory target={adjusting} onCancel={() => setAdjusting(null)} onSaved={saved} />}
    </section>
  )
}

function InventoryLots({ group, onAdjust }: { group: MarketStockGroup; onAdjust: (lot: MarketInventoryLot) => void }) {
  const [page, setPage] = useState(1)
  const [history, setHistory] = useState<string | null>(null)
  const { data, error, mutate } = useSWR<PageResult<MarketInventoryLot>>(
    marketInventoryApi + '?' + new URLSearchParams({
      view: 'lots', cropId: group.cropId, varietyId: group.varietyId ?? '', unitId: group.unitId, page: String(page),
    }), productionFetch,
  )

  return (
    <div className="grid gap-2 border-t border-border bg-muted/30 p-3 sm:px-4">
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
          <div className="flex flex-wrap gap-2">
            <button type="button" className={marketUi.button} onClick={() => onAdjust(lot)}><SlidersHorizontal className="size-4" aria-hidden /> Ajustar stock</button>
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
  const [error, setError] = useState('')
  const replay = useRef<{ draft: string; id: string } | null>(null)
  const { group, lot } = target

  async function save() {
    if (busy) return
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
      if (failure instanceof ApiError && (failure.status === 409 || failure.status === 404)) void invalidateProduction(marketInventoryApi)
    } finally {
      setBusy(false)
    }
  }

  return (
    <MarketDialog title="Ajustar stock del lote" action="Guardar ajuste" busy={busy} onCancel={onCancel} onConfirm={() => void save()}>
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
