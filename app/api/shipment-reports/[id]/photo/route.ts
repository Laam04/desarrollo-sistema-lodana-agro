import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { productionError, requireProfile } from '@/lib/production-api'
import { parseReceiptImageDataUrl } from '@/lib/receipt-image'

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireProfile(['production', 'reception', 'admin'])
    const { id } = await context.params
    if (!id) {
      return NextResponse.json({ error: 'Imagen del informe no encontrada.' }, { status: 404 })
    }

    const report = await prisma.shipmentReport.findUnique({
      where: { id },
      select: {
        kind: true,
        evidenceImage: true,
        shipment: { select: { noteImage: true } },
      },
    })

    const rawImage =
      report?.evidenceImage ||
      (report?.kind === 'DISPATCH' ? report.shipment?.noteImage : null)

    if (!rawImage) {
      return NextResponse.json({ error: 'Este informe no tiene imagen adjunta.' }, { status: 404 })
    }

    const parsed = parseReceiptImageDataUrl(rawImage)
    if (!parsed) {
      return NextResponse.json({ error: 'La imagen adjunta no es válida.' }, { status: 404 })
    }

    return new NextResponse(new Uint8Array(parsed.bytes), {
      status: 200,
      headers: {
        'Content-Type': parsed.mime,
        'Content-Disposition': 'inline',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    return productionError(error, 'No se pudo cargar la imagen del informe.')
  }
}
