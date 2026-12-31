import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Bell, Building2, CreditCard, FileBadge2, KeyRound, Landmark, MessageSquareText, Plus, Save, Users } from 'lucide-react'
import { api, staticData } from '@/lib/backend'
import { useCurrentUser } from '@/lib/session'
import { branchName, dateOnly, money } from '@/lib/format'
import type { Account, BranchId, PaymentMethod, Role, User } from '@/lib/types'
import { DEFAULT_QUOTE_MESSAGE, fillQuoteMessage, quoteMessageFields } from '@/lib/quoteMessage'
import { Badge, Button, Card, Input, Modal, MoneyInput, PageHeader, Select, Table, cx } from '@/components/ui'
import { TelegramConnect } from '@/features/notifications/TelegramPanel'

type Tab = 'pagos' | 'cuentas' | 'usuarios' | 'sedes' | 'facturacion' | 'cotizaciones' | 'notificaciones'

const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: 'pagos', label: 'Medios de pago', icon: <CreditCard className="size-4" /> },
  { id: 'cuentas', label: 'Cuentas', icon: <Landmark className="size-4" /> },
  { id: 'usuarios', label: 'Usuarios y PIN', icon: <Users className="size-4" /> },
  { id: 'sedes', label: 'Sedes', icon: <Building2 className="size-4" /> },
  { id: 'facturacion', label: 'Facturación DIAN', icon: <FileBadge2 className="size-4" /> },
  { id: 'cotizaciones', label: 'Mensaje de cotización', icon: <MessageSquareText className="size-4" /> },
  { id: 'notificaciones', label: 'Notificaciones', icon: <Bell className="size-4" /> },
]

/** Settings live in the demo backend; bumping this forces the screen to re-read them after a save. */
function useRefresh() {
  const [, setN] = useState(0)
  const qc = useQueryClient()
  return () => {
    setN(n => n + 1)
    void qc.invalidateQueries()
  }
}

export function SettingsPage() {
  const [tab, setTab] = useState<Tab>('pagos')
  return (
    <>
      <PageHeader title="Configuración" subtitle="Todo lo que cambia el funcionamiento del sistema. Cada cambio queda en auditoría." />
      <div className="mb-4 flex flex-wrap gap-2">
        {tabs.map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={cx(
              'flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold transition cursor-pointer',
              tab === t.id ? 'bg-lila-600 text-white' : 'bg-white text-ink-soft hover:bg-lila-50',
            )}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'pagos' && <PaymentMethodsTab />}
      {tab === 'cuentas' && <AccountsTab />}
      {tab === 'usuarios' && <UsersTab />}
      {tab === 'sedes' && <BranchesTab />}
      {tab === 'facturacion' && <InvoicingTab />}
      {tab === 'cotizaciones' && <QuoteMessageTab />}
      {tab === 'notificaciones' && (
        <Card className="max-w-xl space-y-4 p-5">
          <div>
            <div className="font-extrabold">Telegram</div>
            <p className="text-sm text-ink-soft">
              Las alertas (anulaciones, descuentos con PIN, cajón abierto sin venta, cierres con diferencia, traslados y conteos con faltantes, pedidos web) y el resumen del día llegan al Telegram de
              Diana. Telegram es gratis y no bloquea cuentas como pasa con WhatsApp no oficial.
            </p>
          </div>
          <TelegramConnect />
        </Card>
      )}
    </>
  )
}

function PaymentMethodsTab() {
  const { user } = useCurrentUser()
  const refresh = useRefresh()
  const [edit, setEdit] = useState<PaymentMethod | null>(null)
  const accountName = (id: string | null) => (id ? staticData.accounts.find(a => a.id === id)?.name : 'Caja de la sede')
  return (
    <Card>
      <Table head={['Medio', 'Tipo', 'Recargo mayorista', 'Comisión que te cobran', 'Te paga a', 'Entra a', '']}>
        {staticData.paymentMethods.map(m => (
          <tr key={m.id}>
            <td className="px-4 py-3 font-bold">{m.name}</td>
            <td className="px-4 py-3">
              {m.kind === 'entidad' ? <Badge tone="lila">Entidad (cuenta por cobrar)</Badge> : m.kind === 'fiado' ? <Badge tone="warn">Fiado</Badge> : <Badge>Inmediato</Badge>}
            </td>
            <td className="px-4 py-3 text-center tabular">{m.surchargeWholesalePct ? `${m.surchargeWholesalePct}%` : '—'}</td>
            <td className="px-4 py-3 text-center tabular">{m.commissionPct ? `${m.commissionPct}%${m.commissionPlusTax ? ' + IVA' : ''}` : '—'}</td>
            <td className="px-4 py-3 text-center">{m.payoutDays ? `${m.payoutDays} ${m.payoutDays === 1 ? 'día' : 'días'}` : 'Al instante'}</td>
            <td className="px-4 py-3">{m.kind === 'fiado' ? 'Cuenta del cliente' : accountName(m.accountId)}</td>
            <td className="px-4 py-3">
              <Button size="sm" variant="ghost" onClick={() => setEdit({ ...m })}>
                Editar
              </Button>
            </td>
          </tr>
        ))}
      </Table>
      {edit && (
        <PaymentMethodModal
          method={edit}
          onClose={() => setEdit(null)}
          onSave={async patch => {
            await api.updatePaymentMethod(edit.id, patch, user!.id)
            toast.success('Medio de pago actualizado. La caja ya usa los nuevos valores.')
            setEdit(null)
            refresh()
          }}
        />
      )}
    </Card>
  )
}

function PaymentMethodModal({ method, onClose, onSave }: { method: PaymentMethod; onClose: () => void; onSave: (p: Partial<PaymentMethod>) => Promise<void> }) {
  const [m, setM] = useState(method)
  const [saving, setSaving] = useState(false)
  const pct = (v: string) => Math.min(30, Number(v.replace(',', '.').replace(/[^\d.]/g, '')) || 0)
  return (
    <Modal
      open
      onClose={onClose}
      title={method.name}
      size="sm"
      footer={
        <Button
          icon={<Save className="size-4" />}
          loading={saving}
          onClick={async () => {
            setSaving(true)
            await onSave(m)
            setSaving(false)
          }}
        >
          Guardar
        </Button>
      }
    >
      <div className="space-y-3">
        <Input label="Nombre" value={m.name} onChange={e => setM({ ...m, name: e.target.value })} />
        <Input
          label="Recargo al cliente en lista Distribuidor (%)"
          inputMode="decimal"
          value={m.surchargeWholesalePct || ''}
          onChange={e => setM({ ...m, surchargeWholesalePct: pct(e.target.value) })}
          hint="En Detal nunca se cobra recargo."
        />
        {m.kind === 'entidad' && (
          <>
            <Input label="Comisión que te cobra la entidad (%)" inputMode="decimal" value={m.commissionPct || ''} onChange={e => setM({ ...m, commissionPct: pct(e.target.value) })} />
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" className="size-4 accent-lila-600" checked={m.commissionPlusTax} onChange={e => setM({ ...m, commissionPlusTax: e.target.checked })} />
              La comisión tiene IVA aparte (como Addi)
            </label>
            <Input label="Días que tarda en pagarte" inputMode="numeric" value={m.payoutDays || ''} onChange={e => setM({ ...m, payoutDays: Number(e.target.value.replace(/\D/g, '')) || 0 })} />
          </>
        )}
        {m.kind !== 'fiado' && (
          <Select
            label="¿A qué cuenta entra el dinero?"
            value={m.accountId ?? '__caja'}
            onChange={v => setM({ ...m, accountId: v === '__caja' ? null : v })}
            options={[{ value: '__caja', label: 'Caja de la sede (efectivo)' }, ...staticData.accounts.filter(a => a.type !== 'caja').map(a => ({ value: a.id, label: a.name }))]}
          />
        )}
      </div>
    </Modal>
  )
}

function AccountsTab() {
  const { user } = useCurrentUser()
  const refresh = useRefresh()
  const [name, setName] = useState('')
  const [type, setType] = useState<Account['type']>('banco')
  const [saving, setSaving] = useState(false)
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
      <Card>
        <Table head={['Cuenta', 'Tipo', 'Medios que entran aquí']}>
          {staticData.accounts.map(a => (
            <tr key={a.id}>
              <td className="px-4 py-3 font-bold">{a.name}</td>
              <td className="px-4 py-3">{a.type === 'caja' ? 'Caja (efectivo)' : a.type === 'banco' ? 'Banco' : a.type === 'tarjeta' ? 'Tarjeta de crédito' : 'Billetera'}</td>
              <td className="px-4 py-3 text-sm text-ink-soft">
                {staticData.paymentMethods
                  .filter(m => m.accountId === a.id || (!m.accountId && a.type === 'caja' && m.kind === 'inmediato'))
                  .map(m => m.name)
                  .join(', ') || '—'}
              </td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card className="space-y-3 p-5">
        <div className="font-extrabold">Nueva cuenta</div>
        <Input label="Nombre" placeholder="Ej: Davivienda ahorros" value={name} onChange={e => setName(e.target.value)} />
        <Select
          label="Tipo"
          value={type}
          onChange={setType}
          options={[
            { value: 'banco', label: 'Banco' },
            { value: 'billetera', label: 'Billetera (Nequi, Daviplata)' },
            { value: 'caja', label: 'Caja (efectivo)' },
            { value: 'tarjeta', label: 'Tarjeta de crédito', hint: 'Para pagar proveedores con tarjeta y llevar lo que se le debe' },
          ]}
        />
        <Button
          icon={<Plus className="size-4" />}
          disabled={name.trim().length < 3}
          loading={saving}
          onClick={async () => {
            setSaving(true)
            await api.addAccount(name.trim(), type, user!.id)
            setSaving(false)
            setName('')
            toast.success('Cuenta creada')
            refresh()
          }}
        >
          Crear cuenta
        </Button>
      </Card>
    </div>
  )
}

function UsersTab() {
  const { user } = useCurrentUser()
  const refresh = useRefresh()
  const [editing, setEditing] = useState<User | null>(null)
  const [creating, setCreating] = useState(false)
  return (
    <Card>
      <div className="flex justify-end border-b border-line p-4">
        <Button icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>
          Nuevo usuario
        </Button>
      </div>
      <Table head={['Nombre', 'Rol', 'Sede', 'Descuento sin PIN', 'Estado', '']}>
        {staticData.users.map(u => (
          <tr key={u.id}>
            <td className="px-4 py-3 font-bold">{u.name}</td>
            <td className="px-4 py-3">{u.role === 'owner' ? <Badge tone="lila">Dueña</Badge> : u.role === 'accountant' ? <Badge tone="ok">Contadora</Badge> : <Badge>Vendedora</Badge>}</td>
            <td className="px-4 py-3">{u.branch ? branchName[u.branch] : 'Todas'}</td>
            <td className="px-4 py-3 text-center">{u.role === 'owner' ? 'Sin límite' : u.role === 'accountant' ? 'No vende' : `Hasta ${u.maxDiscountPct}%`}</td>
            <td className="px-4 py-3">{u.active ? <Badge tone="ok">Activo</Badge> : <Badge tone="gray">Bloqueado</Badge>}</td>
            <td className="px-4 py-3 text-right">
              <Button size="sm" variant="ghost" icon={<KeyRound className="size-4" />} onClick={() => setEditing({ ...u })}>
                Editar
              </Button>
            </td>
          </tr>
        ))}
      </Table>
      {(editing || creating) && (
        <UserModal
          initial={editing}
          onClose={() => {
            setEditing(null)
            setCreating(false)
          }}
          onSave={async (patch, pin, password) => {
            try {
              if (editing) await api.updateUser(editing.id, { ...patch, ...(pin ? { pin } : {}), ...(password ? { password } : {}) }, user!.id)
              else
                await api.createUser(
                  {
                    name: patch.name ?? '',
                    role: patch.role ?? 'seller',
                    branch: patch.role === 'seller' ? (patch.branch ?? 'armenia') : null,
                    maxDiscountPct: patch.maxDiscountPct ?? 5,
                    pin,
                    email: patch.email || undefined,
                    password: password || undefined,
                  },
                  user!.id,
                )
              toast.success(editing ? 'Usuario actualizado' : 'Usuario creado')
              setEditing(null)
              setCreating(false)
              refresh()
            } catch (e) {
              toast.error((e as Error).message)
            }
          }}
        />
      )}
    </Card>
  )
}

function UserModal({ initial, onClose, onSave }: { initial: User | null; onClose: () => void; onSave: (p: Partial<User>, pin?: string, password?: string) => Promise<void> }) {
  const [u, setU] = useState<Partial<User>>(initial ?? { name: '', role: 'seller', branch: 'armenia', maxDiscountPct: 5, active: true })
  const [pin, setPin] = useState('')
  const [password, setPassword] = useState('')
  const [saving, setSaving] = useState(false)
  return (
    <Modal
      open
      onClose={onClose}
      title={initial ? `Editar ${initial.name}` : 'Nuevo usuario'}
      size="sm"
      footer={
        <Button
          icon={<Save className="size-4" />}
          loading={saving}
          disabled={
            !u.name ||
            (pin.length > 0 && pin.length < 4) ||
            (!initial && pin.length < 4) ||
            (!!password && password.length < 8) ||
            (!initial && u.role === 'accountant' && (!u.email || password.length < 8))
          }
          onClick={async () => {
            setSaving(true)
            await onSave(u, pin || undefined, password || undefined)
            setSaving(false)
          }}
        >
          Guardar
        </Button>
      }
    >
      <div className="space-y-3">
        <Input label="Nombre" value={u.name ?? ''} onChange={e => setU({ ...u, name: e.target.value })} />
        <Select<Role>
          label="Rol"
          value={u.role ?? 'seller'}
          onChange={role => setU({ ...u, role, branch: role === 'seller' ? (u.branch ?? 'armenia') : null })}
          options={[
            { value: 'seller', label: 'Vendedora', hint: 'Solo su sede; sin costos, compras ni auditoría' },
            { value: 'accountant', label: 'Contadora', hint: 'Contabilidad, compras, proveedores, cuentas y su caja; no vende' },
            { value: 'owner', label: 'Dueña / administradora', hint: 'Todo el negocio' },
          ]}
        />
        {u.role === 'accountant' && (
          <div className="space-y-3 rounded-xl bg-lila-50 p-3">
            <p className="text-xs text-ink-soft">La contadora entra desde su propio computador con su correo y contraseña.</p>
            <Input label="Correo" type="email" value={u.email ?? ''} onChange={e => setU({ ...u, email: e.target.value })} disabled={!!initial} />
            <Input label={initial ? 'Nueva contraseña (vacío = no cambiar)' : 'Contraseña (8 o más caracteres)'} type="password" value={password} onChange={e => setPassword(e.target.value)} />
          </div>
        )}
        {u.role === 'seller' && (
          <>
            <Select<BranchId> label="Sede" value={u.branch ?? 'armenia'} onChange={branch => setU({ ...u, branch })} options={staticData.branches.map(b => ({ value: b.id, label: b.name }))} />
            <Input
              label="Descuento máximo sin PIN (%)"
              inputMode="numeric"
              value={u.maxDiscountPct ?? 0}
              onChange={e => setU({ ...u, maxDiscountPct: Math.min(50, Number(e.target.value.replace(/\D/g, '')) || 0) })}
            />
          </>
        )}
        <Input
          label={initial ? 'Nuevo PIN (déjalo vacío para no cambiarlo)' : 'PIN'}
          type="password"
          inputMode="numeric"
          maxLength={6}
          value={pin}
          onChange={e => setPin(e.target.value.replace(/\D/g, ''))}
        />
        {initial && (
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="size-4 accent-lila-600" checked={u.active ?? true} onChange={e => setU({ ...u, active: e.target.checked })} />
            Puede entrar al sistema (desmárcalo si la persona ya no trabaja aquí)
          </label>
        )}
      </div>
    </Modal>
  )
}

function BranchesTab() {
  const { user } = useCurrentUser()
  const refresh = useRefresh()
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {staticData.branches.map(b => (
        <BranchCard
          key={b.id}
          id={b.id}
          onSave={async patch => {
            await api.updateBranch(b.id, patch, user!.id)
            toast.success(`Sede ${b.name} actualizada`)
            refresh()
          }}
        />
      ))}
    </div>
  )
}

function BranchCard({ id, onSave }: { id: BranchId; onSave: (p: { address: string; phone: string; cashBase: number }) => Promise<void> }) {
  const b = staticData.branches.find(x => x.id === id)!
  const [address, setAddress] = useState(b.address)
  const [phone, setPhone] = useState(b.phone)
  const [cashBase, setCashBase] = useState(b.cashBase)
  const [saving, setSaving] = useState(false)
  return (
    <Card className="space-y-3 p-5">
      <div className="font-extrabold">Sede {b.name}</div>
      <Input label="Dirección" value={address} onChange={e => setAddress(e.target.value)} />
      <Input label="Teléfono / WhatsApp" value={phone} onChange={e => setPhone(e.target.value.replace(/\D/g, ''))} />
      <MoneyInput label="Base de caja al abrir" value={cashBase} onChange={setCashBase} hint={`Hoy: ${money(b.cashBase)}`} />
      <Button
        icon={<Save className="size-4" />}
        loading={saving}
        onClick={async () => {
          setSaving(true)
          await onSave({ address, phone, cashBase })
          setSaving(false)
        }}
      >
        Guardar
      </Button>
    </Card>
  )
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx('relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition cursor-pointer', checked ? 'bg-lila-600' : 'bg-line')}
      >
        <span className={cx('absolute top-0.5 size-5 rounded-full bg-white shadow transition', checked ? 'left-5.5' : 'left-0.5')} />
      </button>
      <span>
        <span className="block text-sm font-bold">{label}</span>
        <span className="block text-xs text-ink-soft">{hint}</span>
      </span>
    </label>
  )
}

function InvoicingTab() {
  const { user } = useCurrentUser()
  const refresh = useRefresh()
  const inv = staticData.invoicing
  const set = async (patch: Partial<typeof inv>) => {
    await api.updateInvoicing(patch, user!.id)
    toast.success('Configuración de facturación guardada')
    refresh()
  }
  const [editing, setEditing] = useState(false)
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {editing && <InvoicingModal onClose={() => setEditing(false)} onSave={async patch => (await set(patch), setEditing(false))} />}
      <Card className="space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-extrabold">Conexión con la DIAN</div>
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
            Editar datos
          </Button>
          {inv.environment === 'habilitacion' ? <Badge tone="warn">Ambiente de pruebas (habilitación)</Badge> : <Badge tone="ok">Producción</Badge>}
        </div>
        <dl className="grid grid-cols-[minmax(0,180px)_1fr] gap-x-3 gap-y-2 text-sm">
          <dt className="text-ink-soft">Empresa</dt>
          <dd className="font-semibold">{inv.companyName ? `${inv.companyName} · NIT ${inv.nit}` : 'Sin configurar'}</dd>
          <dt className="text-ink-soft">Proveedor tecnológico</dt>
          <dd className="font-semibold">{inv.provider}</dd>
          <dt className="text-ink-soft">Resolución de numeración</dt>
          <dd className="font-semibold">{inv.resolution}</dd>
          <dt className="text-ink-soft">Rango autorizado</dt>
          <dd className="font-semibold tabular">
            {inv.rangeFrom.toLocaleString('es-CO')} a {inv.rangeTo.toLocaleString('es-CO')}
          </dd>
          <dt className="text-ink-soft">Vigente hasta</dt>
          <dd className="font-semibold">{inv.validUntil ? dateOnly(inv.validUntil) : '—'}</dd>
          <dt className="text-ink-soft">Prefijo tiquete POS</dt>
          <dd className="font-semibold">{inv.posPrefix}</dd>
          <dt className="text-ink-soft">Prefijo factura</dt>
          <dd className="font-semibold">{inv.fePrefix}</dd>
        </dl>
        <p className="text-xs text-ink-soft">Cuánto va usado de cada rango se ve al traer los rangos de Factus (al lado).</p>
      </Card>
      <FactusCard onSave={set} />
      <Card className="space-y-3 p-5 lg:col-span-2">
        <div className="font-extrabold">Documentos que se pueden emitir en la caja</div>
        <div className="grid gap-3 md:grid-cols-3">
          <Toggle checked label="Factura electrónica" hint="Siempre activa. Con datos del cliente o a consumidor final." onChange={() => toast('La factura electrónica siempre está disponible')} />
          <Toggle
            checked={inv.posEnabled}
            label="Tiquete POS electrónico"
            hint="Documento equivalente para consumidor final. Actívalo si la contadora lo indica."
            onChange={v => set({ posEnabled: v })}
          />
          <Toggle
            checked={inv.internalEnabled}
            label="Ventas sin documento electrónico"
            hint="Solo si la contadora lo decide por escrito. Estas ventas igual cuentan en la caja, el inventario, la contabilidad y el reporte de IVA."
            onChange={v => set({ internalEnabled: v })}
          />
        </div>
      </Card>
      <Card className="space-y-2 p-5 text-sm">
        <div className="font-extrabold">Cómo queda conectado (sistema real)</div>
        <ol className="list-decimal space-y-1.5 pl-5 text-ink-soft">
          <li>La contadora asocia el proveedor tecnológico como software de facturación en el portal de la DIAN.</li>
          <li>Se hace el set de pruebas en habilitación (aquí se ve en amarillo).</li>
          <li>La contadora asigna la resolución de numeración al proveedor.</li>
          <li>Se pasa a producción: cada venta sale con CUFE y QR válidos.</li>
        </ol>
        <p className="rounded-xl bg-lila-50 p-3 text-xs">
          La conexión usa la API del proveedor: el sistema le envía la venta y el proveedor firma, valida con la DIAN y devuelve el documento. La resolución sigue siendo de Lila Store.
        </p>
      </Card>
    </div>
  )
}

/** A numbering range as Factus sends it (several fields can come empty, e.g. in the sandbox). */
type FactusRange = {
  id: number
  document: string | { name?: string } | null
  prefix: string | null
  from: number | string | null
  to: number | string | null
  current: number | string | null
  resolution_number: string | null
  end_date: string | null
}

const rangeNumber = (v: number | string | null | undefined) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? '—' : Number(v).toLocaleString('es-CO'))
const rangeDocument = (d: FactusRange['document']) => (typeof d === 'string' ? d : (d?.name ?? 'Documento'))

/**
 * Factus: which environment the system talks to and which numbering ranges it uses.
 * The ranges come from Factus once the accountant associates the DIAN resolution with it.
 */
function FactusCard({ onSave }: { onSave: (patch: Partial<typeof staticData.invoicing>) => Promise<void> }) {
  const inv = staticData.invoicing
  const status = useQuery({ queryKey: ['factus', 'status'], queryFn: () => api.factusStatus() })
  const [ranges, setRanges] = useState<FactusRange[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [billRange, setBillRange] = useState<string | null>(inv.factusRangeId ? String(inv.factusRangeId) : null)
  const [noteRange, setNoteRange] = useState<string | null>(inv.factusCreditNoteRangeId ? String(inv.factusCreditNoteRangeId) : null)
  const st = status.data
  const load = async () => {
    setLoading(true)
    try {
      setRanges((await api.factusRanges()) as FactusRange[])
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }
  const option = (r: FactusRange) => ({
    value: String(r.id),
    label: `${r.prefix || '(sin prefijo)'} · ${rangeDocument(r.document)}`,
    hint: `${rangeNumber(r.from)} a ${rangeNumber(r.to)} · va en ${rangeNumber(r.current)}${r.resolution_number ? ` · Res. ${r.resolution_number}` : ''}${r.end_date ? ` · vence ${dateOnly(r.end_date)}` : ''}`,
  })
  return (
    <Card className="space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-extrabold">Factus (proveedor tecnológico)</div>
        {status.isLoading ? (
          <Badge>Revisando…</Badge>
        ) : st?.mode !== 'live' ? (
          <Badge tone="warn">Simulado: no se envía a la DIAN</Badge>
        ) : !st.configured ? (
          <Badge tone="bad">Faltan las credenciales</Badge>
        ) : st.environment === 'pruebas' ? (
          <Badge tone="warn">Conectado al sandbox (pruebas)</Badge>
        ) : (
          <Badge tone="ok">Conectado en producción</Badge>
        )}
      </div>
      <p className="text-sm text-ink-soft">
        Cada venta se envía a Factus, que la firma con el certificado de Lila, la valida con la DIAN y devuelve el número oficial, el CUFE y el QR que salen en la tirilla.
      </p>
      {st?.mode === 'live' && st.configured && (
        <>
          <Button size="sm" variant="secondary" loading={loading} onClick={load}>
            Traer rangos de numeración de Factus
          </Button>
          {ranges && (
            <div className="space-y-2">
              {!ranges.length && <p className="text-sm text-warn">Factus no tiene rangos activos. La contadora debe asociar la resolución de la DIAN a Factus.</p>}
              {!!ranges.length && (
                <>
                  <Select label="Rango para facturas" value={billRange} onChange={setBillRange} options={ranges.map(option)} placeholder="El único activo" />
                  <Select label="Rango para notas crédito" value={noteRange} onChange={setNoteRange} options={ranges.map(option)} placeholder="El único activo" />
                  <Button
                    size="sm"
                    loading={saving}
                    onClick={async () => {
                      setSaving(true)
                      try {
                        await onSave({ factusRangeId: billRange ? Number(billRange) : undefined, factusCreditNoteRangeId: noteRange ? Number(noteRange) : undefined })
                      } finally {
                        setSaving(false)
                      }
                    }}
                  >
                    Guardar rangos
                  </Button>
                </>
              )}
            </div>
          )}
          <PayrollRangePicker onSave={onSave} />
        </>
      )}
    </Card>
  )
}

type PayrollRange = { id: number | string; prefix: string; current?: number; document?: string }

/** Range for the electronic payroll: Lila chooses the prefix, no DIAN resolution is needed. */
function PayrollRangePicker({ onSave }: { onSave: (patch: Partial<typeof staticData.invoicing>) => Promise<void> }) {
  const inv = staticData.invoicing
  const [ranges, setRanges] = useState<PayrollRange[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [creating, setCreating] = useState(false)
  const [saving, setSaving] = useState(false)
  const [picked, setPicked] = useState<string | null>(inv.factusPayrollRangeId ? String(inv.factusPayrollRangeId) : null)
  const [prefix, setPrefix] = useState('NE')
  const load = async () => {
    setLoading(true)
    try {
      setRanges((await api.factusPayrollRanges()) as PayrollRange[])
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <div className="font-bold">Nómina electrónica</div>
      <Button size="sm" variant="secondary" loading={loading} onClick={load}>
        Traer rangos de nómina de Factus
      </Button>
      {ranges && !ranges.length && (
        <div className="flex flex-wrap items-end gap-2">
          <p className="w-full text-sm text-warn">No hay rango de nómina. Créalo con un prefijo (no necesita resolución de la DIAN).</p>
          <Input label="Prefijo" value={prefix} onChange={e => setPrefix(e.target.value.toUpperCase().slice(0, 4))} className="w-28" />
          <Button
            size="sm"
            loading={creating}
            onClick={async () => {
              setCreating(true)
              try {
                await api.createFactusPayrollRange(prefix)
                toast.success('Rango de nómina creado')
                await load()
              } catch (e) {
                toast.error((e as Error).message)
              } finally {
                setCreating(false)
              }
            }}
          >
            Crear rango de nómina
          </Button>
        </div>
      )}
      {!!ranges?.length && (
        <div className="flex flex-wrap items-end gap-2">
          <Select
            label="Rango para la nómina"
            className="min-w-56"
            value={picked}
            onChange={setPicked}
            options={ranges.map(r => ({ value: String(r.id), label: r.prefix || '(sin prefijo)', hint: r.current ? `va en ${r.current}` : undefined }))}
            placeholder="El único activo"
          />
          <Button
            size="sm"
            loading={saving}
            onClick={async () => {
              setSaving(true)
              try {
                await onSave({ factusPayrollRangeId: picked ?? undefined })
              } finally {
                setSaving(false)
              }
            }}
          >
            Guardar rango de nómina
          </Button>
        </div>
      )}
    </div>
  )
}

/** Legal data and the numbering range the accountant gets from the DIAN (MUISCA, formato 1876). */
function InvoicingModal({ onClose, onSave }: { onClose: () => void; onSave: (p: Partial<typeof staticData.invoicing>) => Promise<void> }) {
  const inv = staticData.invoicing
  const [f, setF] = useState({
    companyName: inv.companyName ?? '',
    nit: inv.nit ?? '',
    taxRegime: inv.taxRegime ?? 'Responsable de IVA',
    provider: inv.provider,
    resolution: inv.resolution,
    fePrefix: inv.fePrefix,
    posPrefix: inv.posPrefix,
    contingencyPrefix: inv.contingencyPrefix ?? '',
    rangeFrom: String(inv.rangeFrom),
    rangeTo: String(inv.rangeTo),
    validUntil: inv.validUntil ? inv.validUntil.slice(0, 10) : '',
    technicalKey: inv.technicalKey ?? '',
  })
  const [busy, setBusy] = useState(false)
  const field = (key: keyof typeof f, label: string, extra: Record<string, unknown> = {}) => <Input label={label} value={f[key]} onChange={e => setF({ ...f, [key]: e.target.value })} {...extra} />
  return (
    <Modal
      open
      onClose={onClose}
      title="Datos de facturación"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await onSave({ ...f, rangeFrom: Number(f.rangeFrom) || 1, rangeTo: Number(f.rangeTo) || 1, validUntil: f.validUntil ? new Date(f.validUntil + 'T23:59:59-05:00').toISOString() : '' })
              } catch (err) {
                toast.error((err as Error).message)
              } finally {
                setBusy(false)
              }
            }}
          >
            Guardar
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {field('companyName', 'Razón social')}
        {field('nit', 'NIT con dígito de verificación')}
        {field('taxRegime', 'Régimen')}
        {field('provider', 'Proveedor tecnológico')}
        {field('resolution', 'Número de resolución (formato 1876)')}
        {field('validUntil', 'Vigente hasta', { type: 'date' })}
        {field('fePrefix', 'Prefijo factura')}
        {field('posPrefix', 'Prefijo POS electrónico')}
        {field('rangeFrom', 'Rango desde', { inputMode: 'numeric' })}
        {field('rangeTo', 'Rango hasta', { inputMode: 'numeric' })}
        {field('contingencyPrefix', 'Prefijo de contingencia')}
        {field('technicalKey', 'Clave técnica')}
      </div>
      <p className="mt-3 text-xs text-ink-soft">Estos datos los entrega la contadora cuando la DIAN autoriza la numeración. Salen impresos en cada factura.</p>
    </Modal>
  )
}

/** The WhatsApp message that goes with every quote. Diana writes it in her own words. */
function QuoteMessageTab() {
  const { user } = useCurrentUser()
  const refresh = useRefresh()
  const [text, setText] = useState(staticData.invoicing.quoteMessage?.trim() ? staticData.invoicing.quoteMessage : DEFAULT_QUOTE_MESSAGE)
  const [saving, setSaving] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const insert = (key: string) => {
    const el = ref.current
    const token = `{${key}}`
    if (!el) return setText(t => t + token)
    const start = el.selectionStart
    setText(t => t.slice(0, start) + token + t.slice(el.selectionEnd))
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(start + token.length, start + token.length)
    })
  }
  const preview = fillQuoteMessage(text, {
    cliente: 'Laura',
    numero: 'COT-0042',
    productos: '• 2 × Base líquida Mate · Tono 120 — $96.000\n• 1 × Labial hidratante · Rosa — $32.000',
    total: '$128.000',
    vigencia: '20 de diciembre',
    tienda: staticData.invoicing.companyName || 'Lila Store',
  })
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="space-y-3 p-5">
        <div className="font-extrabold">Mensaje que se envía con la cotización</div>
        <p className="text-sm text-ink-soft">Escríbelo como le hablas a tus clientes. Toca un dato para ponerlo donde está el cursor: el sistema lo llena solo en cada cotización.</p>
        <div className="flex flex-wrap gap-1.5">
          {quoteMessageFields.map(f => (
            <button key={f.key} type="button" onClick={() => insert(f.key)} className="rounded-lg bg-lila-50 px-2.5 py-1 text-xs font-bold text-lila-700 hover:bg-lila-100 cursor-pointer">
              {f.label}
            </button>
          ))}
        </div>
        <textarea ref={ref} value={text} onChange={e => setText(e.target.value)} rows={14} className="w-full rounded-xl border border-line p-3 text-sm outline-none focus:border-lila-400" />
        <div className="flex flex-wrap gap-2">
          <Button
            icon={<Save className="size-4" />}
            loading={saving}
            onClick={async () => {
              setSaving(true)
              try {
                await api.updateInvoicing({ quoteMessage: text }, user!.id)
                toast.success('Mensaje guardado')
                refresh()
              } catch (e) {
                toast.error((e as Error).message)
              } finally {
                setSaving(false)
              }
            }}
          >
            Guardar mensaje
          </Button>
          <Button variant="ghost" onClick={() => setText(DEFAULT_QUOTE_MESSAGE)}>
            Volver al mensaje sugerido
          </Button>
        </div>
      </Card>
      <Card className="p-5">
        <div className="mb-3 font-extrabold">Así lo ve el cliente en WhatsApp</div>
        <div className="rounded-2xl bg-[#e7f7e3] p-4">
          <div className="ml-auto max-w-md whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-white p-3 text-sm shadow-sm">{preview}</div>
        </div>
      </Card>
    </div>
  )
}
