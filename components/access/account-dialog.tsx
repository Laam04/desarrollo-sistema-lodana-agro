'use client'

import { useState, type FormEvent } from 'react'
import { KeyRound, LogOut, UserRound } from 'lucide-react'
import { navigateWithTransition } from '@/components/route-transition-overlay'
import { WorkspaceDialog, WorkspaceError, workspaceUi } from '@/components/workspace-ui'
import { roleLabels, type AccountProfile } from '@/lib/account-profile'
import { productionFetch } from '@/lib/production-client'

const sessionDate = new Intl.DateTimeFormat('es-EC', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Guayaquil',
})

export function AccountDialog({ account, onClose }: { account: AccountProfile; onClose: () => void }) {
  const [view, setView] = useState<'profile' | 'pin' | 'logout'>('profile')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  function show(next: typeof view) {
    setError('')
    setView(next)
  }

  async function changePin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setError('')
    const values = Object.fromEntries(new FormData(event.currentTarget))
    try {
      await productionFetch('/api/account/pin', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values),
      })
      setSaved(true)
      show('profile')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo cambiar el PIN.')
    } finally {
      setPending(false)
    }
  }

  async function logout() {
    if (pending) return
    setPending(true)
    setError('')
    try {
      await productionFetch('/api/profile-logout', { method: 'POST' })
      onClose()
      navigateWithTransition('/', { replace: true, label: 'Cerrando sesión…' })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo cerrar la sesión.')
      setPending(false)
    }
  }

  return <WorkspaceDialog title={view === 'pin' ? 'Cambiar PIN' : view === 'logout' ? 'Cerrar sesión' : 'Mi perfil'} onClose={() => { if (!pending) onClose() }}>
    {view === 'profile' && <div className="grid gap-4">
      <div className="flex items-center gap-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[#e4f0e7] text-[#24523b] dark:bg-[#234634] dark:text-[#c9e7d0]"><UserRound className="size-6" aria-hidden="true" /></span>
        <div className="min-w-0 wrap-anywhere">
          <p className="font-semibold">{account.name}</p>
          {account.username && <p className="text-sm text-muted-foreground">@{account.username}{account.jobTitle && ` · ${account.jobTitle}`}</p>}
        </div>
      </div>
      <dl className="grid gap-3 rounded-xl border border-border p-4 text-sm sm:grid-cols-2">
        <div className="sm:col-span-2"><dt className="text-muted-foreground">Rol</dt><dd className="font-medium">{roleLabels[account.role]}</dd></div>
        <div><dt className="text-muted-foreground">Inicio de sesión</dt><dd><time dateTime={account.signedInAt}>{sessionDate.format(new Date(account.signedInAt))}</time></dd></div>
        <div><dt className="text-muted-foreground">Sesión válida hasta</dt><dd><time dateTime={account.expiresAt}>{sessionDate.format(new Date(account.expiresAt))}</time></dd></div>
      </dl>
      {saved && <p role="status" className="text-sm">PIN actualizado. Las demás sesiones de tu cuenta se cerraron.</p>}
      <div className="flex flex-wrap gap-2">
        {account.username && <button type="button" onClick={() => show('pin')} className={workspaceUi.button}><KeyRound className="size-4" aria-hidden="true" /> Cambiar PIN</button>}
        <button type="button" onClick={() => show('logout')} className={`${workspaceUi.button} text-destructive`}><LogOut className="size-4" aria-hidden="true" /> Cerrar sesión</button>
      </div>
    </div>}
    {view === 'pin' && <form className="grid gap-4" onSubmit={changePin}>
      <p className="text-sm text-muted-foreground">Al guardar el nuevo PIN, se cerrarán tus sesiones en otros dispositivos.</p>
      <label className="grid gap-1 text-sm">PIN actual<input className={workspaceUi.input} name="currentPin" type="password" autoComplete="current-password" inputMode="numeric" pattern="[0-9]{6,12}" maxLength={12} required readOnly={pending} /></label>
      <label className="grid gap-1 text-sm">Nuevo PIN (6 a 12 dígitos)<input className={workspaceUi.input} name="pin" type="password" autoComplete="new-password" inputMode="numeric" pattern="[0-9]{6,12}" maxLength={12} required readOnly={pending} /></label>
      <label className="grid gap-1 text-sm">Confirmar PIN<input className={workspaceUi.input} name="confirmPin" type="password" autoComplete="new-password" inputMode="numeric" pattern="[0-9]{6,12}" maxLength={12} required readOnly={pending} /></label>
      {error && <WorkspaceError message={error} />}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending} onClick={() => show('profile')} className={workspaceUi.button}>Volver al perfil</button>
        <button type="submit" disabled={pending} className={workspaceUi.primary}>{pending ? 'Guardando…' : 'Guardar PIN'}</button>
      </div>
    </form>}
    {view === 'logout' && <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">Se cerrará tu sesión actual y volverás al inicio.</p>
      {error && <WorkspaceError message={error} />}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending} onClick={() => show('profile')} className={workspaceUi.button}>Volver al perfil</button>
        <button type="button" disabled={pending} onClick={() => void logout()} className={`${workspaceUi.button} text-destructive`}>{pending ? 'Cerrando sesión…' : 'Cerrar sesión'}</button>
      </div>
    </div>}
  </WorkspaceDialog>
}
