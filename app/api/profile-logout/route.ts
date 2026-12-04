import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { prisma } from '@/lib/prisma'
import { parseSession, profileCookie, sessionOptions } from '@/lib/profile-session'
import { productionError } from '@/lib/production-api'

export async function POST() {
  try {
    const token = (await cookies()).get(profileCookie)?.value
    const parsed = parseSession(token)
    if (parsed) {
      await prisma.$transaction(async (tx) => {
        const session = await tx.profileSession.findUnique({
          where: { jti: parsed.jti }, select: { userId: true, user: { select: { username: true } } },
        })
        const revoked = await tx.profileSession.updateMany({
          where: { jti: parsed.jti, revokedAt: null }, data: { revokedAt: new Date() },
        })
        if (revoked.count) {
          await tx.auditLog.create({ data: {
            entity: 'Auth', entityId: session?.userId ?? 'bootstrap', action: 'LOGOUT',
            actor: session?.user ? `@${session.user.username}` : 'admin',
          } })
        }
      })
    }

    const response = NextResponse.json(
      { ok: true },
      { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
    )
    response.cookies.set(profileCookie, '', { ...sessionOptions, maxAge: 0 })
    return response
  } catch (error) {
    return productionError(error, 'No se pudo cerrar la sesión.')
  }
}
