import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ProductionError, productionError, readBody, requireSession } from '@/lib/production-api'
import { activeHarvest } from '@/lib/production-stock'

const headers = { 'Cache-Control': 'no-store' }

function integrationConfig() {
  const rawUrl = process.env.AGRO_MARKET_HARVEST_URL?.trim()
  const token = process.env.AGRO_MARKET_HARVEST_TOKEN
  const missing = new ProductionError('La integración de cosechas todavía no está configurada.', 503)
  if (!rawUrl || !token || !/^[A-Za-z0-9._~+\/=-]{32,256}$/.test(token)) throw missing
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw missing
  }
  const local = process.env.NODE_ENV !== 'production' && url.protocol === 'http:' &&
    ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if ((!local && url.protocol !== 'https:') || url.username || url.password || url.hash) throw missing
  return { url: url.href, token }
}

export async function POST(request: Request) {
  try {
    const { actor } = await requireSession(['production', 'admin'])
    const { harvestIds: input } = await readBody(request, 8192)
    if (!Array.isArray(input) || input.length < 1 || input.length > 50 ||
      !input.every((id): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id))) {
      throw new ProductionError('Indica de 1 a 50 identificadores de cosechas válidos.')
    }
    const harvestIds = [...new Set(input)]
    const config = integrationConfig()
    const harvests = await prisma.harvest.findMany({
      where: { ...activeHarvest, id: { in: harvestIds } },
      orderBy: { id: 'asc' },
      select: {
        id: true, date: true, updatedAt: true, quantity: true, estimatedUnitPrice: true,
        crop: { select: { id: true, name: true } },
        variety: { select: { id: true, name: true } },
        productionArea: { select: { id: true, name: true } },
        unit: { select: { id: true, name: true } },
      },
    })
    if (harvests.length !== harvestIds.length) {
      throw new ProductionError('Una o más cosechas no existen o ya no están activas.', 404)
    }

    const payload = JSON.stringify({
      schemaVersion: 1,
      source: 'finca-lodana',
      harvests: harvests.map(({ date, updatedAt, quantity, estimatedUnitPrice, ...harvest }) => ({
        ...harvest,
        date: date.toISOString().slice(0, 10),
        updatedAt: updatedAt.toISOString(),
        quantity: quantity.toFixed(2),
        estimatedUnitPriceUsd: estimatedUnitPrice?.toFixed(2) ?? null,
      })),
    })
    const deliveryId = createHash('sha256').update(payload).digest('hex')
    let outcome: { status: number; message: string } | null = null
    let receiverStatus: number | null = null
    try {
      const signal = AbortSignal.timeout(8000)
      const receiver = await fetch(config.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json', 'Idempotency-Key': deliveryId },
        body: payload,
        redirect: 'error',
        cache: 'no-store',
        signal,
      })
      receiverStatus = receiver.status
      void receiver.body?.cancel().catch(() => {})
      if (!receiver.ok) outcome = { status: 502, message: 'El sistema externo no aceptó las cosechas.' }
    } catch (error) {
      outcome = error instanceof Error && error.name === 'TimeoutError'
        ? { status: 504, message: 'El sistema externo no respondió a tiempo.' }
        : { status: 502, message: 'No se pudo conectar con el sistema externo.' }
    }

    await prisma.auditLog.create({ data: {
      entity: 'HarvestExport', entityId: deliveryId, actor,
      action: outcome ? 'EXPORT_FAILED' : 'EXPORT_HARVESTS',
      afterJson: { harvestIds, receiverStatus },
    } })
    if (outcome) throw new ProductionError(outcome.message, outcome.status)
    return NextResponse.json({ deliveryId, harvestIds, sentCount: harvestIds.length }, { headers })
  } catch (error) {
    return productionError(error, 'No se pudieron enviar las cosechas.')
  }
}
