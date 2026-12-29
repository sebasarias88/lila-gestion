import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import {
  ArrowLeftRight,
  Building2,
  Coins,
  ClipboardList,
  SlidersHorizontal,
  DatabaseZap,
  FileSpreadsheet,
  Globe,
  Landmark,
  PackageSearch,
  Settings,
  UsersRound,
  BarChart3,
  Bell,
  BookUser,
  CircleHelp,
  Boxes,
  CalendarClock,
  FileText,
  LogOut,
  Menu,
  ReceiptText,
  ScanBarcode,
  ShieldAlert,
  ShoppingBag,
  Truck,
  Vault,
  Wallet,
  Wifi,
  WifiOff,
  X,
  BookOpenCheck,
  Percent,
} from 'lucide-react'
import { useCurrentUser, useSession } from '@/lib/session'
import { mode, staticData } from '@/lib/backend'
import { setSimulatedOffline, useOnline } from '@/lib/online'
import { branchName } from '@/lib/format'
import { Segmented, cx } from './ui'
import { HelpChat } from '@/features/assistant/HelpChat'
import { TelegramPanel } from '@/features/notifications/TelegramPanel'
import { useNotifications } from '@/features/notifications/notifications'
import type { BranchId, Role } from '@/lib/types'

type NavItem = { to: string; label: string; icon: ReactNode; roles?: Role[] }
type NavGroup = { title: string; items: NavItem[] }

const nav: NavGroup[] = [
  {
    title: 'Día a día',
    items: [
      { to: '/panel', label: 'Panel', icon: <BarChart3 className="size-5" />, roles: ['owner'] },
      { to: '/caja', label: 'Vender', icon: <ScanBarcode className="size-5" />, roles: ['owner', 'seller'] },
      { to: '/ventas', label: 'Ventas', icon: <ReceiptText className="size-5" /> },
      { to: '/cotizaciones', label: 'Cotizaciones', icon: <FileText className="size-5" />, roles: ['owner', 'seller'] },
      { to: '/pedidos-web', label: 'Pedidos web', icon: <Globe className="size-5" />, roles: ['owner', 'seller'] },
      { to: '/cierre', label: 'Caja y cierre', icon: <Vault className="size-5" /> },
      { to: '/clientes', label: 'Clientes y fiados', icon: <BookUser className="size-5" /> },
    ],
  },
  {
    title: 'Inventario',
    items: [
      { to: '/inventario', label: 'Inventario', icon: <Boxes className="size-5" /> },
      { to: '/traslados', label: 'Traslados', icon: <ArrowLeftRight className="size-5" />, roles: ['owner', 'seller'] },
      { to: '/ajuste-inventario', label: 'Ajuste de inventario', icon: <SlidersHorizontal className="size-5" />, roles: ['owner'] },
      { to: '/conteos', label: 'Conteos', icon: <ClipboardList className="size-5" />, roles: ['owner', 'seller'] },
      { to: '/compras', label: 'Compras', icon: <Truck className="size-5" />, roles: ['owner', 'accountant'] },
      { to: '/proveedores', label: 'Proveedores', icon: <Building2 className="size-5" />, roles: ['owner', 'accountant'] },
      { to: '/sugerido', label: 'Sugerido de compra', icon: <PackageSearch className="size-5" />, roles: ['owner'] },
    ],
  },
  {
    title: 'Dinero',
    items: [
      { to: '/cuentas', label: 'Cuentas y dinero', icon: <Coins className="size-5" />, roles: ['owner', 'accountant'] },
      { to: '/por-cobrar', label: 'Addi y Sistecrédito', icon: <CalendarClock className="size-5" />, roles: ['owner', 'accountant'] },
      { to: '/bancos', label: 'Bancos y transferencias', icon: <Landmark className="size-5" />, roles: ['owner', 'accountant'] },
      { to: '/gastos', label: 'Gastos', icon: <Wallet className="size-5" /> },
      { to: '/nomina', label: 'Nómina electrónica', icon: <UsersRound className="size-5" />, roles: ['owner', 'accountant'] },
      { to: '/reportes', label: 'Reportes', icon: <FileSpreadsheet className="size-5" />, roles: ['owner', 'accountant'] },
      { to: '/impuestos', label: 'Impuestos (IVA)', icon: <Percent className="size-5" />, roles: ['owner', 'accountant'] },
      { to: '/contabilidad', label: 'Contabilidad', icon: <BookOpenCheck className="size-5" />, roles: ['owner', 'accountant'] },
    ],
  },
  {
    title: 'Sistema',
    items: [
      { to: '/auditoria', label: 'Auditoría', icon: <ShieldAlert className="size-5" />, roles: ['owner', 'accountant'] },
      { to: '/importar', label: 'Traer datos de Alegra', icon: <DatabaseZap className="size-5" />, roles: ['owner'] },
      { to: '/configuracion', label: 'Configuración', icon: <Settings className="size-5" />, roles: ['owner'] },
    ],
  },
]

export function Shell({ children }: { children: ReactNode }) {
  const { user, branch, isOwner } = useCurrentUser()
  const { logout, setOwnerBranch } = useSession()
  const online = useOnline()
  const path = useRouterState({ select: s => s.location.pathname })
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [help, setHelp] = useState(false)
  const [bell, setBell] = useState(false)
  const unread = useNotifications(s => s.unread)
  const groups = nav.map(g => ({ ...g, items: g.items.filter(n => !n.roles || (user && n.roles.includes(user.role))) })).filter(g => g.items.length)

  const sidebar = (
    <nav className="flex h-full flex-col p-3">
      <div className="mb-4 flex items-center gap-2 px-2 pt-1">
        <div className="grid size-9 place-items-center rounded-xl bg-lila-600 text-lg font-black text-white">L</div>
        <div>
          <div className="font-extrabold leading-tight">Lila Gestión</div>
          <div className="text-xs text-ink-soft">{mode === 'demo' ? 'Demo · datos de prueba' : 'Lila Store'}</div>
        </div>
      </div>
      <div className="-mx-1 min-h-0 flex-1 space-y-4 overflow-auto px-1">
        {groups.map(g => (
          <div key={g.title}>
            <div className="mb-1 px-3 text-[11px] font-extrabold uppercase tracking-wider text-ink-soft/70">{g.title}</div>
            <div className="space-y-0.5">
              {g.items.map(n => {
                const active = path === n.to || path.startsWith(n.to + '/')
                return (
                  <Link
                    key={n.to}
                    to={n.to}
                    onClick={() => setOpen(false)}
                    className={cx(
                      'flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-bold transition',
                      active ? 'bg-lila-600 text-white shadow-sm' : 'text-ink-soft hover:bg-lila-50 hover:text-ink',
                    )}
                  >
                    {n.icon}
                    {n.label}
                  </Link>
                )
              })}
            </div>
          </div>
        ))}
      </div>
      {mode === 'demo' && (
        <div className="mt-3 rounded-2xl bg-lila-50 p-3 text-xs text-ink-soft">
          <div className="flex items-center gap-1.5 font-bold text-ink">
            <ShoppingBag className="size-4 text-lila-600" /> Conectado a lilastore.com.co
          </div>
          Pedidos web y stock en tiempo real (en el sistema real).
        </div>
      )}
    </nav>
  )

  return (
    <div className="flex h-full">
      <aside className="hidden w-64 shrink-0 border-r border-line bg-white lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 bg-ink/40 lg:hidden" onClick={() => setOpen(false)}>
          <aside className="relative h-full w-72 max-w-[85vw] overflow-y-auto bg-white" onClick={e => e.stopPropagation()}>
            <button className="absolute top-4 right-3 rounded-lg bg-white p-1" onClick={() => setOpen(false)} aria-label="Cerrar menú">
              <X className="size-5" />
            </button>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-1.5 border-b border-line bg-white/80 px-2 py-2 backdrop-blur sm:gap-3 sm:px-4 sm:py-2.5">
          <button className="shrink-0 rounded-lg p-2 hover:bg-muted lg:hidden" onClick={() => setOpen(true)} aria-label="Abrir menú">
            <Menu className="size-5" />
          </button>
          {user?.role !== 'seller' ? (
            <Segmented<BranchId>
              size="sm"
              className="shrink-0"
              value={branch}
              onChange={setOwnerBranch}
              options={[
                { value: 'armenia', label: 'Armenia' },
                { value: 'quimbaya', label: 'Quimbaya' },
              ]}
            />
          ) : (
            <span className="truncate rounded-xl bg-muted px-2.5 py-1.5 text-xs font-bold sm:px-3 sm:text-sm">Sede {branchName[branch]}</span>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
            <button
              onClick={() => setSimulatedOffline(online)}
              title="Simula que se cae el internet para ver cómo sigue vendiendo"
              className={cx(
                'flex items-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-bold transition cursor-pointer max-[359px]:hidden sm:px-3',
                online ? 'bg-ok-soft text-ok' : 'bg-warn-soft text-warn animate-pulse',
              )}
            >
              {online ? <Wifi className="size-4" /> : <WifiOff className="size-4" />}
              <span className="hidden sm:inline">{online ? 'En línea' : 'Sin internet (simulado)'}</span>
            </button>
            <button
              onClick={() => setHelp(true)}
              className="flex items-center gap-1.5 rounded-xl bg-lila-600 px-2 py-1.5 text-xs sm:px-3 font-bold text-white shadow-sm hover:bg-lila-700 cursor-pointer"
            >
              <CircleHelp className="size-4" />
              <span className="hidden sm:inline">Ayuda</span>
            </button>
            {isOwner && (
              <button onClick={() => setBell(true)} className="relative rounded-xl p-1.5 text-ink-soft hover:bg-muted cursor-pointer sm:p-2" title="Alertas que te llegan por Telegram">
                <Bell className="size-5" />
                {unread > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 grid min-w-5 place-items-center rounded-full bg-bad px-1 text-[11px] font-black text-white">{unread > 9 ? '9+' : unread}</span>
                )}
              </button>
            )}
            <div className="hidden text-right sm:block">
              <div className="text-sm font-bold leading-tight">{user?.name}</div>
              <div className="text-xs text-ink-soft">{isOwner ? 'Dueña' : user?.role === 'accountant' ? 'Contadora' : 'Vendedora'}</div>
            </div>
            <button
              onClick={() => {
                logout()
                navigate({ to: '/login' })
              }}
              className="rounded-lg p-1.5 text-ink-soft hover:bg-muted cursor-pointer sm:p-2"
              title="Cambiar de usuario"
            >
              <LogOut className="size-5" />
            </button>
          </div>
        </header>
        {mode === 'remote' && (staticData as { dianMode?: string }).dianMode !== 'live' && (
          <div className="border-b border-warn/20 bg-warn-soft px-4 py-1.5 text-center text-xs font-bold text-warn">
            Modo de prueba: las facturas todavía no se envían a la DIAN (falta conectar el proveedor).
          </div>
        )}
        <main className="min-h-0 min-w-0 flex-1 overflow-auto p-3 sm:p-6">{children}</main>
        <HelpChat open={help} onClose={() => setHelp(false)} />
        {isOwner && <TelegramPanel open={bell} onClose={() => setBell(false)} />}
      </div>
    </div>
  )
}
