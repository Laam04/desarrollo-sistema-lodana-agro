import type { Profile } from '@/lib/profile-session'

export const roleLabels: Record<Profile, string> = {
  production: 'Producción',
  queries: 'Consultas y reportes',
  admin: 'Administración',
}

export type AccountProfile = {
  name: string
  username?: string
  jobTitle?: string
  role: Profile
  signedInAt: string
  expiresAt: string
}
