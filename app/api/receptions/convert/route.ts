import { Prisma } from '@prisma/client'
import { NextResponse } from 'next/server'
import { prisma, runSerializable } from '@/lib/prisma'
import { ProductionError, productionError, readBody, requireProfile } from '@/lib/production-api'
import { activeMarketLot, marketLotBalance } from '@/lib/market-stock'
import { cleanName, normalizeCatalogName, parsePositiveDecimal } from '@/lib/production-validation'
import { retireIfExpired } from '@/lib/trash'

export async function POST(request: Request) {
  try {
    const actor = await requireProfile(['reception', 'admin'])
    const body = await readBody(request)
    const receptionItemId = typeof body.receptionItemId === 'string' ? body.receptionItemId : ''
    const targetUnitId = typeof body.targetUnitId === 'string' ? body.targetUnitId : ''
    const targetUnitName = cleanName(body.targetUnitName)
    const targetQuantity = parsePositiveDecimal(body.targetQuantity)
    const expectedQuantity =
      body.expectedQuantity === undefined || body.expectedQuantity === null || body.expectedQuantity === ''
        ? null
        : parsePositiveDecimal(body.expectedQuantity)
    const requestId =
      typeof body.requestId === 'string' &&
      /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.requestId)
        ? body.requestId.toLowerCase()
        : null
    const customerUnitPrice =
      body.customerUnitPrice === undefined || body.customerUnitPrice === null || body.customerUnitPrice === ''
        ? null
        : parsePositiveDecimal(body.customerUnitPrice)
    const notes = cleanName(body.notes).slice(0, 500)

    if (!receptionItemId || (!targetUnitId && !targetUnitName) || !targetQuantity) {
      throw new ProductionError('Selecciona el producto recibido, la nueva unidad y la cantidad equivalente.')
    }
    if (body.expectedQuantity != null && body.expectedQuantity !== '' && expectedQuantity === null) {
      throw new ProductionError('El saldo esperado del lote no es válido.')
    }
    if (body.customerUnitPrice != null && body.customerUnitPrice !== '' && customerUnitPrice === null) {
      throw new ProductionError('El precio referencial debe ser positivo de hasta dos decimales.')
    }

    const result = await runSerializable(async (tx) => {
      if (requestId) {
        const existing = await tx.receptionItem.findUnique({
          where: { id: requestId },
          include: {
            saleUnit: true,
            shipmentItem: { include: { crop: true, unit: true } },
            parentItem: { include: { saleUnit: true } },
          },
        })
        if (existing) {
          if (existing.parentItemId !== receptionItemId || !existing.saleQuantity?.eq(targetQuantity)) {
            throw new ProductionError('La clave de solicitud ya corresponde a otro cambio de presentación.', 409)
          }
          const fromUnit = existing.parentItem?.saleUnit?.name ?? existing.shipmentItem.unit.name
          return {
            created: false,
            data: {
              id: existing.id,
              crop: existing.shipmentItem.crop.name,
              fromQuantity: (existing.convertedFromQty ?? new Prisma.Decimal(0)).toFixed(2),
              fromUnit,
              toQuantity: existing.saleQuantity.toFixed(2),
              toUnit: existing.saleUnit?.name ?? existing.shipmentItem.unit.name,
              newUnitCost: existing.saleUnitCost ? existing.saleUnitCost.toFixed(2) : null,
            },
          }
        }
      }
      const source = await tx.receptionItem.findFirst({
        where: { ...activeMarketLot, id: receptionItemId },
        include: {
          reception: { select: { id: true, receiptNumber: true } },
          shipmentItem: { include: { crop: true, variety: true, productionArea: true, unit: true } },
          saleUnit: true,
        },
      })
      if (!source) {
        throw new ProductionError('El producto recibido no existe o ya no está disponible.', 404)
      }

      let targetUnit = targetUnitId
        ? await tx.unit.findFirst({ where: { id: targetUnitId, active: true, deletedAt: null }, select: { id: true, name: true } })
        : null
      if (!targetUnit && !targetUnitId && targetUnitName) {
        const allUnits = await tx.unit.findMany({ select: { id: true, name: true, active: true, deletedAt: true } })
        let matched = allUnits.find((u) => normalizeCatalogName(u.name) === normalizeCatalogName(targetUnitName)) ?? null
        if (matched?.deletedAt) {
          if (await retireIfExpired(tx, 'unit', matched)) matched = null
          else throw new ProductionError('Esta unidad está en la papelera.', 409)
        }
        if (matched && !matched.active) {
          matched = await tx.unit.update({
            where: { id: matched.id },
            data: { active: true },
            select: { id: true, name: true, active: true, deletedAt: true },
          })
        }
        if (!matched) {
          matched = await tx.unit.create({
            data: { name: targetUnitName.toLowerCase().slice(0, 40), active: true },
            select: { id: true, name: true, active: true, deletedAt: true },
          })
        }
        targetUnit = matched
      }
      if (!targetUnit) {
        throw new ProductionError('Selecciona o escribe una unidad destino activa y válida.')
      }

      const currentUnitId = source.saleUnitId ?? source.shipmentItem.unitId
      const currentUnitName = source.saleUnit?.name ?? source.shipmentItem.unit.name
      if (targetUnit.id === currentUnitId) {
        throw new ProductionError(`El producto ya está en «${currentUnitName}». Elige una unidad distinta.`)
      }

      const available = await marketLotBalance(tx, source.id)
      if (available.lte(0)) {
        throw new ProductionError('Este producto ya no tiene saldo disponible para cambiar de presentación.', 409)
      }
      if (expectedQuantity !== null && !available.eq(expectedQuantity)) {
        throw new ProductionError(
          `El saldo del lote cambió (actual: ${available.toFixed(2)} ${currentUnitName}). Actualiza y verifica la cantidad equivalente.`,
          409,
        )
      }
      if (available.gte('10000000000')) {
        throw new ProductionError('El saldo supera la cantidad máxima que se puede convertir en un solo cambio.', 409)
      }

      const sourceUnitCost = source.saleUnitCost ?? source.shipmentItem.estimatedUnitPrice
      const newUnitCost =
        sourceUnitCost && sourceUnitCost.gt(0)
          ? sourceUnitCost.mul(available).div(targetQuantity).toDecimalPlaces(4)
          : null
      if (newUnitCost?.gte('100000000')) {
        throw new ProductionError('El costo unitario ajustado por la conversión supera el máximo permitido.')
      }

      const conversionNote =
        notes || `Cambio de presentación: ${available.toFixed(2)} ${currentUnitName} → ${targetQuantity.toFixed(2)} ${targetUnit.name}`

      const created = await tx.receptionItem.create({
        data: {
          ...(requestId ? { id: requestId } : {}),
          receptionId: source.receptionId,
          shipmentItemId: source.shipmentItemId,
          parentItemId: source.id,
          receivedQuantity: new Prisma.Decimal(0),
          convertedFromQty: available,
          saleUnitId: targetUnit.id,
          saleQuantity: new Prisma.Decimal(targetQuantity),
          saleUnitCost: newUnitCost,
          customerUnitPrice: customerUnitPrice === null ? null : new Prisma.Decimal(customerUnitPrice),
          notes: conversionNote.slice(0, 2000),
        },
        include: {
          saleUnit: true,
        },
      })

      await tx.auditLog.create({
        data: {
          entity: 'ReceptionItem',
          entityId: created.id,
          action: 'CONVERT_UNIT',
          actor,
          beforeJson: {
            sourceItemId: source.id,
            receiptNumber: source.reception.receiptNumber,
            crop: source.shipmentItem.crop.name,
            quantity: available.toFixed(2),
            unit: currentUnitName,
            unitCost: sourceUnitCost ? sourceUnitCost.toFixed(4) : null,
          },
          afterJson: {
            newItemId: created.id,
            quantity: created.saleQuantity?.toFixed(2) ?? null,
            unit: targetUnit.name,
            unitCost: newUnitCost ? newUnitCost.toFixed(4) : null,
          },
        },
      })

      return {
        created: true,
        data: {
          id: created.id,
          crop: source.shipmentItem.crop.name,
          fromQuantity: available.toFixed(2),
          fromUnit: currentUnitName,
          toQuantity: targetQuantity.toFixed(2),
          toUnit: targetUnit.name,
          newUnitCost: newUnitCost ? newUnitCost.toFixed(2) : null,
        },
      }
    })

    return NextResponse.json(result.data, { status: result.created ? 201 : 200 })
  } catch (error) {
    return productionError(error, 'No se pudo cambiar la presentación del producto.')
  }
}
