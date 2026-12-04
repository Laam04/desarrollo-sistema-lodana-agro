import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { ReportsWorkspace } from '@/components/reports-workspace'
import { currentSession } from '@/lib/production-api'

export const metadata = { title: 'Reportes | Lodana Agro' }

export default async function ReportesPage() {
  const session = await currentSession()
  const profile = session?.profile
  if (!session || (profile !== 'queries' && profile !== 'admin')) redirect('/')
  return (
    <Suspense fallback={null}>
      <ReportsWorkspace account={session.account} />
    </Suspense>
  )
}
