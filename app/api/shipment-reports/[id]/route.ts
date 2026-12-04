import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ProductionError, productionError, requireProfile } from '@/lib/production-api'
import {
  serializeShipmentReport,
  shipmentReportSelect,
} from '@/lib/shipment-reports'

type RouteContext = { params: Promise<{ id: string }> }

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    await requireProfile(['production', 'admin'])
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
