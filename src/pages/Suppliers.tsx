import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { Banknote, Building2, Pencil, Plus, Search } from 'lucide-react'
import { api, staticData } from '@/lib/backend'
import { qk, moneyKeys, useAction, useCustomers, usePurchases, useSupplierPayments, useSuppliers } from '@/lib/queries'
import { dateOnly, daysFromNow, money } from '@/lib/format'
import type { Purchase, Supplier, SupplierPayment } from '@/lib/types'
import { Badge, Button, Card, Empty, Input, Modal, MoneyInput, PageHeader, Segmented, Select, Sheet, SkeletonRows, Stat, Table } from '@/components/ui'
import { PurchaseDetail } from '@/features/purchases/PurchaseDetail'

export const accountName = (id: string | null | undefined) => staticData.accounts.find(a => a.id === id)?.name ?? '—'
export const accountOptions = (filter?: (a: (typeof staticData.accounts)[number]) => boolean) =>
  staticData.accounts.filter(a => !filter || filter(a)).map(a => ({ value: a.id, label: a.type === 'tarjeta' ? `${a.name} (tarjeta de crédito)` : a.name }))

/**
 * How the freight of a purchase was settled: paid at once to the carrier (never part of the supplier debt)
 * or charged inside the supplier invoice (paid together with the goods).
 */
export function FreightStatus({ p }: { p: Purchase }) {
  if (!p.freight) return null
  const toCarrier = p.freight.paidTo === 'transportadora'
  return (
    <div className="text-xs">
      <span className="text-ink-soft">Flete {money(p.freight.amount)}: </span>
      {toCarrier ? (
        <span className="font-bold text-ok">pagado{p.freight.accountId ? ` desde ${accountName(p.freight.accountId)}` : ''}</span>
      ) : (
        <span className="font-bold text-ink-soft">incluido en la factura</span>
      )}
    </div>
  )
}

export const owedOf = (p: Purchase) => Math.max(0, p.total - (p.paid ?? (p.status === 'pagada' || !p.status ? p.total : 0)))

/** What is owed to each supplier, built from the purchases. */
export function useSupplierBalances() {
  const purchases = usePurchases()
  return useMemo(() => {
    const map = new Map<string, { owed: number; overdue: number; pending: Purchase[] }>()
    for (const p of purchases.data ?? []) {
      if (!p.supplierId) continue
      const cur = map.get(p.supplierId) ?? { owed: 0, overdue: 0, pending: [] }
      const owed = owedOf(p)
      if (owed > 0) {
        cur.owed += owed
        cur.pending.push(p)
        if (p.dueDate && daysFromNow(p.dueDate) < 0) cur.overdue += owed
      }
      map.set(p.supplierId, cur)
    }
    map.forEach(v => v.pending.sort((a, b) => a.createdAt.localeCompare(b.createdAt)))
    return { loading: purchases.isLoading, map }
  }, [purchases.data, purchases.isLoading])
}

export function SuppliersPage() {
  const suppliers = useSuppliers()
  const { map, loading } = useSupplierBalances()
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<Supplier | 'new' | null>(null)
  const [open, setOpen] = useState<Supplier | null>(null)
  const list = (suppliers.data ?? []).filter(s => `${s.name} ${s.nit} ${s.city}`.toLowerCase().includes(q.trim().toLowerCase()))
  const totalOwed = [...map.values()].reduce((a, v) => a + v.owed, 0)
  const overdue = [...map.values()].reduce((a, v) => a + v.overdue, 0)

  return (
    <>
      <PageHeader
        title="Proveedores"
        subtitle="Cuánto se le debe a cada proveedor, qué facturas están pendientes y cada pago con el comprobante de egreso y la cuenta de donde salió el dinero."
        actions={
          <Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
            Nuevo proveedor
          </Button>
        }
      />
      <div className="mb-4 stat-grid grid grid-cols-2 gap-2 sm:gap-3 sm:grid-cols-3">
        <Stat label="Proveedores" value={suppliers.data?.length ?? '—'} />
        <Stat label="Por pagar" value={loading ? '—' : money(totalOwed)} hint="Facturas a crédito sin pagar" tone={totalOwed ? 'warn' : 'ok'} />
        <Stat label="Vencido" value={loading ? '—' : money(overdue)} hint="Facturas con la fecha de pago pasada" tone={overdue ? 'bad' : 'ok'} />
      </div>
      <Card>
        <div className="border-b border-line p-3">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-soft" />
            <input
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder="Buscar proveedor o NIT…"
              className="h-10 w-full rounded-xl border border-line pr-3 pl-9 text-sm outline-none focus:border-lila-400"
            />
          </div>
        </div>
        {suppliers.isLoading ? (
          <SkeletonRows rows={4} />
        ) : !list.length ? (
          <Empty icon={<Building2 className="size-6" />} title="Sin proveedores" text="Crea los proveedores para ingresar sus facturas y llevar lo que se les debe." />
        ) : (
          <Table head={['Proveedor', 'Contacto', 'Crédito', 'Facturas pendientes', 'Por pagar', '']}>
            {list.map(s => {
              const b = map.get(s.id)
              return (
                <tr key={s.id} className="cursor-pointer hover:bg-lila-50/40" onClick={() => setOpen(s)}>
                  <td className="px-4 py-3">
                    <div className="font-bold">{s.name}</div>
                    <div className="text-xs text-ink-soft">{s.nit ? `NIT ${s.nit}` : 'Sin NIT'}</div>
                  </td>
                  <td className="px-4 py-3 text-ink-soft">
                    {s.phone || '—'}
                    {s.city && <div className="text-xs">{s.city}</div>}
                  </td>
                  <td className="px-4 py-3">{s.creditDays ? `${s.creditDays} días` : 'De contado'}</td>
                  <td className="px-4 py-3 text-center">{b?.pending.length ?? 0}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="font-extrabold tabular">{money(b?.owed ?? 0)}</div>
                    {!!b?.overdue && <Badge tone="bad">Vencido {money(b.overdue)}</Badge>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<Pencil className="size-4" />}
                      onClick={e => {
                        e.stopPropagation()
                        setEditing(s)
                      }}
                    >
                      Editar
                    </Button>
                  </td>
                </tr>
              )
            })}
          </Table>
        )}
      </Card>
      {editing && <SupplierModal supplier={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {open && <SupplierSheet supplier={open} onClose={() => setOpen(null)} />}
    </>
  )
}

export function SupplierModal({ supplier, initial, onClose, onSaved }: { supplier: Supplier | null; initial?: Partial<Supplier>; onClose: () => void; onSaved?: (s: Supplier) => void }) {
  const [f, setF] = useState<Omit<Supplier, 'id'>>({
    name: supplier?.name ?? initial?.name ?? '',
    nit: supplier?.nit ?? initial?.nit ?? '',
    phone: supplier?.phone ?? '',
    email: supplier?.email ?? '',
    city: supplier?.city ?? '',
    bankInfo: supplier?.bankInfo ?? '',
    creditDays: supplier?.creditDays ?? 30,
    notes: supplier?.notes ?? '',
    active: supplier?.active ?? true,
  })
  const save = useAction((v: Omit<Supplier, 'id'> & { id?: string }) => api.saveSupplier(v), [qk.suppliers, qk.audit])
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF(x => ({ ...x, [k]: v }))
  return (
    <Modal
      open
      onClose={onClose}
      title={supplier ? 'Editar proveedor' : 'Nuevo proveedor'}
      footer={
        <Button
          loading={save.isPending}
          disabled={!f.name.trim()}
          onClick={async () => {
            try {
              const s = await save.mutateAsync({ ...f, id: supplier?.id })
              toast.success(supplier ? 'Proveedor actualizado' : 'Proveedor creado')
              onSaved?.(s)
              onClose()
            } catch (e) {
              toast.error((e as Error).message)
            }
          }}
        >
          Guardar
        </Button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Nombre o razón social" value={f.name} onChange={e => set('name', e.target.value)} autoFocus className="sm:col-span-2" />
        <Input label="NIT (sin dígito de verificación)" value={f.nit} onChange={e => set('nit', e.target.value)} inputMode="numeric" />
        <Input label="Días de crédito" type="number" min={0} value={f.creditDays} onChange={e => set('creditDays', Number(e.target.value))} hint="0 = se paga de contado" />
        <Input label="Teléfono / WhatsApp" value={f.phone} onChange={e => set('phone', e.target.value)} />
        <Input label="Correo" type="email" value={f.email} onChange={e => set('email', e.target.value)} />
        <Input label="Ciudad" value={f.city} onChange={e => set('city', e.target.value)} />
        <Input label="Cuenta para pagarle" value={f.bankInfo} onChange={e => set('bankInfo', e.target.value)} placeholder="Banco, tipo y número" />
        <Input label="Notas" value={f.notes} onChange={e => set('notes', e.target.value)} className="sm:col-span-2" />
      </div>
    </Modal>
  )
}

function SupplierSheet({ supplier, onClose }: { supplier: Supplier; onClose: () => void }) {
  const { map } = useSupplierBalances()
  const payments = useSupplierPayments()
  const purchases = usePurchases()
  const [paying, setPaying] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const b = map.get(supplier.id)
  const mine = (payments.data ?? []).filter(p => p.supplierId === supplier.id)
  const invoices = (purchases.data ?? []).filter(p => p.supplierId === supplier.id)
  return (
    <Sheet
      open
      onClose={onClose}
      title={supplier.name}
      description={`${supplier.nit ? `NIT ${supplier.nit} · ` : ''}${supplier.creditDays ? `${supplier.creditDays} días de crédito` : 'De contado'}${supplier.bankInfo ? ` · ${supplier.bankInfo}` : ''}`}
      footer={
        <Button icon={<Banknote className="size-4" />} disabled={!b?.owed} onClick={() => setPaying(true)}>
          Registrar pago
        </Button>
      }
    >
      <div className="mb-4 grid grid-cols-2 gap-2">
        <Stat label="Se le debe" value={money(b?.owed ?? 0)} tone={b?.owed ? 'warn' : 'ok'} />
        <Stat label="Vencido" value={money(b?.overdue ?? 0)} tone={b?.overdue ? 'bad' : 'ok'} />
      </div>
      <h3 className="mb-2 font-extrabold">Facturas</h3>
      <div className="mb-5 space-y-2">
        {!invoices.length && <p className="text-sm text-ink-soft">Sin compras registradas.</p>}
        {invoices.map(p => {
          const owed = owedOf(p)
          const days = p.dueDate ? daysFromNow(p.dueDate) : 0
          return (
            <button
              type="button"
              key={p.id}
              onClick={() => setOpenId(p.id)}
              className="flex w-full items-center justify-between rounded-xl border border-line p-3 text-left text-sm hover:border-lila-300 hover:bg-lila-50/40 cursor-pointer"
            >
              <div>
                <div className="font-bold">{p.invoiceNumber}</div>
                <div className="text-xs text-ink-soft">
                  {dateOnly(p.createdAt)} · mercancía {money(p.total)}
                  {owed > 0 && p.dueDate && ` · vence ${dateOnly(p.dueDate)}`}
                </div>
                <FreightStatus p={p} />
              </div>
              <div className="text-right">
                {owed > 0 ? <div className="font-extrabold tabular">{money(owed)}</div> : <Badge tone="ok">Pagada</Badge>}
                {owed > 0 && days < 0 && <Badge tone="bad">Vencida hace {-days} días</Badge>}
                {owed > 0 && days >= 0 && p.paid ? <Badge tone="warn">Abonada</Badge> : null}
                <div className="mt-0.5 text-xs font-bold text-lila-600">Ver factura</div>
              </div>
            </button>
          )
        })}
      </div>
      <h3 className="mb-2 font-extrabold">Pagos (comprobantes de egreso)</h3>
      <div className="space-y-2">
        {!mine.length && <p className="text-sm text-ink-soft">Sin pagos.</p>}
        {mine.map(p => (
          <PaymentRow key={p.id} p={p} />
        ))}
      </div>
      {paying && <PaySupplierModal supplier={supplier} pending={b?.pending ?? []} onClose={() => setPaying(false)} />}
      {invoices.find(p => p.id === openId) && <PurchaseDetail purchase={invoices.find(p => p.id === openId)!} onClose={() => setOpenId(null)} />}
    </Sheet>
  )
}

function PaymentRow({ p }: { p: SupplierPayment }) {
  const card = staticData.accounts.find(a => a.id === p.accountId)?.type === 'tarjeta'
  return (
    <div className="rounded-xl border border-line p-3 text-sm">
      <div className="flex items-center justify-between">
        <span className="font-bold">{p.number}</span>
        <span className="font-extrabold tabular">{money(p.amount)}</span>
      </div>
      <div className="text-xs text-ink-soft">
        {dateOnly(p.at)} · {p.fromCustomer ? `Consignó el cliente ${p.fromCustomer.name} (${p.fromCustomer.ref})` : `Salió de ${accountName(p.accountId)}`}
        {card && ' · ahora se le debe a la tarjeta'}
      </div>
      {!!p.allocations.length && <div className="mt-1 text-xs text-ink-soft">Pagó: {p.allocations.map(a => `${a.invoiceNumber} ${money(a.amount)}`).join(', ')}</div>}
      {p.note && <div className="mt-1 text-xs italic text-ink-soft">{p.note}</div>}
    </div>
  )
}

export function PaySupplierModal({ supplier, pending, onClose }: { supplier: Supplier; pending: Purchase[]; onClose: () => void }) {
  const owed = pending.reduce((a, p) => a + owedOf(p), 0)
  const customers = useCustomers()
  const [amount, setAmount] = useState(owed)
  const [source, setSource] = useState<'cuenta' | 'cliente'>('cuenta')
  const [accountId, setAccountId] = useState<string | null>(null)
  const [customerId, setCustomerId] = useState<string | null>(null)
  const [ref, setRef] = useState('')
  const [note, setNote] = useState('')
  const [chosen, setChosen] = useState<string[]>([])
  const pay = useAction(api.paySupplier, [...moneyKeys, qk.suppliers])
  const card = staticData.accounts.find(a => a.id === accountId)?.type === 'tarjeta'

  // Preview: chosen invoices first, then the oldest.
  const preview = useMemo(() => {
    const order = [...pending].sort((a, b) => Number(chosen.includes(b.id)) - Number(chosen.includes(a.id)))
    let left = amount
    return order.map(p => {
      const take = Math.max(0, Math.min(left, owedOf(p)))
      left -= take
      return { p, take }
    })
  }, [pending, chosen, amount])

  return (
    <Modal
      open
      onClose={onClose}
      title={`Pago a ${supplier.name}`}
      size="lg"
      footer={
        <Button
          loading={pay.isPending}
          disabled={!(amount > 0) || (source === 'cuenta' ? !accountId : !ref.trim())}
          onClick={async () => {
            try {
              const c = customers.data?.find(x => x.id === customerId)
              const p = await pay.mutateAsync({
                supplierId: supplier.id,
                amount,
                accountId: source === 'cuenta' ? accountId : null,
                purchaseIds: chosen,
                note,
                fromCustomer: source === 'cliente' ? { customerId, name: c?.name ?? 'Cliente', ref: ref.trim() } : undefined,
              })
              toast.success(`${p.number} registrado`)
              onClose()
            } catch (e) {
              toast.error((e as Error).message)
            }
          }}
        >
          Registrar pago de {money(amount)}
        </Button>
      }
    >
      <div className="grid gap-4">
        <MoneyInput label="Valor del pago" value={amount} onChange={setAmount} hint={`Se le debe ${money(owed)}. Si pagas más, queda como anticipo.`} />
        <div>
          <span className="mb-1 block text-xs font-bold text-ink-soft">¿De dónde salió el dinero?</span>
          <Segmented
            value={source}
            onChange={setSource}
            options={[
              { value: 'cuenta', label: 'De una cuenta, caja o tarjeta' },
              { value: 'cliente', label: 'Un cliente le consignó directo' },
            ]}
          />
        </div>
        {source === 'cuenta' ? (
          <>
            <Select label="Cuenta" value={accountId} onChange={setAccountId} options={accountOptions()} placeholder="Elige la cuenta" />
            {card && (
              <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn">
                Pagado con tarjeta de crédito: el proveedor queda a paz y salvo y la deuda pasa a la tarjeta. Cuando pagues la tarjeta, regístralo en Cuentas → Pagar tarjeta.
              </p>
            )}
          </>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label="Cliente (opcional)" value={customerId} onChange={setCustomerId} options={(customers.data ?? []).map(c => ({ value: c.id, label: c.name }))} placeholder="Elige el cliente" />
            <Input label="Referencia" value={ref} onChange={e => setRef(e.target.value)} placeholder="Factura de venta o número de consignación" />
            <p className="text-sm text-ink-soft sm:col-span-2">
              Úsalo cuando el cliente le paga directo al proveedor: el dinero nunca entra a las cuentas de Lila, pero baja lo que se le debe al proveedor. Si el cliente pagó así una venta del POS,
              elige el medio de pago “Consignación directa a proveedor” al cobrar.
            </p>
          </div>
        )}
        <Input label="Nota (opcional)" value={note} onChange={e => setNote(e.target.value)} />
        <div>
          <div className="mb-1 text-xs font-bold text-ink-soft">Facturas que paga (toca para pagar primero una en especial)</div>
          <div className="space-y-1.5">
            {preview.map(({ p, take }) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setChosen(c => (c.includes(p.id) ? c.filter(x => x !== p.id) : [...c, p.id]))}
                className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-sm cursor-pointer ${chosen.includes(p.id) ? 'border-lila-400 bg-lila-50' : 'border-line'}`}
              >
                <span>
                  <b>{p.invoiceNumber}</b> · debe {money(owedOf(p))}
                </span>
                <span className={take ? 'font-bold text-ok' : 'text-ink-soft'}>{take ? `paga ${money(take)}` : 'no alcanza'}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  )
}
