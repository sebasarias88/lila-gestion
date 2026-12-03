import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { ArrowLeft, Crown, LogOut, Store } from 'lucide-react'
import toast from 'react-hot-toast'
import { auth, mode, refreshBootstrap, staticData, type AuthStatus } from '@/lib/backend'
import { useSession } from '@/lib/session'
import { branchName } from '@/lib/format'
import { Button, Input, Skeleton } from '@/components/ui'
import type { User } from '@/lib/types'

function Frame({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="grid min-h-full place-items-center bg-gradient-to-br from-lila-100 via-bg to-white p-4 sm:p-6">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 grid size-16 place-items-center rounded-3xl bg-lila-600 text-3xl font-black text-white shadow-lg shadow-lila-600/30">L</div>
          <h1 className="text-3xl font-extrabold tracking-tight">Lila Gestión</h1>
          <p className="mt-1 text-ink-soft">Ventas, inventario, caja y facturación electrónica en un solo lugar.</p>
        </div>
        <div className="rounded-3xl border border-line bg-white p-3 shadow-xl shadow-lila-600/5">{children}</div>
        {footer}
      </div>
    </div>
  )
}

function UserButton({ u, onClick }: { u: User; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex w-full cursor-pointer items-center gap-3 rounded-2xl p-3 text-left transition hover:bg-lila-50">
      <div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-lila-100 text-lila-700">{u.role === 'owner' ? <Crown className="size-5" /> : <Store className="size-5" />}</div>
      <div className="min-w-0">
        <div className="font-bold">{u.name}</div>
        <div className="text-sm text-ink-soft">{u.role === 'owner' ? 'Dueña · ve las dos sedes y todo el negocio' : `Vendedora · sede ${u.branch ? branchName[u.branch] : ''}`}</div>
      </div>
    </button>
  )
}

export function LoginPage() {
  return mode === 'demo' ? <DemoLogin /> : <RealLogin />
}

/** Public demo: pick a person, no password. */
function DemoLogin() {
  const login = useSession(s => s.login)
  const navigate = useNavigate()
  return (
    <Frame footer={<p className="mt-4 text-center text-xs text-ink-soft">Demo con datos de prueba. Nada de lo que hagas aquí afecta el negocio real.</p>}>
      <p className="px-3 pt-2 pb-3 text-sm font-bold text-ink-soft">¿Quién va a usar el sistema?</p>
      {staticData.users
        .filter(u => u.active)
        .map(u => (
          <UserButton
            key={u.id}
            u={u}
            onClick={() => {
              login(u.id)
              navigate({ to: u.role === 'owner' ? '/panel' : '/caja' })
            }}
          />
        ))}
    </Frame>
  )
}

/**
 * Real system: the device is opened with the owner's email and password; then each
 * person enters with their PIN. The very first time it creates the owner.
 */
function RealLogin() {
  const [status, setStatus] = useState<AuthStatus | null>(null)
  const [error, setError] = useState('')
  const load = () =>
    auth
      .status()
      .then(setStatus)
      .catch(() => setError('No hay conexión con el servidor. Revisa el internet y vuelve a intentar.'))
  useEffect(() => {
    load()
  }, [])

  if (error)
    return (
      <Frame>
        <div className="space-y-3 p-3 text-center">
          <p className="text-sm font-semibold text-bad">{error}</p>
          <Button variant="secondary" onClick={() => (setError(''), load())}>
            Reintentar
          </Button>
        </div>
      </Frame>
    )
  if (!status)
    return (
      <Frame>
        <div className="space-y-3 p-3">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      </Frame>
    )
  if (status.setupNeeded) return <SetupForm onDone={load} />
  if (!status.session) return <DeviceLogin onDone={load} />
  return <ChooseUser users={status.session.users} onSignedOut={load} />
}

function SetupForm({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ name: '', email: '', password: '', pin: '' })
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      await auth.setup(f)
      toast.success('Listo. El sistema quedó configurado.')
      onDone()
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Frame>
      <form onSubmit={submit} className="space-y-3 p-3">
        <div>
          <div className="font-extrabold">Configurar por primera vez</div>
          <p className="text-sm text-ink-soft">Crea el usuario de la dueña. Con este correo y contraseña se abre el sistema en cada equipo.</p>
        </div>
        <Input label="Nombre" required value={f.name} onChange={e => setF({ ...f, name: e.target.value })} />
        <Input label="Correo" type="email" required autoComplete="username" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} />
        <Input label="Contraseña (8 o más caracteres)" type="password" required minLength={8} autoComplete="new-password" value={f.password} onChange={e => setF({ ...f, password: e.target.value })} />
        <Input label="PIN de 4 a 6 números" type="password" inputMode="numeric" required value={f.pin} onChange={e => setF({ ...f, pin: e.target.value.replace(/\D/g, '').slice(0, 6) })} />
        <Button type="submit" className="w-full" loading={busy}>
          Crear y entrar
        </Button>
      </form>
    </Frame>
  )
}

function DeviceLogin({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await auth.login(email, password)
      onDone()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Frame footer={<p className="mt-4 text-center text-xs text-ink-soft">Este equipo queda abierto 30 días. Después cada persona entra con su PIN.</p>}>
      <form onSubmit={submit} className="space-y-3 p-3">
        <div className="font-extrabold">Abrir el sistema en este equipo</div>
        <Input label="Correo" type="email" required autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} />
        <Input label="Contraseña" type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />
        {error && <p className="text-sm font-semibold text-bad">{error}</p>}
        <Button type="submit" className="w-full" loading={busy}>
          Entrar
        </Button>
      </form>
    </Frame>
  )
}

function ChooseUser({ users, onSignedOut }: { users: User[]; onSignedOut: () => void }) {
  const login = useSession(s => s.login)
  const navigate = useNavigate()
  const [picked, setPicked] = useState<User | null>(null)
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [closing, setClosing] = useState(false)
  const [error, setError] = useState('')

  const enter = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!picked) return
    setBusy(true)
    setError('')
    try {
      const { user } = await auth.switchUser(picked.id, pin)
      await refreshBootstrap()
      login(user.id)
      navigate({ to: user.role === 'owner' ? '/panel' : '/caja' })
    } catch (err) {
      setError((err as Error).message)
      setPin('')
    } finally {
      setBusy(false)
    }
  }

  const closeDevice = async () => {
    setClosing(true)
    try {
      await auth.logout()
      useSession.getState().logout()
      onSignedOut()
    } finally {
      setClosing(false)
    }
  }

  return (
    <Frame
      footer={
        <div className="mt-4 text-center">
          <Button variant="ghost" size="sm" icon={<LogOut className="size-4" />} loading={closing} onClick={closeDevice}>
            Cerrar el sistema en este equipo
          </Button>
        </div>
      }
    >
      {!picked ? (
        <>
          <p className="px-3 pt-2 pb-3 text-sm font-bold text-ink-soft">¿Quién va a usar el sistema?</p>
          {users.map(u => (
            <UserButton key={u.id} u={u} onClick={() => setPicked(u)} />
          ))}
        </>
      ) : (
        <form onSubmit={enter} className="space-y-3 p-3">
          <button type="button" onClick={() => (setPicked(null), setPin(''), setError(''))} className="flex cursor-pointer items-center gap-1 text-sm font-bold text-ink-soft hover:text-ink">
            <ArrowLeft className="size-4" /> Cambiar de persona
          </button>
          <div className="font-extrabold">Hola, {picked.name}</div>
          <Input
            label="Tu PIN"
            type="password"
            inputMode="numeric"
            autoFocus
            value={pin}
            onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            className="text-center text-2xl tracking-[0.5em]"
          />
          {error && <p className="text-sm font-semibold text-bad">{error}</p>}
          <Button type="submit" className="w-full" loading={busy} disabled={pin.length < 4}>
            Entrar
          </Button>
        </form>
      )}
    </Frame>
  )
}
