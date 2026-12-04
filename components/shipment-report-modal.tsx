'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { Download, Image as ImageIcon } from 'lucide-react'
import { ReceiptPhotoModal } from '@/components/receipt-photo-field'
import { WorkspaceDialog, WorkspaceError, workspaceUi } from '@/components/workspace-ui'
import { formatDate, productionFetch } from '@/lib/production-client'
import { units, usd } from '@/lib/production-format'
import type { ShipmentReportDto } from '@/lib/shipment-report-types'

async function loadDispatchReport(url: string) {
  const { rows } = await productionFetch<{ rows: ShipmentReportDto[] }>(url)
  if (rows[0]) return rows[0]
  const shipmentId = new URLSearchParams(url.split('?')[1]).get('shipmentId')
  return productionFetch<ShipmentReportDto>('/api/shipment-reports', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ shipmentId }),
  })
}

export function ShipmentReportModal({ shipmentId, onClose }: { shipmentId: string | null; onClose: () => void }) {
  return shipmentId ? <DispatchReport key={shipmentId} shipmentId={shipmentId} onClose={onClose} /> : null
}

function DispatchReport({ shipmentId, onClose }: { shipmentId: string; onClose: () => void }) {
  const [photoOpen, setPhotoOpen] = useState(false)
  const { data: report, error, mutate } = useSWR(
    `/api/shipment-reports?shipmentId=${encodeURIComponent(shipmentId)}`,
    loadDispatchReport,
  )
  const payload = report?.payload

  return <WorkspaceDialog title={report?.title ?? 'Informe de despacho'} onClose={onClose} className="max-w-3xl">
    {error ? <WorkspaceError message={error.message} retry={() => void mutate()} /> : !report || !payload ? (
      <p role="status" className="text-sm text-muted-foreground">Cargando el informe…</p>
    ) : (
      <div className="grid gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-semibold">{report.reportCode} · {formatDate(payload.shipmentDate)}</p>
            <p className="text-sm text-muted-foreground">{payload.origin} → {payload.destination}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {report.evidenceImageUrl && <button type="button" onClick={() => setPhotoOpen(true)} className={workspaceUi.button}><ImageIcon className="size-4" aria-hidden="true" /> Ver fotografía</button>}
            <a href={report.pdfUrl} download className={workspaceUi.primary}><Download className="size-4" aria-hidden="true" /> Descargar PDF</a>
          </div>
        </div>
        {payload.shipmentNotes && <p className="rounded-xl bg-muted p-3 text-sm">{payload.shipmentNotes}</p>}
        {payload.reportNotes && payload.reportNotes !== payload.shipmentNotes && <p className="rounded-xl bg-muted p-3 text-sm">{payload.reportNotes}</p>}
        <div className="flex flex-wrap justify-between gap-3 rounded-xl border border-border p-3 text-sm">
          <span>{payload.totalItemsCount} productos · {payload.shipmentStatusLabel}</span>
          <strong>Total estimado {usd(payload.estimatedTotalUsd)}</strong>
        </div>
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead><tr className={workspaceUi.tableHead}>
              <th scope="col" className="p-2.5">Producto</th>
              <th scope="col" className="p-2.5 text-right">Enviado</th>
              <th scope="col" className="p-2.5 text-right">Precio unitario</th>
              <th scope="col" className="p-2.5 text-right">Total estimado</th>
            </tr></thead>
            <tbody>
              {payload.lines.map((line) => <tr key={line.shipmentItemId} className={workspaceUi.row}>
                <td className="p-2.5">
                  <strong>{line.cropName}{line.varietyName && ` · ${line.varietyName}`}</strong>
                  {line.areaName && <p className="text-xs text-muted-foreground">{line.areaName}</p>}
                  {line.notes && <p className="text-xs text-muted-foreground">{line.notes}</p>}
                </td>
                <td className="whitespace-nowrap p-2.5 text-right">{units(line.quantitySent)} {line.unitName}</td>
                <td className="p-2.5 text-right">{usd(line.estimatedUnitPrice)}</td>
                <td className="p-2.5 text-right">{usd(line.estimatedTotalAmount)}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
        {payload.unitTotals.length > 0 && <dl className="flex flex-wrap gap-2 text-sm">
          {payload.unitTotals.map((unit) => <div key={unit.unitName} className="flex gap-1 rounded-lg bg-muted px-3 py-1.5">
            <dt>{unit.unitName}</dt><dd className="font-semibold">{units(unit.quantitySent)}</dd>
          </div>)}
        </dl>}
        {photoOpen && report.evidenceImageUrl && <ReceiptPhotoModal receipt={{
          url: report.evidenceImageUrl, title: payload.shipmentCode, fileName: report.evidenceImageName, heading: 'Foto adjunta del despacho',
        }} onClose={() => setPhotoOpen(false)} />}
      </div>
    )}
  </WorkspaceDialog>
}
