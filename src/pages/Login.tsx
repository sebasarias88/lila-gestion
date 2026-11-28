import { useNavigate } from '@tanstack/react-router'
import { Crown, Store } from 'lucide-react'
import { staticData } from '@/lib/mock/db'
import { useSession } from '@/lib/session'
import { branchName } from '@/lib/format'

export function LoginPage() {
  const login = useSession(s => s.login)
  const navigate = useNavigate()
  return (
    <div className="grid min-h-full place-items-center bg-gradient-to-br from-lila-100 via-bg to-white p-6">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 grid size-16 place-items-center rounded-3xl bg-lila-600 text-3xl font-black text-white shadow-lg shadow-lila-600/30">L</div>
          <h1 className="text-3xl font-extrabold tracking-tight">Lila Gestión</h1>
          <p className="mt-1 text-ink-soft">Ventas, inventario, caja y facturación electrónica en un solo lugar.</p>
        </div>
        <div className="rounded-3xl border border-line bg-white p-3 shadow-xl shadow-lila-600/5">
          <p className="px-3 pt-2 pb-3 text-sm font-bold text-ink-soft">¿Quién va a usar el sistema?</p>
          {staticData.users
            .filter(u => u.active)
            .map(u => (
              <button
                key={u.id}
                onClick={() => {
                  login(u.id)
                  navigate({ to: u.role === 'owner' ? '/panel' : '/caja' })
                }}
                className="flex w-full items-center gap-3 rounded-2xl p-3 text-left transition hover:bg-lila-50 cursor-pointer"
              >
                <div className="grid size-11 place-items-center rounded-2xl bg-lila-100 text-lila-700">{u.role === 'owner' ? <Crown className="size-5" /> : <Store className="size-5" />}</div>
                <div>
                  <div className="font-bold">{u.name}</div>
                  <div className="text-sm text-ink-soft">{u.role === 'owner' ? 'Dueña · ve las dos sedes y todo el negocio' : `Vendedora · sede ${branchName[u.branch!]}`}</div>
                </div>
              </button>
            ))}
        </div>
        <p className="mt-4 text-center text-xs text-ink-soft">Demo con datos de prueba. Nada de lo que hagas aquí afecta el negocio real.</p>
      </div>
    </div>
  )
}
