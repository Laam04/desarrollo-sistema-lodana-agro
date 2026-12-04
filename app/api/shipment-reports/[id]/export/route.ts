import { prisma } from '@/lib/prisma'
import { ProductionError, productionError, requireProfile } from '@/lib/production-api'
import {
  buildShipmentReportPdfBuffer,
  serializeShipmentReport,
  shipmentReportSelect,
} from '@/lib/shipment-reports'

type RouteContext = { params: Promise<{ id: string }> }

export async function GET(request: Request, { params }: RouteContext) {
  try {
    await requireProfile(['production', 'reception', 'admin'])
    const { id } = await params
    const inline = new URL(request.url).searchParams.get('inline') === '1'

    const row = await prisma.shipmentReport.findUnique({
      where: { id },
      select: shipmentReportSelect,
    })
    if (!row) throw new ProductionError('Informe no encontrado.', 404)

    const dto = serializeShipmentReport(row)
    const pdf = await buildShipmentReportPdfBuffer(dto)
    const filename = `${dto.reportCode.toLowerCase()}-${dto.payload.shipmentCode.toLowerCase()}.pdf`

    return new Response(new Uint8Array(pdf), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    return productionError(error, 'No se pudo generar el PDF del informe.')
  }
}
