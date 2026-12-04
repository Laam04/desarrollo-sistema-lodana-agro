import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { isAccountPin, isLegacyAdminPin } from '@/lib/pin-crypto'
import { clientIpKey, productionError, readBody } from '@/lib/production-api'
import { createSession, isProfile, parseSession, profileCookie, sameValue, sessionOptions } from '@/lib/profile-session'
import { accountAttemptKey, attemptWindowMs, bootstrapPin, checkAccountPin, limitAccount, limitClient, parseUsername, roleHome } from '@/lib/user-accounts'

const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }

function invalid() {
  return NextResponse.json({ error: 'Usuario o PIN incorrecto.' }, { status: 401, headers })
}

function locked(retryAfter: number) {
  return NextResponse.json({ error: 'Demasiados intentos. Vuelve a intentarlo en unos minutos.' }, {
    status: 429, headers: { ...headers, 'Retry-After': String(retryAfter) },
  })
}

export async function GET() {
  try {
    const [admin, config] = await Promise.all([
      prisma.appUser.findFirst({ where: { role: 'admin' }, select: { id: true } }),
      prisma.profileAccessConfig.findUnique({ where: { profile: 'admin' } }),
    ])
    const initialAccess = !admin && config?.enabled !== false && Boolean(config?.pinHash || bootstrapPin())
    return NextResponse.json({ initialAccess }, { headers })
  } catch (error) {
    return productionError(error, 'No se pudo consultar el acceso administrativo.')
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await readBody(request, 4096)
    const legacy = body.bootstrap === true
    const username = legacy ? null : parseUsername(body.username)
    const pin = body.pin
    if (typeof pin !== 'string' || (legacy ? !isLegacyAdminPin(pin) && !isAccountPin(pin) : !username || !isAccountPin(pin))) return invalid()
    const clientKey = clientIpKey(request)
    const clientLimit = await limitClient(clientKey)
    if (clientLimit) return locked(clientLimit)

    const key = username ? accountAttemptKey(username) : 'bootstrap'
    const accountLimit = await limitAccount(key)
    if (accountLimit) return locked(accountLimit)
    const user = username
      ? await prisma.appUser.findUnique({ where: { username }, select: { id: true, active: true, role: true, pinHash: true } })
      : null

    const config = legacy ? await prisma.profileAccessConfig.findUnique({ where: { profile: 'admin' } }) : null
    if (legacy) {
      const expected = bootstrapPin()
      const valid = config?.pinHash
        ? await checkAccountPin(pin, { active: config.enabled, pinHash: config.pinHash })
        : config?.enabled !== false && expected && sameValue(pin, expected)
      if (!valid) return invalid()
    } else if (!await checkAccountPin(pin, user)) {
      return invalid()
    }

    const role = legacy ? 'admin' : user?.role
    if (!isProfile(role)) return invalid()
    if (body.access === 'admin' && role !== 'admin') return invalid()
    if (body.access === 'workspace' && role === 'admin') return invalid()
    const session = createSession(role)
    if (!session) {
      return NextResponse.json({ error: 'El acceso no está configurado.' }, { status: 503, headers })
    }
    const previous = parseSession(request.cookies.get(profileCookie)?.value)
    const created = await prisma.$transaction(async (tx) => {
      const now = new Date()
      if (user) {
        const updated = await tx.appUser.updateMany({
          where: { id: user.id, active: true, role, pinHash: user.pinHash }, data: { lastLoginAt: now },
        })
        if (updated.count !== 1) return false
      } else {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(554817)::text`
        const latest = await tx.profileAccessConfig.findUnique({ where: { profile: 'admin' } })
        if (latest?.enabled === false || latest?.pinHash !== config?.pinHash) return false
        if (await tx.appUser.findFirst({ where: { role: 'admin' }, select: { id: true } })) return false
      }
      if (previous) {
        await tx.profileSession.updateMany({
          where: { jti: previous.jti, revokedAt: null }, data: { revokedAt: now },
        })
      }
      await tx.profileSession.create({
        data: { jti: session.jti, profile: role, userId: user?.id, expiresAt: session.expiresAt },
      })
      await tx.profileLoginAttempt.updateMany({
        where: { profile: 'client', clientKey, attempts: { gt: 0 }, windowStart: { gt: new Date(now.getTime() - attemptWindowMs) } },
        data: { attempts: { decrement: 1 } },
      })
      await tx.profileLoginAttempt.deleteMany({
        where: { OR: [
          { profile: 'account', clientKey: key },
          { windowStart: { lte: new Date(now.getTime() - 24 * 60 * 60 * 1000) } },
        ] },
      })
      await tx.profileSession.deleteMany({ where: { expiresAt: { lte: new Date(now.getTime() - 24 * 60 * 60 * 1000) } } })
      await tx.auditLog.create({
        data: { entity: 'Auth', entityId: user?.id ?? 'bootstrap', action: 'LOGIN',
          actor: user ? `@${username}` : 'admin', afterJson: { role } },
      })
      return true
    })
    if (!created) return invalid()

    const response = NextResponse.json({ destination: roleHome[role] }, { headers })
    response.cookies.set(profileCookie, session.token, sessionOptions)
    return response
  } catch (error) {
    return productionError(error, 'No se pudo iniciar sesión.')
  }
}
