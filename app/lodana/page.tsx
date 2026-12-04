import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { ProductionWorkspace } from '@/components/production-workspace'
import { currentSession } from '@/lib/production-api'

export const metadata = { title: 'Producción agrícola | Lodana Agro' }

export default async function LodanaPage() {
  const session = await currentSession()
  const profile = session?.profile
  if (!session || (profile !== 'production' && profile !== 'admin')) redirect('/')
  return (
    <Suspense fallback={null}>
      <ProductionWorkspace account={session.account} profile={profile} />
    </Suspense>
  )
}
