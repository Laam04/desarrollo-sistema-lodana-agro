import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ProductionError, productionError, requireProfile } from '@/lib/production-api'
import {
  serializeShipmentReport,
  shipmentReportCode,
  shipmentReportSelect,
} from '@/lib/shipment-reports'

type RouteContext = { params: Promise<{ id: string }> }

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    await requireProfile(['production', 'reception', 'admin'])
    const { id } = await params
    const row = await prisma.shipmentReport.findUnique({
      where: { id },
      select: shipmentReportSelect,
    })
    if (!row) throw new ProductionError('Informe no encontrado.', 404)
    return NextResponse.json(serializeShipmentReport(row))
  } catch (error) {
    return productionError(error, 'No se pudo consultar el informe.')
  }
}

export async function PATCH(_request: Request, { params }: RouteContext) {
  try {
    const actor = await requireProfile(['production', 'admin'])
    const { id } = await params
    const existing = await prisma.shipmentReport.findUnique({
      where: { id },
      select: shipmentReportSelect,
    })
    if (!existing) throw new ProductionError('Informe no encontrado.', 404)
    if (existing.kind !== 'DISCREPANCY') {
      throw new ProductionError('Solo los informes de diferencias de Agro Market requieren confirmación de revisión.', 400)
    }

    if (existing.acknowledgedAt) {
      return NextResponse.json(serializeShipmentReport(existing))
    }

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.shipmentReport.update({
        where: { id },
        data: {
          acknowledgedAt: new Date(),
          acknowledgedBy: actor,
        },
        select: shipmentReportSelect,
      })
      await tx.auditLog.create({
        data: {
          entity: 'ShipmentReport',
          entityId: id,
          action: 'ACKNOWLEDGE',
          actor,
          afterJson: {
            reportCode: shipmentReportCode(saved.kind, saved.reportNumber),
            shipmentId: saved.shipmentId,
            acknowledgedAt: saved.acknowledgedAt?.toISOString(),
          },
        },
      })
      return saved
    })

    return NextResponse.json(serializeShipmentReport(updated))
  } catch (error) {
    return productionError(error, 'No se pudo marcar el informe como revisado.')
  }
}
