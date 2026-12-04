import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { isAccountPin } from '@/lib/pin-crypto'
import { ProductionError, productionError, readBody, requireSession } from '@/lib/production-api'
import { profiles } from '@/lib/profile-session'
import { accountAttemptKey, checkAccountPin, limitAccount, revokeUserSessions, validateNewPin } from '@/lib/user-accounts'

export async function PATCH(request: Request) {
  try {
    const session = await requireSession(profiles)
    if (!session.user) throw new ProductionError('Ingresa con una cuenta individual.', 403)
    const { id } = session.user
    const clientKey = accountAttemptKey(session.user.username)
    const body = await readBody(request, 4096)
    if (!isAccountPin(body.currentPin)) throw new ProductionError('Indica tu PIN actual.')
    if (body.currentPin === body.pin) throw new ProductionError('Elige un PIN diferente al actual.')
    const retryAfter = await limitAccount(clientKey)
    if (retryAfter) return NextResponse.json({ error: 'Demasiados intentos. Vuelve a intentarlo en unos minutos.' }, {
      status: 429, headers: { 'Retry-After': String(retryAfter), 'Cache-Control': 'no-store' },
    })
    const user = await prisma.appUser.findUnique({ where: { id }, select: { active: true, pinHash: true } })
    if (!user || !await checkAccountPin(body.currentPin, user)) {
      throw new ProductionError('El PIN actual es incorrecto.', 400)
    }
    const pinHash = await validateNewPin(body.pin, body.confirmPin)
    await prisma.$transaction(async (tx) => {
      const updated = await tx.appUser.updateMany({
        where: { id, active: true, role: session.profile, pinHash: user.pinHash },
        data: { pinHash },
      })
      if (!updated.count) throw new ProductionError('La cuenta cambió durante la operación.', 409)
      const revokedSessions = await revokeUserSessions(tx, id, session.jti)
      await tx.profileLoginAttempt.deleteMany({ where: { profile: 'account', clientKey } })
      await tx.auditLog.create({ data: {
        entity: 'AppUser', entityId: id, action: 'CHANGE_PIN',
        actor: session.actor, afterJson: { revokedSessions },
      } })
    })
    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return productionError(error, 'No se pudo cambiar el PIN.')
  }
}
