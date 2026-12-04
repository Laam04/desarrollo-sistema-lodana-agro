import { Prisma } from '@prisma/client'
import { NextResponse } from 'next/server'
import { clientIpKey, ProductionError, productionError, readBody } from '@/lib/production-api'
import { consumeAttempt, createUser } from '@/lib/user-accounts'

const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }

export async function POST(request: Request) {
  try {
    const body = await readBody(request, 4096)
    const retryAfter = await consumeAttempt('registration', clientIpKey(request), 10)
    if (retryAfter) {
      return NextResponse.json({ error: 'Demasiados intentos de registro. Vuelve a intentarlo en unos minutos.' }, {
        status: 429, headers: { ...headers, 'Retry-After': String(retryAfter) },
      })
    }

    const { username } = await createUser(body, 'production')
    return NextResponse.json({ username }, { status: 201, headers })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return productionError(new ProductionError('Ese nombre de usuario ya está asignado.', 409), '')
    }
    return productionError(error, 'No se pudo registrar la cuenta.')
  }
}
