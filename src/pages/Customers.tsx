import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { BellRing, BookUser, HandCoins, MessageCircle, ScrollText, UserPlus } from 'lucide-react'
import { api, staticData } from '@/lib/backend'
import { qk, moneyKeys, useAction, useCreditMovements, useCustomerCredit, useCustomers, useSuppliers } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { dateOnly, dateTime, money } from '@/lib/format'
import type { CreditMovement, Customer } from '@/lib/types'
import { Badge, Button, Card, Empty, Input, Modal, MoneyInput, PageHeader, Select, SkeletonRows, Stat, Table } from '@/components/ui'
import { CustomerForm } from '@/components/CustomerForm'
import { openExternal } from '@/lib/external'

export function CustomersPage() {
  const customers = useCustomers()
  const movements = useCreditMovements()
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(false)
  const [paying, setPaying] = useState<Customer | null>(null)
  const [statement, setStatement] = useState<Customer | null>(null)

  const balances = useMemo(() => {
    const map = new Map<string, { balance: number; last: CreditMovement | null }>()
    for (const m of (movements.data ?? []).slice().reverse()) {
      const cur = map.get(m.customerId) ?? { balance: 0, last: null }
      cur.balance += m.type === 'cargo' ? m.amount : -m.amount
      cur.last = m
      map.set(m.customerId, cur)
    }
    return map
  }, [movements.data])

  const rows = (customers.data ?? [])
    .filter(c => `${c.name} ${c.docNumber}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (balances.get(b.id)?.balance ?? 0) - (balances.get(a.id)?.balance ?? 0))
  const totalDebt = [...balances.values()].reduce((a, b) => a + Math.max(0, b.balance), 0)
  const debtors = [...balances.values()].filter(b => b.balance > 0).length

  const remind = (c: Customer, balance: number) => {
    const text = `Hola ${c.name.split(' ')[0]} 💜, te saludamos de Lila Store. Te recordamos que tienes un saldo pendiente de ${money(balance)}. Puedes abonar por Nequi, Daviplata, llave o en cualquiera de nuestras sedes. ¡Gracias!`
    openExternal(`https://wa.me/57${c.phone}?text=${encodeURIComponent(text)}`)
  }

  return (
    <>
      <PageHeader
        title="Clientes y fiados"
        subtitle="Cada cliente con su cuenta: lo que se le fió, lo que ha abonado y quién lo recibió. Recordatorios por WhatsApp con un clic."
        actions={
          <Button icon={<UserPlus className="size-4" />} onClick={() => setCreating(true)}>
            Nuevo cliente
          </Button>
        }
      />
      <div className="mb-4 stat-grid grid grid-cols-2 gap-2 sm:gap-3 sm:grid-cols-3">
        <Stat label="Total fiado por cobrar" value={money(totalDebt)} tone={totalDebt ? 'warn' : undefined} />
        <Stat label="Clientes con saldo" value={debtors} />
        <Stat label="Recordatorios automáticos" value={(customers.data ?? []).filter(c => c.reminderEveryDays > 0).length} hint="Se envían por WhatsApp según la frecuencia de cada cliente" />
      </div>
      <Card>
        <div className="border-b border-line p-4">
          <Input placeholder="Buscar cliente o documento…" value={q} onChange={e => setQ(e.target.value)} className="max-w-sm" />
        </div>
        {customers.isLoading || movements.isLoading ? (
          <SkeletonRows rows={6} />
        ) : !rows.length ? (
          <Empty icon={<BookUser className="size-6" />} title="Sin clientes" />
        ) : (
          <Table head={['Cliente', 'Documento', 'Tipo', 'Saldo fiado', 'Último movimiento', 'Recordatorio', '']}>
            {rows.map(c => {
              const b = balances.get(c.id)
              const balance = b?.balance ?? 0
              return (
                <tr key={c.id} className="hover:bg-lila-50/50">
                  <td className="px-4 py-3">
                    <div className="font-bold">{c.name}</div>
                    <div className="text-xs text-ink-soft">
                      {c.city} · {c.phone}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {c.docType} {c.docNumber}
                  </td>
                  <td className="px-4 py-3">{c.kind === 'mayorista' ? <Badge tone="lila">Mayorista</Badge> : <Badge>Detal</Badge>}</td>
                  <td className={`px-4 py-3 text-right font-extrabold tabular ${balance > 0 ? 'text-warn' : balance < 0 ? 'text-ok' : 'text-ink-soft'}`}>
                    {balance < 0 ? (
                      <>
                        {money(-balance)}
                        <div className="text-xs font-semibold">saldo a favor</div>
                      </>
                    ) : (
                      money(balance)
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">
                    {b?.last ? `${b.last.type === 'cargo' ? 'Fiado' : b.last.methodId === 'nota_credito' ? 'Nota crédito' : 'Abono'} ${money(b.last.amount)} · ${dateOnly(b.last.at)}` : '—'}
                  </td>
                  <td className="px-4 py-3 text-xs">{c.reminderEveryDays ? `Cada ${c.reminderEveryDays} días` : <span className="text-ink-soft">Apagado</span>}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" icon={<ScrollText className="size-4" />} onClick={() => setStatement(c)}>
                        Estado de cuenta
                      </Button>
                      {balance > 0 && (
                        <>
                          <Button size="sm" variant="ghost" icon={<MessageCircle className="size-4" />} onClick={() => remind(c, balance)}>
                            Recordar
                          </Button>
                          <Button size="sm" icon={<HandCoins className="size-4" />} onClick={() => setPaying(c)}>
                            Abonar
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </Table>
        )}
      </Card>
      <CustomerForm open={creating} onClose={() => setCreating(false)} />
      {paying && <PaymentModal customer={paying} balance={balances.get(paying.id)?.balance ?? 0} onClose={() => setPaying(null)} />}
      {statement && <StatementModal customer={statement} movements={(movements.data ?? []).filter(m => m.customerId === statement.id)} onClose={() => setStatement(null)} />}
    </>
  )
}

/**
 * One payment for the whole debt: it covers the oldest invoices first. Touch an invoice to pay that one first.
 */
function PaymentModal({ customer, balance, onClose }: { customer: Customer; balance: number; onClose: () => void }) {
  const { user, branch } = useCurrentUser()
  const credit = useCustomerCredit(customer.id)
  const suppliers = useSuppliers()
  const [amount, setAmount] = useState(0)
  const [methodId, setMethodId] = useState('efectivo')
  const [supplierId, setSupplierId] = useState<string | null>(null)
  const [first, setFirst] = useState<string[]>([])
  const pay = useAction(api.addCreditPayment, [...moneyKeys, qk.customerCredit(customer.id), qk.suppliers])
  const invoices = credit.data?.invoices ?? []
  const preview = useMemo(() => {
    const order = [...invoices].sort((a, b) => Number(first.includes(b.ref)) - Number(first.includes(a.ref)))
    let left = amount
    return order.map(i => {
      const take = Math.max(0, Math.min(left, i.balance))
      left -= take
      return { ...i, take }
    })
  }, [invoices, first, amount])
  return (
    <Modal
      open
      onClose={onClose}
      title={`Abono de ${customer.name}`}
      size="md"
      footer={
        <Button
          disabled={amount <= 0 || amount > balance || (methodId === 'proveedor' && !supplierId)}
          loading={pay.isPending}
          onClick={async () => {
            try {
              const allocs = await pay.mutateAsync({ customerId: customer.id, amount, methodId, branch, userId: user!.id, refs: first, supplierId: supplierId ?? undefined })
              toast.success(`Abono registrado (${(allocs ?? []).map(a => a.ref).join(', ')}). Nuevo saldo: ${money(balance - amount)}.`)
              onClose()
            } catch (e) {
              toast.error((e as Error).message)
            }
          }}
        >
          Registrar abono
        </Button>
      }
    >
      <div className="mb-3 flex items-center justify-between rounded-xl bg-warn-soft p-3 text-sm">
        <span>
          Debe en total: <b className="tabular">{money(balance)}</b> en {invoices.length} facturas
        </span>
        <Button size="sm" variant="secondary" onClick={() => setAmount(balance)}>
          Pagar todo
        </Button>
      </div>
      <div className="space-y-3">
        <MoneyInput label="Valor del abono" value={amount} onChange={setAmount} autoFocus />
        <Select
          label="¿Cómo pagó?"
          value={methodId}
          onChange={setMethodId}
          options={staticData.paymentMethods
            .filter(m => m.kind === 'inmediato')
            .map(m => ({
              value: m.id,
              label: m.name,
              hint: m.id === 'proveedor' ? 'Le consignó directo a un proveedor' : m.accountId ? `Entra a ${staticData.accounts.find(a => a.id === m.accountId)?.name}` : 'Entra a la caja de la sede',
            }))}
        />
        {methodId === 'proveedor' && (
          <Select
            label="¿A qué proveedor le consignó?"
            value={supplierId}
            onChange={setSupplierId}
            options={(suppliers.data ?? []).map(x => ({ value: x.id, label: x.name }))}
            placeholder="Elige el proveedor"
          />
        )}
        <div>
          <div className="mb-1 text-xs font-bold text-ink-soft">Facturas que cubre (toca una para pagarla primero)</div>
          {credit.isLoading ? (
            <SkeletonRows rows={2} />
          ) : (
            <div className="space-y-1.5">
              {preview.map(i => (
                <button
                  key={i.ref}
                  type="button"
                  onClick={() => setFirst(f => (f.includes(i.ref) ? f.filter(x => x !== i.ref) : [...f, i.ref]))}
                  className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-sm cursor-pointer ${first.includes(i.ref) ? 'border-lila-400 bg-lila-50' : 'border-line'}`}
                >
                  <span>
                    <b>{i.ref}</b> <span className="text-xs text-ink-soft">{dateOnly(i.at)}</span> · debe {money(i.balance)}
                  </span>
                  <span className={i.take ? 'font-bold text-ok' : 'text-ink-soft'}>{i.take ? (i.take >= i.balance ? 'queda paga' : `abona ${money(i.take)}`) : '—'}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}

function StatementModal({ customer, movements, onClose }: { customer: Customer; movements: CreditMovement[]; onClose: () => void }) {
  const credit = useCustomerCredit(customer.id)
  let running = 0
  const rows = movements
    .slice()
    .sort((a, b) => a.at.localeCompare(b.at))
    .map(m => {
      running += m.type === 'cargo' ? m.amount : -m.amount
      return { ...m, running }
    })
    .reverse()
  return (
    <Modal
      open
      onClose={onClose}
      title={`Estado de cuenta · ${customer.name}`}
      size="lg"
      footer={
        <Button icon={<BellRing className="size-4" />} onClick={() => toast('En el sistema real se envía como PDF por WhatsApp o correo.', { icon: '📄' })}>
          Enviar PDF al cliente
        </Button>
      }
    >
      {!!credit.data?.invoices.length && (
        <div className="mb-4">
          <div className="mb-1 text-xs font-bold uppercase text-ink-soft">Facturas pendientes</div>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {credit.data.invoices.map(i => (
              <div key={i.ref} className="flex justify-between rounded-xl border border-line px-3 py-2 text-sm">
                <span>
                  <b>{i.ref}</b> <span className="text-xs text-ink-soft">{dateOnly(i.at)}</span>
                </span>
                <span className="tabular">
                  {money(i.balance)} <span className="text-xs text-ink-soft">de {money(i.amount)}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      {credit.data && credit.data.unallocated > 0 && <p className="mb-3 rounded-xl bg-ok-soft p-3 text-sm text-ok">Saldo a favor sin usar: {money(credit.data.unallocated)}</p>}
      {rows.length === 0 ? (
        <p className="text-sm text-ink-soft">Este cliente no tiene fiados.</p>
      ) : (
        <Table head={['Fecha', 'Concepto', 'Recibió', 'Cargo', 'Abono', 'Saldo']}>
          {rows.map(m => (
            <tr key={m.id}>
              <td className="px-4 py-2 text-ink-soft">{dateTime(m.at)}</td>
              <td className="px-4 py-2">
                {m.type === 'cargo'
                  ? `${m.methodId === 'saldo' ? 'Compra con saldo a favor' : 'Fiado'} ${m.ref}`
                  : m.methodId === 'nota_credito'
                    ? `Nota crédito ${m.ref}`
                    : `Abono · ${staticData.paymentMethods.find(p => p.id === m.methodId)?.name ?? ''}`}
                {m.allocations && m.allocations.length > 0 && m.type === 'abono' && <div className="text-xs text-ink-soft">{m.allocations.map(a => `${a.ref} ${money(a.amount)}`).join(' · ')}</div>}
              </td>
              <td className="px-4 py-2">{staticData.users.find(u => u.id === m.userId)?.name}</td>
              <td className="px-4 py-2 text-right tabular">{m.type === 'cargo' ? money(m.amount) : ''}</td>
              <td className="px-4 py-2 text-right text-ok tabular">{m.type === 'abono' ? money(m.amount) : ''}</td>
              <td className="px-4 py-2 text-right font-bold tabular">{money(m.running)}</td>
            </tr>
          ))}
        </Table>
      )}
    </Modal>
  )
}
