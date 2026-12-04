'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Bell,
  BellRing,
  Check,
  CheckCheck,
  ChevronRight,
  Settings2,
  X,
} from 'lucide-react'
import useSWR from 'swr'
import { MarketDialog, MarketError, marketUi } from '@/components/market-ui'
import {
  decimalInput,
  marketInventoryApi,
  units,
  type MarketStockAlertItem,
  type MarketStockAlertsResponse,
  type MarketStockGroup,
} from '@/lib/market-data'
import { invalidateProduction, productionFetch } from '@/lib/production-client'

export const marketAlertsApi = `${marketInventoryApi}?view=alerts`

const seenTimeFmt = new Intl.DateTimeFormat('es-EC', {
  timeZone: 'America/Guayaquil',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

function fmtSeenTime(iso: string | null) {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : seenTimeFmt.format(d)
}

export function MarketStockAlertBell() {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'unread' | 'all'>('unread')
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [configOpen, setConfigOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const { data, mutate } = useSWR<MarketStockAlertsResponse>(marketAlertsApi, productionFetch, {
    keepPreviousData: true,
    refreshInterval: 30_000,
  })

  useEffect(() => {
    if (!open) return
    function onPointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const config = data?.config ?? { enabled: true, defaultThreshold: 5, overrides: {} }
  const alerts = data?.alerts ?? []
  const unreadCount = config.enabled ? (data?.unreadCount ?? 0) : 0
  const hasUnreadCritical = config.enabled && (data?.unreadCriticalCount ?? 0) > 0
  const visibleAlerts = tab === 'unread' ? alerts.filter((a) => !a.seen) : alerts

  async function markSeen(item: MarketStockAlertItem) {
    if (busyKey) return
    setBusyKey(item.groupKey)
    try {
      await productionFetch(marketInventoryApi, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'mark_seen',
          groupKey: item.groupKey,
          available: Number(item.available),
        }),
      })
      await mutate()
      void invalidateProduction(marketInventoryApi)
    } finally {
      setBusyKey(null)
    }
  }

  async function markAllSeen() {
    if (busyKey) return
    const pending = alerts.filter((a) => !a.seen)
    if (!pending.length) return
    setBusyKey('__all__')
    try {
      await productionFetch(marketInventoryApi, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'mark_all_seen',
          items: pending.map((a) => ({
            groupKey: a.groupKey,
            available: Number(a.available),
          })),
        }),
      })
      await mutate()
      void invalidateProduction(marketInventoryApi)
    } finally {
      setBusyKey(null)
    }
  }

  const BellIcon = unreadCount > 0 ? BellRing : Bell

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label={
          unreadCount > 0
            ? `Alertas de existencias (${unreadCount} sin ver)`
            : 'Alertas de existencias'
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        title={
          unreadCount > 0
            ? `${unreadCount} alerta(s) de stock bajo sin ver`
            : 'Alertas de stock bajo'
        }
        onClick={() => {
          setOpen((prev) => {
            const next = !prev
            if (next) setTab(unreadCount > 0 ? 'unread' : 'all')
            return next
          })
        }}
        className={`relative rounded-xl p-2 transition focus:outline-none focus:ring-2 focus:ring-[#b8d8bf] ${
          unreadCount > 0
            ? hasUnreadCritical
              ? 'bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/50 dark:text-red-300 dark:hover:bg-red-950/80'
              : 'bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-950/80'
            : 'text-muted-foreground hover:bg-[#e9f1ea] hover:text-foreground dark:hover:bg-[#223027]'
        }`}
      >
        <BellIcon className="size-5" aria-hidden />
        {unreadCount > 0 && (
          <span
            className={`absolute -right-0.5 -top-0.5 flex min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-5 text-white shadow-sm ${
              hasUnreadCritical ? 'bg-red-600' : 'bg-amber-600'
            }`}
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Centro de alertas de existencias"
          className="absolute right-0 top-full z-50 mt-2 w-[min(24rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-border bg-background shadow-2xl"
        >
          <header className="flex items-center justify-between gap-2 border-b border-border bg-muted/35 px-4 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold">Alertas de stock</h3>
                {unreadCount > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      hasUnreadCritical
                        ? 'bg-red-100 text-red-900 dark:bg-red-950/70 dark:text-red-200'
                        : 'bg-amber-100 text-amber-950 dark:bg-amber-950/70 dark:text-amber-200'
                    }`}
                  >
                    {unreadCount} sin ver
                  </span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                {config.enabled
                  ? `Mínimo general: ${units(config.defaultThreshold)}`
                  : 'Alertas desactivadas'}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                title="Configurar mínimos de alerta"
                aria-label="Configurar mínimos de alerta"
                onClick={() => {
                  setOpen(false)
                  setConfigOpen(true)
                }}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <Settings2 className="size-4" aria-hidden />
              </button>
              <button
                type="button"
                aria-label="Cerrar alertas"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
          </header>

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/15 px-3 py-2">
            <div className="inline-flex rounded-lg border border-border bg-background p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setTab('unread')}
                className={`rounded-md px-2.5 py-1 font-semibold transition ${
                  tab === 'unread'
                    ? 'bg-[#2c6048] text-white'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Sin ver ({unreadCount})
              </button>
              <button
                type="button"
                onClick={() => setTab('all')}
                className={`rounded-md px-2.5 py-1 font-semibold transition ${
                  tab === 'all'
                    ? 'bg-[#2c6048] text-white'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Todas ({alerts.length})
              </button>
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => void markAllSeen()}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-[#2c6048] transition hover:bg-emerald-50 disabled:opacity-50 dark:text-[#a8d5b3] dark:hover:bg-emerald-950/40"
              >
                <CheckCheck className="size-3.5" aria-hidden />
                {busyKey === '__all__' ? 'Marcando…' : 'Marcar todas vistas'}
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto overscroll-contain">
            {!config.enabled ? (
              <p className="p-5 text-center text-xs text-muted-foreground">
                Las alertas de stock bajo están desactivadas. Actívalas desde el botón de configuración.
              </p>
            ) : visibleAlerts.length === 0 ? (
              <div className="grid justify-items-center gap-1.5 p-6 text-center">
                <Check className="size-7 text-emerald-600 dark:text-emerald-400" aria-hidden />
                <p className="text-sm font-semibold">
                  {tab === 'unread' ? 'Sin alertas pendientes' : 'Todo el stock está al día'}
                </p>
                <p className="text-xs text-muted-foreground">
                  {tab === 'unread' && alerts.length > 0
                    ? `Ya marcaste como vistas las ${alerts.length} alerta(s) activas.`
                    : 'No hay productos por debajo del mínimo configurado.'}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {visibleAlerts.map((item) => {
                  const isCrit = item.severity === 'critical'
                  const isBusy = busyKey === item.groupKey
                  return (
                    <li
                      key={item.groupKey}
                      className={`grid gap-2 px-4 py-3 text-xs transition ${
                        item.seen
                          ? 'bg-background opacity-75'
                          : isCrit
                            ? 'bg-red-50/60 dark:bg-red-950/20'
                            : 'bg-amber-50/55 dark:bg-amber-950/15'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground">
                            {item.crop}
                            {item.variety ? ` · ${item.variety}` : ''}
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            Mínimo configurado: {units(item.threshold)} {item.unit}
                            {item.isCustomThreshold ? ' (personalizado)' : ''}
                          </p>
                        </div>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                            isCrit
                              ? 'bg-red-100 text-red-900 dark:bg-red-950/70 dark:text-red-200'
                              : 'bg-amber-100 text-amber-950 dark:bg-amber-950/70 dark:text-amber-200'
                          }`}
                        >
                          <AlertTriangle className="size-3" aria-hidden />
                          {units(item.available)} {item.unit}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        {item.seen ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                            <Check className="size-3" aria-hidden />
                            Vista{item.seenAt ? ` · ${fmtSeenTime(item.seenAt)}` : ''}
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => void markSeen(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#c7d8ca] bg-background px-2.5 py-1 text-[11px] font-semibold text-[#1f4834] transition hover:bg-emerald-50 disabled:opacity-50 dark:border-[#34453a] dark:text-[#c9e7d0] dark:hover:bg-emerald-950/40"
                          >
                            <Check className="size-3" aria-hidden />
                            {isBusy ? 'Marcando…' : 'Marcar como vista'}
                          </button>
                        )}
                        <Link
                          href="/agro-market?seccion=inventario&estado=low"
                          prefetch={false}
                          onClick={() => setOpen(false)}
                          className="text-[11px] font-semibold text-muted-foreground hover:text-foreground hover:underline"
                        >
                          Ver lote
                        </Link>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <footer className="flex items-center justify-between border-t border-border bg-muted/25 px-4 py-2.5">
            <Link
              href="/agro-market?seccion=inventario&estado=low"
              prefetch={false}
              onClick={() => setOpen(false)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2c6048] hover:underline dark:text-[#a8d5b3]"
            >
              Ir a Inventario (stock bajo)
              <ChevronRight className="size-3.5" aria-hidden />
            </Link>
          </footer>
        </div>
      )}

      {configOpen && (
        <StockAlertConfigDialog
          config={config}
          onClose={() => setConfigOpen(false)}
          onSaved={() => {
            setConfigOpen(false)
            void mutate()
          }}
        />
      )}
    </div>
  )
}

export function MarketLowStockBanner({
  compact = false,
  onConfigure,
  onSelectFilterLow,
}: {
  compact?: boolean
  onConfigure?: () => void
  onSelectFilterLow?: () => void
}) {
  const [busy, setBusy] = useState(false)
  const { data, mutate } = useSWR<MarketStockAlertsResponse>(marketAlertsApi, productionFetch, {
    keepPreviousData: true,
  })

  if (!data || !data.config.enabled || data.unreadCount === 0) return null

  const unreadAlerts = data.alerts.filter((a) => !a.seen)
  const hasCritical = data.unreadCriticalCount > 0
  const visible = unreadAlerts.slice(0, compact ? 4 : 6)
  const remaining = unreadAlerts.length - visible.length

  async function markAllSeen() {
    if (busy || !unreadAlerts.length) return
    setBusy(true)
    try {
      await productionFetch(marketInventoryApi, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'mark_all_seen',
          items: unreadAlerts.map((a) => ({
            groupKey: a.groupKey,
            available: Number(a.available),
          })),
        }),
      })
      await mutate()
      void invalidateProduction(marketInventoryApi)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      role="status"
      aria-label="Alertas de existencias bajas en Agro Market"
      className={`rounded-2xl border-2 p-4 shadow-sm sm:p-5 ${
        hasCritical
          ? 'border-red-300 bg-red-50/85 dark:border-red-900 dark:bg-red-950/30'
          : 'border-amber-300 bg-amber-50/90 dark:border-amber-800 dark:bg-amber-950/30'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span
            className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${
              hasCritical
                ? 'bg-red-200 text-red-900 dark:bg-red-900/70 dark:text-red-100'
                : 'bg-amber-200 text-amber-900 dark:bg-amber-900/70 dark:text-amber-100'
            }`}
          >
            <BellRing className="size-5" aria-hidden />
          </span>
          <div>
            <h3
              className={`text-sm font-bold sm:text-base ${
                hasCritical
                  ? 'text-red-950 dark:text-red-100'
                  : 'text-amber-950 dark:text-amber-100'
              }`}
            >
              {data.unreadCount === 1
                ? 'Alerta de stock bajo: 1 producto por agotarse'
                : `Alerta de stock bajo: ${data.unreadCount} productos por agotarse`}
            </h3>
            <p className="text-xs text-muted-foreground">
              {hasCritical
                ? `${data.unreadCriticalCount} en nivel crítico · Mínimo general: ${units(data.config.defaultThreshold)}`
                : `Productos en o por debajo de su mínimo configurado (general: ${units(data.config.defaultThreshold)}).`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void markAllSeen()}
            className={marketUi.button}
          >
            <CheckCheck className="size-4" aria-hidden />
            {busy ? 'Marcando…' : 'Marcar vistas'}
          </button>
          {onConfigure && (
            <button type="button" onClick={onConfigure} className={marketUi.button}>
              <Settings2 className="size-4" aria-hidden />
              Configurar mínimos
            </button>
          )}
          {onSelectFilterLow ? (
            <button
              type="button"
              onClick={onSelectFilterLow}
              className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-[#2c6048] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#234d39]"
            >
              Filtrar stock bajo
              <ChevronRight className="size-3.5" aria-hidden />
            </button>
          ) : (
            <Link
              href="/agro-market?seccion=inventario&estado=low"
              prefetch={false}
              className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-[#2c6048] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#234d39]"
            >
              Ver en inventario
              <ChevronRight className="size-3.5" aria-hidden />
            </Link>
          )}
        </div>
      </div>

      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {visible.map((item) => {
          const isCrit = item.severity === 'critical'
          return (
            <li
              key={item.groupKey}
              className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-white/90 px-3 py-2 text-xs dark:bg-[#18211c]"
            >
              <div className="min-w-0">
                <p className="truncate font-semibold text-foreground">
                  {item.crop}
                  {item.variety ? ` · ${item.variety}` : ''}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Mínimo alerta: {units(item.threshold)} {item.unit}
                  {item.isCustomThreshold ? ' (personalizado)' : ''}
                </p>
              </div>
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ${
                  isCrit
                    ? 'bg-red-100 text-red-900 dark:bg-red-950/70 dark:text-red-200'
                    : 'bg-amber-100 text-amber-950 dark:bg-amber-950/70 dark:text-amber-200'
                }`}
              >
                <AlertTriangle className="size-3" aria-hidden />
                {units(item.available)} {item.unit}
              </span>
            </li>
          )
        })}
      </ul>
      {remaining > 0 && (
        <p className="mt-2 text-xs font-medium text-muted-foreground">
          Y {remaining} producto(s) más con existencias bajas sin ver.
        </p>
      )}
    </section>
  )
}

export function StockAlertConfigDialog({
  config,
  targetGroup,
  onClose,
  onSaved,
}: {
  config: MarketStockAlertsResponse['config']
  targetGroup?: MarketStockGroup | null
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const isGroupMode = Boolean(targetGroup)
  const groupKey = targetGroup
    ? `${targetGroup.cropId}:${targetGroup.varietyId ?? ''}:${targetGroup.unitId}`
    : null
  const [enabled, setEnabled] = useState(config.enabled)
  const [thresholdInput, setThresholdInput] = useState(
    targetGroup
      ? String(targetGroup.threshold ?? config.defaultThreshold)
      : String(config.defaultThreshold),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(resetToDefault = false) {
    if (busy) return
    setError('')
    let numeric: number | null = null
    if (!resetToDefault) {
      const normalized = decimalInput(thresholdInput)
      const parsed = Number(normalized)
      if (!normalized || !Number.isFinite(parsed) || parsed < 0 || parsed > 100000) {
        setError('Ingresa una cantidad válida entre 0 y 100.000 (usa 0 para no alertar).')
        return
      }
      numeric = Math.round(parsed * 100) / 100
    }

    setBusy(true)
    try {
      const body = isGroupMode
        ? { groupKey, groupThreshold: resetToDefault ? null : numeric }
        : { enabled, defaultThreshold: numeric }
      await productionFetch(marketInventoryApi, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      void invalidateProduction(marketInventoryApi, '/api/admin/operations', '/api/admin/overview')
      onSaved(
        isGroupMode
          ? resetToDefault
            ? `Se restableció el mínimo de alerta de ${targetGroup!.crop} al valor general (${units(config.defaultThreshold)}).`
            : `Alerta de ${targetGroup!.crop} actualizada: avisar cuando queden ${units(numeric!)} ${targetGroup!.unit} o menos.`
          : enabled
            ? `Alertas activadas: se avisará cuando un producto llegue a ${units(numeric!)} o menos.`
            : 'Alertas de stock bajo desactivadas.',
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la configuración de alertas.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <MarketDialog
      title={
        isGroupMode
          ? `Mínimo de alerta · ${targetGroup!.crop}`
          : 'Configurar alertas de stock bajo'
      }
      action="Guardar configuración"
      busy={busy}
      onCancel={onClose}
      onConfirm={() => void save(false)}
    >
      {isGroupMode && targetGroup ? (
        <>
          <p className="text-muted-foreground">
            Define con cuántas existencias de{' '}
            <strong className="text-foreground">
              {targetGroup.crop}
              {targetGroup.variety ? ` (${targetGroup.variety})` : ''} en {targetGroup.unit}
            </strong>{' '}
            quieres recibir la alerta de stock bajo.
          </p>
          <label className="grid gap-1 font-medium">
            Avisar cuando queden ({targetGroup.unit}) o menos
            <input
              inputMode="decimal"
              maxLength={10}
              value={thresholdInput}
              disabled={busy}
              onChange={(e) => setThresholdInput(e.target.value)}
              className={marketUi.input}
            />
          </label>
          {targetGroup.isCustomThreshold && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void save(true)}
              className="justify-self-start text-xs font-semibold text-[#2c6048] hover:underline dark:text-[#a8d5b3]"
            >
              Volver al mínimo general ({units(config.defaultThreshold)})
            </button>
          )}
        </>
      ) : (
        <>
          <p className="text-muted-foreground">
            Cuando las existencias disponibles de un producto en Agro Market lleguen a este mínimo o menos, se guardará una alerta en la campanita superior hasta que la marques como vista.
          </p>
          <label className="flex items-center gap-2 rounded-xl border border-border bg-muted/30 p-3 font-medium">
            <input
              type="checkbox"
              checked={enabled}
              disabled={busy}
              onChange={(e) => setEnabled(e.target.checked)}
              className="accent-emerald-700"
            />
            Activar alertas de stock bajo
          </label>
          <label className="grid gap-1 font-medium">
            Mínimo general por producto (cantidad)
            <input
              inputMode="decimal"
              maxLength={10}
              value={thresholdInput}
              disabled={busy || !enabled}
              onChange={(e) => setThresholdInput(e.target.value)}
              className={marketUi.input}
            />
            <span className="text-xs font-normal text-muted-foreground">
              También puedes fijar un mínimo distinto para cada producto desde su fila en Inventario.
            </span>
          </label>
        </>
      )}
      {error && <MarketError message={error} />}
    </MarketDialog>
  )
}
