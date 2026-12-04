import { createHash } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { hashAccountPin, isAccountPin, isLegacyAdminPin, verifyAccountPin } from '@/lib/pin-crypto'
import { ProductionError } from '@/lib/production-api'
import { cleanName } from '@/lib/production-validation'
import { isProfile, type Profile } from '@/lib/profile-session'

export const roleHome: Record<Profile, string> = {
  production: '/lodana',
  queries: '/reportes',
  admin: '/administracion',
}

export const publicUser = {
  id: true, username: true, fullName: true, jobTitle: true, role: true,
  active: true, lastLoginAt: true, createdAt: true,
} satisfies Prisma.AppUserSelect

export const accountAttemptLimit = 8
export const clientAttemptLimit = 30
export const attemptWindowMs = 15 * 60 * 1000
const placeholderHash = 'scrypt$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000'

export function parseUsername(value: unknown) {
  if (typeof value !== 'string') return null
  const normalized = value.trim().normalize('NFKC').toLowerCase()
  return /^[a-z0-9][a-z0-9._-]{2,31}$/.test(normalized) ? normalized : null
}

export function accountAttemptKey(username: string) {
  return createHash('sha256').update(username).digest('hex')
}

function requiredText(value: unknown, name: string, max: number) {
  const cleaned = cleanName(value)
  if (cleaned.length < 2 || cleaned.length > max || /[\p{Cc}\p{Cf}]/u.test(cleaned)) {
    throw new ProductionError(`Indica ${name} de 2 a ${max} caracteres.`)
  }
  return cleaned
}

export async function validateNewPin(value: unknown, confirmation: unknown) {
  if (!isAccountPin(value)) throw new ProductionError('Usa un PIN de 6 a 12 dígitos.')
  if (value !== confirmation) throw new ProductionError('Los PIN ingresados no coinciden.')
  if (/^(\d{1,3})\1+$/.test(value) || '01234567890123456789'.includes(value) || '98765432109876543210'.includes(value)) {
    throw new ProductionError('Elige un PIN que no sea una secuencia ni repita un patrón corto.')
  }
  return hashAccountPin(value)
}

export function validateUserDetails(body: Record<string, unknown>) {
  const fullName = requiredText(body.fullName, 'los nombres', 120)
  const jobTitle = requiredText(body.jobTitle, 'el cargo', 100)
  if (!isProfile(body.role)) throw new ProductionError('Selecciona un rol válido.')
  return { fullName, jobTitle, role: body.role }
}

export async function createUser(body: Record<string, unknown>, role: Profile, actor?: string) {
  const username = parseUsername(body.username)
  if (!username) throw new ProductionError('Usa de 3 a 32 caracteres para el usuario. Empieza con una letra o un número y usa letras, números, puntos, guiones o guiones bajos.')
  const details = validateUserDetails({ ...body, role })
  const pinHash = await validateNewPin(body.pin, body.confirmPin)

  return prisma.$transaction(async (tx) => {
    if (role === 'admin') {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(554817)::text`
      if (await tx.appUser.findFirst({ where: { role }, select: { id: true } })) {
        throw new ProductionError('Ya existe la cuenta única de administración.', 409)
      }
    }

    const user = await tx.appUser.create({ data: { username, ...details, pinHash }, select: publicUser })
    if (role === 'admin') {
      await tx.profileAccessConfig.upsert({
        where: { profile: 'admin' },
        create: { profile: 'admin', enabled: false, updatedBy: actor },
        update: { enabled: false, pinHash: null, updatedBy: actor },
      })
      await tx.profileSession.updateMany({ where: { userId: null, revokedAt: null }, data: { revokedAt: new Date() } })
    }
    await tx.auditLog.create({ data: {
      entity: 'AppUser', entityId: user.id, action: actor ? 'CREATE_USER' : 'REGISTER',
      actor: actor ?? `@${username}`, afterJson: { username, ...details },
    } })
    return user
  })
}

export function bootstrapPin() {
  const pin = process.env.LODANA_PIN_ADMIN
  if (process.env.NODE_ENV === 'production' && pin === '9999') return undefined
  return isLegacyAdminPin(pin) || isAccountPin(pin) ? pin : undefined
}

export async function consumeAttempt(scope: string, key: string, max: number) {
  const [limit] = await prisma.$queryRaw<{ attempts: number; retryAfter: number }[]>`
    INSERT INTO "ProfileLoginAttempt" ("profile", "clientKey", "attempts", "windowStart")
    VALUES (${scope}, ${key}, 1, CURRENT_TIMESTAMP)
    ON CONFLICT ("profile", "clientKey") DO UPDATE SET
      "attempts" = CASE
        WHEN "ProfileLoginAttempt"."windowStart" <= CURRENT_TIMESTAMP - INTERVAL '15 minutes' THEN 1
        ELSE LEAST("ProfileLoginAttempt"."attempts" + 1, ${max + 1})
      END,
      "windowStart" = CASE
        WHEN "ProfileLoginAttempt"."windowStart" <= CURRENT_TIMESTAMP - INTERVAL '15 minutes' THEN CURRENT_TIMESTAMP
        ELSE "ProfileLoginAttempt"."windowStart"
      END
    RETURNING "attempts", GREATEST(1, CEIL(EXTRACT(EPOCH FROM
      ("windowStart" + INTERVAL '15 minutes' - CURRENT_TIMESTAMP))))::int AS "retryAfter"
  `
  return limit.attempts > max ? limit.retryAfter : null
}

export function limitClient(key: string) {
  return consumeAttempt('client', key, clientAttemptLimit)
}

export function limitAccount(key: string) {
  return consumeAttempt('account', key, accountAttemptLimit)
}

export async function checkAccountPin(pin: string, user?: { active: boolean; pinHash: string } | null) {
  const valid = await verifyAccountPin(pin, user?.active ? user.pinHash : placeholderHash)
  return Boolean(user?.active && valid)
}

export async function revokeUserSessions(tx: Prisma.TransactionClient, userId: string, keep?: string) {
  const result = await tx.profileSession.updateMany({
    where: { userId, revokedAt: null, expiresAt: { gt: new Date() }, ...(keep ? { jti: { not: keep } } : {}) },
    data: { revokedAt: new Date() },
  })
  return result.count
}
