import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { Prisma } from '@prisma/client'
import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { cache } from 'react'
import { prisma } from '@/lib/prisma'
import { parseSession, profileCookie, type Profile } from '@/lib/profile-session'
import type { AccountProfile } from '@/lib/account-profile'

export class ProductionError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message)
  }
}

const errorHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
} as const

export async function readBody(request: Request, maxBytes = 256 * 1024): Promise<Record<string, unknown>> {
  const contentType = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (contentType !== 'application/json') {
    throw new ProductionError('El tipo de contenido debe ser application/json.', 415)
  }
  const declaredLength = Number(request.headers.get('content-length'))
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new ProductionError('La solicitud supera el límite de tamaño.', 413)
  }

  let text = ''
  if (request.body) {
    const reader = request.body.getReader()
    const decoder = new TextDecoder()
    let total = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        throw new ProductionError('La solicitud supera el límite de tamaño.', 413)
      }
      text += decoder.decode(value, { stream: true })
    }
    text += decoder.decode()
  } else {
    text = await request.text()
    if (Buffer.byteLength(text) > maxBytes) {
      throw new ProductionError('La solicitud supera el límite de tamaño.', 413)
    }
  }

  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    throw new ProductionError('Envía un objeto JSON válido.')
  }
  if (!isRecord(body)) throw new ProductionError('Envía un objeto JSON válido.')
  return body
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export const currentSession = cache(async () => {
  const token = (await cookies()).get(profileCookie)?.value
  const parsed = parseSession(token)
  if (!parsed) return null
  const record = await prisma.profileSession.findUnique({
    where: { jti: parsed.jti },
    select: {
      profile: true, revokedAt: true, expiresAt: true, createdAt: true,
      user: { select: { id: true, username: true, fullName: true, jobTitle: true, active: true, role: true } },
    },
  })
  if (!record || record.revokedAt || record.expiresAt <= new Date() || record.profile !== parsed.profile) {
    return null
  }
  if (record.user) {
    if (!record.user.active || record.user.role !== record.profile) return null
  } else {
    if (parsed.profile !== 'admin') return null
    const bootstrap = await prisma.profileAccessConfig.findUnique({
      where: { profile: 'admin' }, select: { enabled: true },
    })
    if (bootstrap?.enabled === false) return null
  }
  const account: AccountProfile = {
    name: record.user?.fullName ?? 'Acceso administrativo inicial',
    username: record.user?.username,
    jobTitle: record.user?.jobTitle,
    role: parsed.profile,
    signedInAt: record.createdAt.toISOString(),
    expiresAt: record.expiresAt.toISOString(),
  }
  return { ...parsed, user: record.user, actor: record.user ? `@${record.user.username}` : 'admin', account }
})

export async function requireProfile(allowed: readonly Profile[]): Promise<Profile> {
  return (await requireSession(allowed)).profile
}

export async function requireSession(allowed: readonly Profile[]) {
  const session = await currentSession()
  if (!session) throw new ProductionError('Inicia sesión para continuar.', 401)
  if (session.profile !== 'admin' && !allowed.includes(session.profile)) {
    throw new ProductionError('El perfil no tiene acceso a esta operación.', 403)
  }
  return session
}

export function clientIpKey(request: Request): string {
  const header = process.env.VERCEL === '1'
    ? 'x-vercel-forwarded-for'
    : process.env.LODANA_CLIENT_IP_HEADER?.trim().toLowerCase()
  const address = header && /^[a-z0-9-]+$/.test(header)
    ? request.headers.get(header)?.split(',')[0]?.trim()
    : undefined
  return createHash('sha256').update(address && isIP(address) ? address : 'local').digest('hex').slice(0, 24)
}

export function productionError(error: unknown, fallback: string) {
  if (error instanceof ProductionError) {
    return NextResponse.json({ error: error.message }, { status: error.status, headers: errorHeaders })
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2034', 'P2002'].includes(error.code)) {
    return NextResponse.json(
      { error: 'Los registros cambiaron durante la operación. Actualiza los datos e inténtalo de nuevo.' },
      { status: 409, headers: errorHeaders },
    )
  }
  console.error(fallback, error)
  return NextResponse.json({ error: fallback }, { status: 500, headers: errorHeaders })
}
