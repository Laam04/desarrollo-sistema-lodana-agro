'use client'

import { useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { productionFetch } from '@/lib/production-client'
import { WorkspaceDialog, WorkspaceError, workspaceUi } from '@/components/workspace-ui'
import { navigateWithTransition } from '@/components/route-transition-overlay'
import { roleLabels } from '@/lib/account-profile'
import type { Profile } from '@/lib/profile-session'

const dateFormat = new Intl.DateTimeFormat('es-EC', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Guayaquil' })

type User = {
  id: string
  username: string
  fullName: string
  jobTitle: string
  role: Profile
  active: boolean
  lastLoginAt: string | null
  lockedUntil: string | null
  _count: { sessions: number }
}

type UsersResponse = { users: User[]; hasNext: boolean; currentUserId: string | null; canSetUpAdmin: boolean }
type SessionsResponse = {
  sessions: { id: string; createdAt: string; expiresAt: string; current: boolean }[]
  hasNext: boolean
}
type Dialog = { kind: 'create' | 'setup' } | { kind: 'edit' | 'pin'; user: User }
type SessionTarget = { id: string; name: string }

export function AdminUsersPanel() {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [target, setTarget] = useState<SessionTarget | null>(null)
  const [offset, setOffset] = useState(0)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState('')

  const url = `/api/admin/users?${new URLSearchParams({ q: search, page: String(page) })}`
  const { data, error, mutate } = useSWR<UsersResponse>(url, productionFetch)
  const { data: sessions, error: sessionsError, mutate: refreshSessions } = useSWR<SessionsResponse>(
    target ? `/api/admin/users?userId=${encodeURIComponent(target.id)}&offset=${offset}` : null,
    productionFetch,
  )

  function open(next: Dialog) {
    setFailure('')
    setNotice('')
    setDialog(next)
  }

  async function save(method: 'POST' | 'PATCH', body: object, message: string) {
    if (busy) return
    setBusy(true)
    setFailure('')
    setNotice('')
    try {
      await productionFetch('/api/admin/users', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      if (dialog?.kind === 'setup') {
        navigateWithTransition('/', { label: 'Cuenta de administración creada. Inicia sesión con tu usuario y PIN.' })
        return
      }
      setDialog(null)
      if (method === 'POST') {
        setSearch('')
        setPage(1)
      }
      await Promise.all([mutate(), refreshSessions()])
      setNotice(message)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'No se pudo completar la operación.')
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    if (dialog?.kind === 'create') void save('POST', values, 'Usuario registrado.')
    if (dialog?.kind === 'setup') void save('POST', { ...values, role: 'admin' }, 'Cuenta de administración creada.')
    if (dialog?.kind === 'edit') void save('PATCH', { ...values, userId: dialog.user.id, action: 'edit' }, 'Usuario actualizado.')
    if (dialog?.kind === 'pin') void save('PATCH', { ...values, userId: dialog.user.id, action: 'reset_pin' }, 'PIN actualizado.')
  }

  function showSessions(id: string, name: string) {
    setOffset(0)
    setTarget({ id, name })
    setFailure('')
  }

  function runAction(body: object, question: string, message: string) {
    if (window.confirm(question)) void save('PATCH', body, message)
  }

  const selected = dialog && 'user' in dialog ? dialog.user : null
  const creating = dialog?.kind === 'create' || dialog?.kind === 'setup'

  return (
    <div className="grid gap-5">
      {notice && <p className="text-sm font-medium text-[#2c6048] dark:text-[#8fd1a6]" role="status">{notice}</p>}
      {failure && !dialog && <p className="text-sm text-destructive" role="alert">{failure}</p>}
      {data?.canSetUpAdmin && <section className={`${workspaceUi.panel} grid gap-3 p-5`}>
        <h3 className="font-semibold">Configura la cuenta de administración</h3>
        <p className="text-sm text-muted-foreground">Al guardarla, se cerrará la sesión inicial. Vuelve a ingresar desde Acceso administrativo con el usuario y el PIN que elijas.</p>
        <button type="button" className={`${workspaceUi.primary} justify-self-start`} onClick={() => open({ kind: 'setup' })}>Configurar cuenta</button>
      </section>}
      <section className={workspaceUi.panel}>
        <div className={`${workspaceUi.header} flex flex-wrap items-end justify-between gap-3`}>
          <label className="grid gap-1 text-sm font-medium">
            Buscar usuarios
            <input value={search} maxLength={120} onChange={(event) => { setSearch(event.target.value); setPage(1) }} placeholder="Nombre, usuario o cargo" className={workspaceUi.input} />
          </label>
          <button type="button" className={workspaceUi.primary} onClick={() => open({ kind: 'create' })}>Registrar usuario</button>
        </div>
        {error ? <WorkspaceError message={error.message} retry={() => void mutate()} /> : !data ? (
          <p className="p-5 text-sm text-muted-foreground" role="status">Cargando usuarios…</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead><tr className={workspaceUi.tableHead}>
                  <th scope="col" className="p-3">Usuario</th><th scope="col" className="p-3">Cargo y rol</th>
                  <th scope="col" className="p-3">Estado</th><th scope="col" className="p-3">Último acceso</th><th scope="col" className="p-3">Acciones</th>
                </tr></thead>
                <tbody>
                  {data.users.map((user) => (
                    <tr key={user.id} className={workspaceUi.row}>
                      <td className="p-3"><strong>{user.fullName}</strong><p className="text-muted-foreground">@{user.username}{user.id === data.currentUserId ? ' (tú)' : ''}</p></td>
                      <td className="p-3">{user.jobTitle}<p className="text-muted-foreground">{roleLabels[user.role]}</p></td>
                      <td className="p-3">
                        {user.active ? 'Activo' : 'Deshabilitado'}
                        {user.lockedUntil && <p className="text-destructive">Bloqueado hasta {dateFormat.format(new Date(user.lockedUntil))}</p>}
                      </td>
                      <td className="whitespace-nowrap p-3">{user.lastLoginAt ? dateFormat.format(new Date(user.lastLoginAt)) : 'Sin ingresos'}</td>
                      <td className="min-w-60 p-3">
                        <div className="flex flex-wrap gap-2">
                          <button disabled={busy} className={workspaceUi.button} onClick={() => open({ kind: 'edit', user })}>Editar</button>
                          <button disabled={busy} className={workspaceUi.button} onClick={() => open({ kind: 'pin', user })}>Restablecer PIN</button>
                          <button disabled={busy} className={workspaceUi.button} onClick={() => showSessions(user.id, user.fullName)}>Sesiones ({user._count.sessions})</button>
                          {user.role !== 'admin' && <button disabled={busy} className={workspaceUi.button} onClick={() => runAction(
                            { action: 'set_active', userId: user.id, active: !user.active },
                            user.active ? `¿Deshabilitar a ${user.fullName} y cerrar sus sesiones?` : `¿Habilitar a ${user.fullName}?`,
                            'Estado actualizado.',
                          )}>{user.active ? 'Deshabilitar' : 'Habilitar'}</button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!data.users.length && <p className="p-5 text-sm text-muted-foreground">No hay usuarios que coincidan con la búsqueda.</p>}
            {(page > 1 || data.hasNext) && <div className="flex items-center gap-3 p-4 text-sm">
              <button className={workspaceUi.button} disabled={page === 1} onClick={() => setPage(page - 1)}>Anterior</button>
              <span>Página {page}</span>
              <button className={workspaceUi.button} disabled={!data.hasNext} onClick={() => setPage(page + 1)}>Siguiente</button>
            </div>}
          </>
        )}
      </section>

      {target && <WorkspaceDialog title={`Sesiones de ${target.name}`} onClose={() => { if (!busy) setTarget(null) }}>
        {failure && <p className="mb-3 text-sm text-destructive" role="alert">{failure}</p>}
        {notice && <p className="mb-3 text-sm" role="status">{notice}</p>}
        {sessionsError ? <WorkspaceError message={sessionsError.message} retry={() => void refreshSessions()} /> : sessions ? (
          <ul className="grid gap-3">
            {sessions.sessions.map((session) => <li key={session.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm">
              <div><p>{session.current ? 'Sesión actual' : `Inicio ${dateFormat.format(new Date(session.createdAt))}`}</p>
                <p className="text-muted-foreground">Vence {dateFormat.format(new Date(session.expiresAt))}</p></div>
              {!session.current && <button className={workspaceUi.button} disabled={busy} onClick={() => runAction(
                { action: 'revoke_session', userId: target.id, sessionId: session.id }, '¿Cerrar esta sesión?', 'Sesión cerrada.',
              )}>Cerrar sesión</button>}
            </li>)}
            {!sessions.sessions.length && <li className="text-sm text-muted-foreground">Sin sesiones activas en esta página.</li>}
          </ul>
        ) : <p role="status">Cargando sesiones…</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          {offset > 0 && <button className={workspaceUi.button} onClick={() => setOffset(offset - 25)}>Anterior</button>}
          {sessions?.hasNext && <button className={workspaceUi.button} onClick={() => setOffset(offset + 25)}>Siguiente</button>}
          <button className={workspaceUi.button} disabled={busy} onClick={() => runAction(
            { action: 'revoke_all', userId: target.id }, '¿Cerrar las sesiones de esta cuenta? Tu sesión actual se conservará.', 'Sesiones cerradas.',
          )}>Cerrar otras sesiones</button>
          <button className={workspaceUi.button} disabled={busy} onClick={() => save('PATCH', { action: 'unlock', userId: target.id }, 'Intentos de acceso restablecidos.')}>Restablecer intentos</button>
        </div>
      </WorkspaceDialog>}

      {dialog && <WorkspaceDialog title={dialog.kind === 'setup' ? 'Configurar cuenta de administración' : dialog.kind === 'create' ? 'Registrar usuario' : dialog.kind === 'edit' ? `Editar a ${selected?.fullName}` : `Restablecer PIN de ${selected?.fullName}`} onClose={() => { if (!busy) setDialog(null) }}>
        <form onSubmit={submit} className="grid gap-4">
          {creating && <label className="grid gap-1 text-sm">Usuario
            <input className={workspaceUi.input} name="username" autoComplete="off" minLength={3} maxLength={32} required />
            <span className="text-xs text-muted-foreground">Letras, dígitos, punto, guion y guion bajo.</span>
          </label>}
          {dialog.kind !== 'pin' && <>
            <label className="grid gap-1 text-sm">Nombres completos<input className={workspaceUi.input} name="fullName" defaultValue={selected?.fullName} minLength={2} maxLength={120} required /></label>
            <label className="grid gap-1 text-sm">Cargo<input className={workspaceUi.input} name="jobTitle" defaultValue={selected?.jobTitle} minLength={2} maxLength={100} required /></label>
            {dialog.kind === 'setup' || selected?.role === 'admin' ? <input type="hidden" name="role" value="admin" /> :
              <label className="grid gap-1 text-sm">Rol<select className={workspaceUi.input} name="role" defaultValue={selected?.role ?? 'production'}>
                <option value="production">{roleLabels.production}</option>
                <option value="queries">{roleLabels.queries}</option>
              </select></label>}
          </>}
          {dialog.kind !== 'edit' && <>
            <label className="grid gap-1 text-sm">PIN (6 a 12 dígitos)<input className={workspaceUi.input} name="pin" type="password" inputMode="numeric" autoComplete="new-password" pattern="[0-9]{6,12}" maxLength={12} required /></label>
            <label className="grid gap-1 text-sm">Confirmar PIN<input className={workspaceUi.input} name="confirmPin" type="password" inputMode="numeric" autoComplete="new-password" pattern="[0-9]{6,12}" maxLength={12} required /></label>
          </>}
          {failure && <p className="text-sm text-destructive" role="alert">{failure}</p>}
          <button type="submit" className={workspaceUi.primary} disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
        </form>
      </WorkspaceDialog>}
    </div>
  )
}
