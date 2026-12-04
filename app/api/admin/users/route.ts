import { Prisma } from '@prisma/client'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ProductionError, productionError, readBody, requireSession } from '@/lib/production-api'
import { accountAttemptKey, accountAttemptLimit, attemptWindowMs, createUser, publicUser, revokeUserSessions, validateNewPin, validateUserDetails } from '@/lib/user-accounts'
import { isProfile, profileCookie, sessionOptions } from '@/lib/profile-session'
import { normalizeCatalogName } from '@/lib/production-validation'
import { sqlFlexibleMatch } from '@/lib/production-history'

const headers = { 'Cache-Control': 'private, no-store' }
const pageSize = 25

function success(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers })
}

export async function GET(request: Request) {
  try {
    const session = await requireSession(['admin'])
    const params = new URL(request.url).searchParams
    const userId = params.get('userId')
    const now = new Date()
    if (userId) {
      const offset = Number(params.get('offset') ?? 0)
      if (userId.length > 64 || !Number.isSafeInteger(offset) || offset < 0 || offset > 100000) {
        throw new ProductionError('La consulta de sesiones no es válida.')
      }
      const sessions = await prisma.profileSession.findMany({
        where: { userId, revokedAt: null, expiresAt: { gt: now }, user: { active: true } },
        orderBy: [{ createdAt: 'desc' }, { jti: 'desc' }],
        skip: offset,
        take: pageSize + 1,
        select: { jti: true, createdAt: true, expiresAt: true },
      })
      return success({
        sessions: sessions.slice(0, pageSize).map(({ jti, ...item }) => ({ ...item, id: jti, current: jti === session.jti })),
        hasNext: sessions.length > pageSize,
      })
    }

    const page = Number(params.get('page') ?? 1)
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new ProductionError('La página no es válida.')
    const search = normalizeCatalogName((params.get('q') ?? '').slice(0, 120))
    const tokens = search.split(' ').filter(Boolean).slice(0, 6)
    const filter = sqlFlexibleMatch(Prisma.sql`concat_ws(' ', "fullName", "jobTitle", username)`, tokens)
    const rows = await prisma.$queryRaw<{ id: string }[]>`
        SELECT id FROM "AppUser" WHERE true ${filter}
        ORDER BY "fullName", username OFFSET ${(page - 1) * pageSize} LIMIT ${pageSize + 1}
    `
    const ids = rows.slice(0, pageSize).map(({ id }) => id)
    const users = await prisma.appUser.findMany({
      where: { id: { in: ids } },
      select: {
        ...publicUser,
        _count: { select: { sessions: { where: { revokedAt: null, expiresAt: { gt: now } } } } },
      },
    })
    const byId = new Map(users.map((user) => [user.id, user]))
    const locks = await prisma.profileLoginAttempt.findMany({
      where: {
        profile: 'account',
        clientKey: { in: users.map(({ username }) => accountAttemptKey(username)) },
        attempts: { gt: accountAttemptLimit },
        windowStart: { gt: new Date(now.getTime() - attemptWindowMs) },
      },
      select: { clientKey: true, windowStart: true },
    })
    const lockedUntil = new Map(locks.map((lock) => [lock.clientKey, new Date(lock.windowStart.getTime() + attemptWindowMs)]))
    return success({
      users: ids.flatMap((id) => {
        const user = byId.get(id)
        return user ? [{ ...user, lockedUntil: lockedUntil.get(accountAttemptKey(user.username)) ?? null }] : []
      }),
      hasNext: rows.length > pageSize,
      currentUserId: session.user?.id ?? null,
      canSetUpAdmin: !session.user,
    })
  } catch (error) {
    return productionError(error, 'No se pudo consultar la gestión de usuarios.')
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireSession(['admin'])
    const body = await readBody(request, 4096)
    if (!isProfile(body.role)) throw new ProductionError('Selecciona un rol válido.')
    if (body.role === 'admin' && session.user) throw new ProductionError('Ya existe la cuenta única de administración.', 409)
    const user = await createUser(body, body.role, session.actor)
    const response = success(user, 201)
    if (user.role === 'admin') response.cookies.set(profileCookie, '', { ...sessionOptions, maxAge: 0 })
    return response
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return productionError(new ProductionError('Ese nombre de usuario ya está asignado.', 409), '')
    }
    return productionError(error, 'No se pudo registrar el usuario.')
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await requireSession(['admin'])
    const { actor } = session
    const body = await readBody(request, 4096)
    const action = body.action
    const userId = body.userId
    const actions = ['edit', 'set_active', 'reset_pin', 'revoke_all', 'unlock', 'revoke_session']
    if (typeof action !== 'string' || !actions.includes(action)) throw new ProductionError('Selecciona una acción válida.')
    if (typeof userId !== 'string' || !userId || userId.length > 64) throw new ProductionError('Selecciona un usuario válido.')
    if (action === 'set_active' && typeof body.active !== 'boolean') throw new ProductionError('Indica el estado del usuario.')
    const details = action === 'edit' ? validateUserDetails(body) : null
    const pinHash = action === 'reset_pin' ? await validateNewPin(body.pin, body.confirmPin) : null

    const result = await prisma.$transaction(async (tx) => {
      const now = new Date()
      const user = await tx.appUser.findUnique({ where: { id: userId }, select: publicUser })
      if (!user) throw new ProductionError('El usuario no existe.', 404)
      const clientKey = accountAttemptKey(user.username)
      let revokedSessions = 0
      let change: Record<string, string | boolean | number> = {}

      if (action === 'revoke_session') {
        if (typeof body.sessionId !== 'string' || !/^[0-9a-f]{32}$/.test(body.sessionId)) {
          throw new ProductionError('Selecciona una sesión válida.')
        }
        if (body.sessionId === session.jti) throw new ProductionError('Usa Cerrar sesión para finalizar tu sesión actual.', 409)
        revokedSessions = (await tx.profileSession.updateMany({
          where: { userId: user.id, jti: body.sessionId, revokedAt: null, expiresAt: { gt: now } },
          data: { revokedAt: now },
        })).count
        if (!revokedSessions) throw new ProductionError('La sesión ya no está activa.', 404)
      } else if (action === 'unlock') {
        change = { attemptsCleared: (await tx.profileLoginAttempt.deleteMany({ where: { profile: 'account', clientKey } })).count }
      } else if (action === 'revoke_all') {
        revokedSessions = await revokeUserSessions(tx, user.id, session.jti)
      } else {
        const active = action === 'set_active' ? body.active === true : user.active
        const role = details?.role ?? user.role
        if (user.role === 'admin' ? !active || role !== 'admin' : role === 'admin') {
          throw new ProductionError('La cuenta única de administración conserva su rol y permanece habilitada.', 409)
        }
        await tx.appUser.update({ where: { id: user.id }, data: { ...details, active, ...(pinHash ? { pinHash } : {}) } })
        if (pinHash || active !== user.active || role !== user.role) {
          revokedSessions = await revokeUserSessions(tx, user.id, session.jti)
        }
        if (pinHash || active !== user.active) {
          await tx.profileLoginAttempt.deleteMany({ where: { profile: 'account', clientKey } })
        }
        change = { ...(details ?? {}), active, role }
      }
      await tx.auditLog.create({ data: {
        entity: action.startsWith('revoke') ? 'ProfileSession' : 'AppUser',
        entityId: userId, action: action.toUpperCase(), actor,
        afterJson: { ...change, revokedSessions },
      } })
      return { revokedSessions }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
    return success(result)
  } catch (error) {
    return productionError(error, 'No se pudo actualizar el acceso.')
  }
}
