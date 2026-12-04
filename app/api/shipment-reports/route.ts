import { NextResponse } from 'next/server'
import { prisma, runSerializable } from '@/lib/prisma'
import { ProductionError, productionError, readBody, requireProfile } from '@/lib/production-api'
import {
  createDiscrepancyReport,
  ensureDispatchReportForShipment,
  serializeShipmentReport,
  shipmentReportSelect,
} from '@/lib/shipment-reports'

export async function GET(request: Request) {
  try {
    await requireProfile(['production', 'reception', 'admin'])
    const params = new URL(request.url).searchParams
    const shipmentId = params.get('shipmentId')?.trim()
    const kind = params.get('kind')?.trim()
    const unreadOnly = params.get('unreadOnly') === 'true'
    const limitRaw = Number(params.get('limit') ?? 50)
    const take = Number.isFinite(limitRaw) ? Math.min(Math.max(1, Math.trunc(limitRaw)), 100) : 50

    if (shipmentId) {
      await ensureDispatchReportForShipment(shipmentId)
      const rows = await prisma.shipmentReport.findMany({
        where: { shipmentId },
        select: shipmentReportSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      })
      return NextResponse.json({
        rows: rows.map(serializeShipmentReport),
      })
    }

    const [rows, unreadDiscrepancyCount] = await Promise.all([
      prisma.shipmentReport.findMany({
        where: {
          shipment: { deletedAt: null },
          ...(kind === 'DISPATCH' || kind === 'DISCREPANCY' ? { kind } : {}),
          ...(unreadOnly ? { acknowledgedAt: null } : {}),
        },
        select: shipmentReportSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take,
      }),
      prisma.shipmentReport.count({
        where: {
          kind: 'DISCREPANCY',
          acknowledgedAt: null,
          shipment: { deletedAt: null },
        },
      }),
    ])

    return NextResponse.json({
      rows: rows.map(serializeShipmentReport),
      unreadDiscrepancyCount,
    })
  } catch (error) {
    return productionError(error, 'No se pudieron consultar los informes de despacho.')
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireProfile(['reception', 'admin'])
    const body = await readBody(request, 2 * 1024 * 1024)
    const shipmentId = typeof body.shipmentId === 'string' ? body.shipmentId.trim() : ''
    const receptionId = typeof body.receptionId === 'string' && body.receptionId.trim() ? body.receptionId.trim() : null
    const reason = typeof body.reason === 'string' ? body.reason : null
    const notes = typeof body.notes === 'string' ? body.notes : null
    const evidenceImage = typeof body.evidenceImage === 'string' ? body.evidenceImage : null
    const evidenceImageName = typeof body.evidenceImageName === 'string' ? body.evidenceImageName : null

    if (!shipmentId) {
      throw new ProductionError('Selecciona el envío sobre el cual emitir el informe.')
    }
    if (!reason?.trim() && !notes?.trim()) {
      throw new ProductionError('Indica el motivo o una observación del faltante para enviar a Lodana.')
    }

    const report = await runSerializable((tx) =>
      createDiscrepancyReport(tx, {
        shipmentId,
        receptionId,
        reason,
        notes,
        evidenceImage,
        evidenceImageName,
        actor,
      }),
    )

    return NextResponse.json(serializeShipmentReport(report), { status: 201 })
  } catch (error) {
    return productionError(error, 'No se pudo enviar el informe de diferencias a Lodana.')
  }
}
