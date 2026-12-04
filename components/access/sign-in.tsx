'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useId, useRef, useState, type FormEvent, type Ref } from 'react'
import { BarChart3, CheckCircle2, Eye, EyeOff, Leaf, LogIn, ShieldCheck, UserPlus } from 'lucide-react'
import { FacivitecHorizontal, FacivitecMark } from '@/components/brand-logo'
import { navigateWithTransition } from '@/components/route-transition-overlay'
import { ThemeToggle } from '@/components/theme-toggle'
import { WorkspaceDialog, WorkspaceError, workspaceUi } from '@/components/workspace-ui'
import { productionFetch } from '@/lib/production-client'

const field = `${workspaceUi.input} min-h-12 px-3.5 text-base`
const label = 'grid gap-1.5 text-sm font-semibold'
const hint = 'text-sm font-normal leading-5 text-muted-foreground'
const primary = `${workspaceUi.primary} min-h-12 bg-[#24543d] px-5 text-base hover:bg-[#193d2c] dark:bg-[#b3e2bb] dark:text-[#173323] dark:hover:bg-[#c6efcd]`
const iconButton = `${workspaceUi.button} size-11 bg-white/70 p-0 text-[#24543d] dark:bg-[#17251d] dark:text-[#cae8d1]`
const jsonHeaders = { 'Content-Type': 'application/json' }

function Credentials({ pending, initial = false, pinRef, onSubmit, username, onUsername }: {
  pending: boolean
  initial?: boolean
  pinRef?: Ref<HTMLInputElement>
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  username?: string
  onUsername?: (value: string) => void
}) {
  const [showPin, setShowPin] = useState(false)
  const pinId = useId()

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      {!initial && <label className={label}>Nombre de usuario
        <input name="username" value={username} onChange={onUsername ? (event) => onUsername(event.target.value) : undefined} placeholder="Ej. ana.perez" autoComplete="username" autoCapitalize="none" spellCheck={false} minLength={3} maxLength={32} required readOnly={pending} className={field} />
      </label>}
      <div className="grid gap-1.5">
        <label className="text-sm font-semibold" htmlFor={pinId}>{initial ? 'PIN inicial' : 'PIN'}</label>
        <div className="relative">
          <input ref={pinRef} id={pinId} name="pin" type={showPin ? 'text' : 'password'} inputMode={initial ? undefined : 'numeric'} autoComplete="current-password" pattern={initial ? undefined : '[0-9]{6,12}'} minLength={initial ? 4 : 6} maxLength={12} required readOnly={pending} aria-describedby={`${pinId}-hint`} className={`${field} pr-12`} />
          <button type="button" className="absolute inset-y-1 right-1 grid w-10 place-items-center rounded-lg text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-emerald-600" onClick={() => setShowPin(!showPin)} aria-label={showPin ? 'Ocultar PIN' : 'Mostrar PIN'}>
            {showPin ? <EyeOff className="size-5" aria-hidden="true" /> : <Eye className="size-5" aria-hidden="true" />}
          </button>
        </div>
        <p id={`${pinId}-hint`} className={hint}>{initial ? 'Usa el PIN inicial configurado para este sistema.' : 'Escribe tu PIN de 6 a 12 dígitos.'}</p>
      </div>
      <button type="submit" disabled={pending} className={primary}><LogIn className="size-4" aria-hidden="true" />{pending ? 'Ingresando…' : 'Iniciar sesión'}</button>
    </form>
  )
}

export function SignIn() {
  const [dialog, setDialog] = useState<'register' | 'admin' | 'initial' | null>(null)
  const [initialAccess, setInitialAccess] = useState(false)
  const [username, setUsername] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [dialogError, setDialogError] = useState('')
  const [pending, setPending] = useState(false)
  const pinRef = useRef<HTMLInputElement>(null)

  function openAdmin() {
    setDialogError('')
    setInitialAccess(false)
    setDialog('admin')
    void productionFetch<{ initialAccess: boolean }>('/api/profile-login')
      .then((data) => setInitialAccess(data.initialAccess))
      .catch(() => {})
  }

  async function signIn(event: FormEvent<HTMLFormElement>, access: 'workspace' | 'admin') {
    event.preventDefault()
    if (pending) return
    const reportError = access === 'admin' ? setDialogError : setError
    reportError('')
    setPending(true)
    const form = event.currentTarget
    const credentials = Object.fromEntries(new FormData(form))
    try {
      const { destination } = await productionFetch<{ destination: string }>('/api/profile-login', {
        method: 'POST', headers: jsonHeaders,
        body: JSON.stringify({ ...credentials, access, bootstrap: dialog === 'initial' }),
      })
      setDialog(null)
      navigateWithTransition(destination, { label: 'Iniciando sesión…' })
    } catch (failure) {
      reportError(failure instanceof Error ? failure.message : 'No se pudo iniciar sesión.')
      const pin = form.elements.namedItem('pin')
      if (pin instanceof HTMLInputElement) {
        pin.value = ''
        pin.focus()
      }
      setPending(false)
    }
  }

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setDialogError('')
    const data = Object.fromEntries(new FormData(event.currentTarget))
    if (data.pin !== data.confirmPin) {
      setDialogError('Los PIN ingresados deben coincidir.')
      return
    }
    setPending(true)
    try {
      const user = await productionFetch<{ username: string }>('/api/profile-register', {
        method: 'POST', headers: jsonHeaders, body: JSON.stringify(data),
      })
      setDialog(null)
      setUsername(user.username)
      setError('')
      setNotice('Cuenta creada. Ingresa con el PIN que acabas de elegir.')
      window.requestAnimationFrame(() => pinRef.current?.focus())
    } catch (failure) {
      setDialogError(failure instanceof Error ? failure.message : 'No se pudo registrar la cuenta.')
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="min-h-dvh bg-[#f3f6ef] text-[#193328] dark:bg-[#0e1712] dark:text-[#edf5ec]">
      <div className="mx-auto flex min-h-dvh max-w-7xl flex-col px-4 sm:px-8">
        <header className="flex items-center justify-between gap-3 py-5 sm:py-6">
          <div className="flex items-center gap-3">
            <FacivitecMark alt="" />
            <span className="text-lg font-bold tracking-tight sm:text-xl">Lodana Agro</span>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle className={iconButton} />
            <button type="button" title="Acceso administrativo" aria-haspopup="dialog" className={`${iconButton} w-auto min-w-11 sm:px-3`} onClick={openAdmin} disabled={pending}>
              <ShieldCheck className="size-5 shrink-0" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Acceso administrativo</span>
            </button>
          </div>
        </header>

        <div className="my-auto grid overflow-hidden rounded-[1.75rem] border border-[#d6e3d7] bg-white shadow-[0_18px_55px_-38px_#264c37] dark:border-[#2c3e32] dark:bg-[#15211a] md:grid-cols-[1fr_1.05fr]">
          <section className="mx-auto flex w-full max-w-[33rem] flex-col justify-center px-5 py-8 sm:px-12 sm:py-11 lg:px-14 lg:py-12" aria-labelledby="sign-in-title">
            <span className="mb-5 grid size-12 place-items-center rounded-2xl bg-[#dfefdf] text-[#24543d] dark:bg-[#253c2d] dark:text-[#b3e2bb]"><Leaf className="size-6" aria-hidden="true" /></span>
            <h1 id="sign-in-title" className="text-3xl font-bold tracking-tight sm:text-4xl">Producción agrícola</h1>
            <p className="mt-2 leading-6 text-muted-foreground">Ingresa con tu usuario y PIN para registrar la actividad de la finca o consultar tus reportes.</p>
            <div className="mt-6 grid gap-3">
              {notice && <p role="status" className="flex gap-2 rounded-xl bg-[#e5f3e7] p-3 text-sm text-[#24543d] dark:bg-[#233d2c] dark:text-[#d6f0d9]"><CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />{notice}</p>}
              {error && <WorkspaceError message={error} />}
              <Credentials pending={pending} pinRef={pinRef} username={username} onUsername={setUsername} onSubmit={(event) => void signIn(event, 'workspace')} />
              <p className={hint}>Si olvidaste tu PIN, solicita un restablecimiento a la administración.</p>
            </div>
            <div className="mt-5 grid gap-2 border-t border-border pt-5">
              <p className="text-sm font-medium">¿Primera vez en Lodana Agro?</p>
              <button type="button" disabled={pending} aria-haspopup="dialog" className={`${workspaceUi.button} min-h-11 justify-self-start px-4`} onClick={() => { setDialogError(''); setDialog('register') }}>
                <UserPlus className="size-4" aria-hidden="true" /> Registrar usuario
              </button>
            </div>
          </section>
          <aside className="relative isolate flex min-h-52 items-end overflow-hidden bg-[#254633] p-6 text-white sm:p-8 md:min-h-full lg:p-10" aria-label="Finca Experimental Lodana">
            <Image src="/brand/lodana-field.webp" fill sizes="(max-width: 767px) 100vw, (max-width: 1280px) 50vw, 620px" alt="" className="-z-20 object-cover object-[center_46%]" />
            <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-t from-[#0a2518]/95 via-[#0b271a]/45 to-transparent" />
            <div className="max-w-md">
              <p className="text-sm font-semibold tracking-wide text-[#e0f2d9]">ULEAM · Manabí, Ecuador</p>
              <p className="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl">Finca Experimental Lodana</p>
              <Link href="/consultas" className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/50 bg-[#102e21]/70 px-3 text-sm font-semibold transition hover:bg-[#183c2b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                <BarChart3 className="size-4" aria-hidden="true" /> Ver estadísticas públicas
              </Link>
            </div>
          </aside>
        </div>

        <footer className="flex items-center justify-center py-6">
          <FacivitecHorizontal className="h-8 w-auto" />
        </footer>
      </div>

      {dialog && <WorkspaceDialog title={dialog === 'register' ? 'Registrar usuario' : dialog === 'initial' ? 'Acceso administrativo inicial' : 'Acceso administrativo'} onClose={() => { if (!pending) setDialog(null) }}>
        {dialog === 'register' ? (
          <form className="grid gap-4" onSubmit={register}>
            <p className={hint}>Crea tu cuenta para acceder al espacio de Producción agrícola.</p>
            <label className={label}>Nombres completos<input className={field} name="fullName" autoComplete="name" minLength={2} maxLength={120} required readOnly={pending} /></label>
            <label className={label}>Cargo<input className={field} name="jobTitle" autoComplete="organization-title" placeholder="Ej. Técnico agrícola" minLength={2} maxLength={100} required readOnly={pending} /></label>
            <label className={label}>Nombre de usuario<input className={field} name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} minLength={3} maxLength={32} required readOnly={pending} />
              <span className={hint}>Usa de 3 a 32 caracteres. Empieza con una letra o número y puedes incluir puntos, guiones y guiones bajos.</span>
            </label>
            <label className={label}>PIN<input className={field} name="pin" type="password" inputMode="numeric" autoComplete="new-password" pattern="[0-9]{6,12}" maxLength={12} required readOnly={pending} />
              <span className={hint}>Elige de 6 a 12 dígitos y evita secuencias o patrones repetidos.</span>
            </label>
            <label className={label}>Confirmar PIN<input className={field} name="confirmPin" type="password" inputMode="numeric" autoComplete="new-password" pattern="[0-9]{6,12}" maxLength={12} required readOnly={pending} /></label>
            {dialogError && <WorkspaceError message={dialogError} />}
            <button type="submit" className={primary} disabled={pending}>{pending ? 'Creando cuenta…' : 'Crear cuenta'}</button>
          </form>
        ) : (
          <div className="grid gap-4">
            <p className={hint}>{dialog === 'initial' ? 'Este acceso te permite configurar la cuenta única de administración.' : 'Ingresa con el usuario y PIN de la cuenta única de administración.'}</p>
            {dialogError && <WorkspaceError message={dialogError} />}
            <Credentials key={dialog} pending={pending} initial={dialog === 'initial'} onSubmit={(event) => void signIn(event, 'admin')} />
            {initialAccess && <button type="button" disabled={pending} className="justify-self-start text-sm font-semibold underline underline-offset-4" onClick={() => { setDialogError(''); setDialog(dialog === 'admin' ? 'initial' : 'admin') }}>
              {dialog === 'admin' ? 'Usar el PIN de configuración inicial' : 'Volver al acceso administrativo'}
            </button>}
          </div>
        )}
      </WorkspaceDialog>}
    </main>
  )
}
