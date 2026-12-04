import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const derivePin = promisify(scrypt)

export function isLegacyAdminPin(value: unknown): value is string {
  return typeof value === 'string' && value.length === 4 && !/[\r\n]/.test(value)
}

export function isAccountPin(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9]{6,12}$/.test(value)
}

export async function hashAccountPin(pin: string): Promise<string> {
  const salt = randomBytes(16).toString('hex')
  const derived = await derivePin(pin, salt, 32) as Buffer
  return ['scrypt', salt, derived.toString('hex')].join('$')
}

export async function verifyAccountPin(pin: string, storedHash: string): Promise<boolean> {
  const match = /^scrypt\$([0-9a-f]{32})\$([0-9a-f]{64})$/.exec(storedHash)
  if (!match) return false
  const derived = await derivePin(pin, match[1], 32) as Buffer
  return timingSafeEqual(derived, Buffer.from(match[2], 'hex'))
}
