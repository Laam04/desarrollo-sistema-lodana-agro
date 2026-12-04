import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { AdminWorkspace } from '@/components/admin/workspace'
import { currentSession } from '@/lib/production-api'

export const metadata = { title: 'Administración | Lodana Agro' }

export default async function AdministracionPage() {
  const session = await currentSession()
  const profile = session?.profile
  if (!session || profile !== 'admin') redirect('/')
  return (
    <Suspense fallback={null}>
      <AdminWorkspace account={session.account} />
    </Suspense>
  )
}
