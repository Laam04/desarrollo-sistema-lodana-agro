import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ProductionError, productionError, readBody, requireProfile, requireSession } from '@/lib/production-api'
import {
  ensureDispatchReportForShipment,
  serializeShipmentReport,
  shipmentReportSelect,
} from '@/lib/shipment-reports'

export async function GET(request: Request) {
  try {
    await requireProfile(['production', 'admin'])
    const params = new URL(request.url).searchParams
    const shipmentId = params.get('shipmentId')?.trim()
    const limitRaw = Number(params.get('limit') ?? 50)
    const take = Number.isFinite(limitRaw) ? Math.min(Math.max(1, Math.trunc(limitRaw)), 100) : 50

    const rows = await prisma.shipmentReport.findMany({
      where: { kind: 'DISPATCH', shipmentId, shipment: { deletedAt: null } },
      select: shipmentReportSelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: shipmentId ? 1 : take,
    })
    return NextResponse.json({ rows: rows.map(serializeShipmentReport) })
  } catch (error) {
    return productionError(error, 'No se pudieron consultar los informes de despacho.')
  }
}

export async function POST(request: Request) {
  try {
    const { actor } = await requireSession(['production', 'admin'])
    const { shipmentId } = await readBody(request, 4096)
    if (typeof shipmentId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(shipmentId)) {
      throw new ProductionError('Selecciona un despacho válido.')
    }
    const report = await ensureDispatchReportForShipment(shipmentId, actor)
    return NextResponse.json(serializeShipmentReport(report))
  } catch (error) {
    return productionError(error, 'No se pudo preparar el informe de despacho.')
  }
}
