export type ShipmentReportKind = 'DISPATCH' | 'DISCREPANCY'

export type ShipmentReportLine = {
  shipmentItemId: string
  cropName: string
  varietyName: string | null
  areaName: string | null
  unitName: string
  quantitySent: string
  quantityReceived?: string
  quantityMissing?: string
  estimatedUnitPrice: string | null
  estimatedTotalAmount: string | null
  missingEstimatedAmount?: string | null
  notes: string | null
}

export type ShipmentReportUnitTotal = {
  unitName: string
  quantitySent: string
  quantityReceived?: string
  quantityMissing?: string
}

export type ShipmentReportPayload = {
  version: 1
  kind: ShipmentReportKind
  shipmentId: string
  shipmentCode: string
  shipmentDate: string
  shipmentStatus: string
  shipmentStatusLabel: string
  origin: string
  destination: string
  receiptNumber: number | null
  receiptCode: string | null
  closedWithDifferences: boolean
  hasNoteImage: boolean
  shipmentNotes: string | null
  reportNotes: string | null
  discrepancyReason: string | null
  lines: ShipmentReportLine[]
  unitTotals: ShipmentReportUnitTotal[]
  totalItemsCount: number
  affectedItemsCount: number
  estimatedTotalUsd: string
  missingEstimatedTotalUsd: string | null
  generatedAt: string
}

export type ShipmentReportSummaryDto = {
  id: string
  reportNumber: number
  reportCode: string
  kind: ShipmentReportKind
  title: string
  summary: string | null
  acknowledgedAt: string | null
  createdAt: string
  pdfUrl: string
  hasEvidenceImage?: boolean
  evidenceImageName?: string | null
  evidenceImageUrl?: string | null
}

export type ShipmentReportDto = ShipmentReportSummaryDto & {
  shipmentId: string
  receptionId: string | null
  notes: string | null
  payload: ShipmentReportPayload
  createdBy: string
  acknowledgedBy: string | null
  updatedAt: string
  shipment?: {
    id: string
    code: string
    date: string
    status: string
  }
}

export const DISCREPANCY_REASON_PRESETS = [
  'Llegó menos cantidad de la despachada',
  'Producto dañado o en mal estado en transporte',
  'Faltaron bultos, cajas o sacos en la entrega',
  'Diferencia de peso o conteo al recibir',
  'Entrega parcial pendiente de completar',
] as const
