'use client'

import Link from 'next/link'
import { useState } from 'react'
import useSWR from 'swr'
import { Download, FileText, Image as ImageIcon, RefreshCw } from 'lucide-react'
import { ReceiptPhotoModal } from '@/components/receipt-photo-field'
import { ShipmentReportModal } from '@/components/shipment-report-modal'
import { WorkspaceError, workspaceUi } from '@/components/workspace-ui'
import type { getAdminOperations } from '@/lib/admin-service'
import { formatDate, formatTimestampDate, productionFetch } from '@/lib/production-client'
import { units } from '@/lib/production-format'
import { shipmentStatusLabels } from '@/lib/shipment-status'

type Operations = Awaited<ReturnType<typeof getAdminOperations>>

const sections = [
  ['integridad', 'Integridad'],
  ['despachos', 'Despachos'],
  ['informes', 'Informes de despacho'],
  ['anulaciones', 'Cancelados'],
  ['papelera', 'Papelera'],
] as const

const severityLabels = { ok: 'Sin incidencias', warning: 'Revisar', error: 'Inconsistencia' }
const severityStyles = {
  ok: 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200',
  warning: 'bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200',
  error: 'bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-200',
}

export function AdminOperationsPanel() {
  const { data, error, mutate } = useSWR<Operations>('/api/admin/operations', productionFetch)
  const [section, setSection] = useState<(typeof sections)[number][0]>('integridad')
  const [reportQuery, setReportQuery] = useState('')
  const [openedShipment, setOpenedShipment] = useState<string | null>(null)
  const [photo, setPhoto] = useState<{ url: string; title: string; fileName?: string | null; heading: string } | null>(null)

  if (error) return <WorkspaceError message={error.message} retry={() => void mutate()} />
  if (!data) return <p role="status" className="text-sm text-muted-foreground">Cargando operaciones…</p>

  const query = reportQuery.trim().toLocaleLowerCase('es')
  const reports = data.shipmentReports.filter((report) => [
    report.reportCode, report.title, report.summary, report.payload.shipmentCode,
    ...report.payload.lines.map((line) => line.cropName),
  ].some((value) => value?.toLocaleLowerCase('es').includes(query)))

  return <div className="grid gap-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <nav className="flex flex-wrap gap-2" aria-label="Operaciones">
        {sections.map(([id, name]) => <button key={id} type="button" aria-pressed={section === id} className={section === id ? workspaceUi.primary : workspaceUi.button} onClick={() => setSection(id)}>{name}</button>)}
      </nav>
      <button type="button" className={workspaceUi.button} onClick={() => void mutate()}><RefreshCw className="size-4" aria-hidden="true" /> Actualizar</button>
    </div>

    {section === 'integridad' && <ul className="grid gap-3 md:grid-cols-2">
      {data.integrityChecks.map((check) => <li key={check.id} className={`${workspaceUi.panel} grid content-start gap-2 p-4`}>
        <h3 className="font-semibold">{check.title}</h3>
        <p className="text-sm text-muted-foreground">{check.description}</p>
        <p className={`justify-self-start rounded-lg px-2.5 py-1 text-xs font-semibold ${severityStyles[check.severity]}`}>{severityLabels[check.severity]}{check.count > 0 && ` · ${check.count}`}</p>
        {check.samples.length > 0 && <ul className="list-inside list-disc text-sm">{check.samples.map((sample, index) => <li key={`${sample}-${index}`}>{sample}</li>)}</ul>}
      </li>)}
    </ul>}

    {section === 'despachos' && <section className={workspaceUi.panel}>
      <h3 className={`${workspaceUi.header} font-semibold`}>Despachos recientes ({data.shipments.length})</h3>
      <div className="grid gap-3 p-4 md:grid-cols-2">
        {data.shipments.length === 0 && <p className="text-sm text-muted-foreground">Aún no hay despachos registrados.</p>}
        {data.shipments.map((shipment) => <article key={shipment.id} className="grid content-start gap-3 rounded-xl border border-border p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-semibold">{shipment.code}</h4>
            <p className="text-muted-foreground">{formatDate(shipment.date)} · {shipmentStatusLabels[shipment.status] ?? shipment.status}</p>
          </div>
          <ul className="grid gap-1.5">
            {shipment.items.map((item) => <li key={item.id} className="flex flex-wrap justify-between gap-2 border-b border-border/60 pb-1.5">
              <span>{item.crop}{item.variety && ` · ${item.variety}`}</span><strong>{units(item.quantity)} {item.unit}</strong>
            </li>)}
          </ul>
          {shipment.notes && <p className="text-muted-foreground">{shipment.notes}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={workspaceUi.button} onClick={() => setOpenedShipment(shipment.id)}><FileText className="size-4" aria-hidden="true" /> Ver informe</button>
            {shipment.photoUrl && <button type="button" className={workspaceUi.button} onClick={() => setPhoto({
              url: shipment.photoUrl!, title: shipment.code, fileName: shipment.noteImageName, heading: 'Foto del despacho',
            })}><ImageIcon className="size-4" aria-hidden="true" /> Ver foto</button>}
          </div>
        </article>)}
      </div>
    </section>}

    {section === 'informes' && <section className={workspaceUi.panel}>
      <div className={workspaceUi.header}>
        <label className="grid max-w-md gap-1 text-sm font-semibold">Buscar informes
          <input className={workspaceUi.input} type="search" value={reportQuery} onChange={(event) => setReportQuery(event.target.value)} placeholder="Código de despacho, informe o cultivo" />
        </label>
      </div>
      <ul className="grid gap-3 p-4">
        {reports.length === 0 && <li className="text-sm text-muted-foreground">No hay informes de despacho para esta búsqueda.</li>}
        {reports.map((report) => <li key={report.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-3 text-sm">
          <div>
            <p className="font-semibold">{report.reportCode} · {report.payload.shipmentCode}</p>
            <p className="text-muted-foreground">{formatDate(report.payload.shipmentDate)}{report.summary && ` · ${report.summary}`}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={workspaceUi.button} onClick={() => setOpenedShipment(report.shipmentId)}><FileText className="size-4" aria-hidden="true" /> Ver informe</button>
            <a href={report.pdfUrl} download className={workspaceUi.button}><Download className="size-4" aria-hidden="true" /> PDF</a>
          </div>
        </li>)}
      </ul>
    </section>}

    {section === 'anulaciones' && <section className={workspaceUi.panel}>
      <h3 className={`${workspaceUi.header} font-semibold`}>Despachos cancelados ({data.cancelledShipments.length})</h3>
      <ul className="grid gap-3 p-4">
        {data.cancelledShipments.length === 0 && <li className="text-sm text-muted-foreground">No hay despachos cancelados.</li>}
        {data.cancelledShipments.map((shipment) => <li key={shipment.id} className="rounded-xl border border-border p-3 text-sm">
          <p className="font-semibold">{shipment.code} · {formatDate(shipment.date)}</p>
          <p className="text-muted-foreground">Actualizado {formatTimestampDate(shipment.updatedAt)}{shipment.createdBy && ` · Registrado por ${shipment.createdBy}`}</p>
          {shipment.notes && <p className="mt-1">{shipment.notes}</p>}
        </li>)}
      </ul>
    </section>}

    {section === 'papelera' && <section className={workspaceUi.panel}>
      <div className={`${workspaceUi.header} flex flex-wrap items-center justify-between gap-2`}>
        <h3 className="font-semibold">Registros recuperables ({data.trashEntries.length})</h3>
        <Link href="/lodana?seccion=papelera" className={workspaceUi.button}>Abrir papelera de Producción</Link>
      </div>
      {data.trashEntries.length === 0 ? <p className="p-4 text-sm text-muted-foreground">La papelera está vacía.</p> :
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className={workspaceUi.tableHead}>
              {['Tipo de registro', 'ID', 'Eliminado por', 'Fecha de eliminación', 'Recuperable hasta'].map((title) => <th key={title} scope="col" className="p-3">{title}</th>)}
            </tr></thead>
            <tbody>
              {data.trashEntries.map((row) => <tr key={row.id} className={workspaceUi.row}>
                <td className="p-3">{row.entityType}</td>
                <td className="p-3 font-mono text-xs">{row.entityId}</td>
                <td className="p-3">{row.deletedBy ?? '—'}</td>
                <td className="p-3">{formatTimestampDate(row.deletedAt)}</td>
                <td className="p-3">{formatTimestampDate(row.purgeAt)}</td>
              </tr>)}
            </tbody>
          </table>
        </div>}
    </section>}

    <ShipmentReportModal shipmentId={openedShipment} onClose={() => setOpenedShipment(null)} />
    <ReceiptPhotoModal receipt={photo} onClose={() => setPhoto(null)} />
  </div>
}
