import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { BookUser, HandCoins, MessageCircle, Printer, ScrollText, UserPlus } from 'lucide-react'
import { api, staticData } from '@/lib/backend'
import { qk, moneyKeys, useAction, useCreditMovements, useCustomerCredit, useCustomers, useOfficialNumber, useSuppliers } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { dateOnly, money } from '@/lib/format'
import type { CreditMovement, Customer } from '@/lib/types'
import { Badge, Button, Card, Empty, Input, Modal, MoneyInput, PageHeader, Segmented, Select, SkeletonRows, Stat, Table } from '@/components/ui'
import { PaymentReceipt, type ReceiptData } from '@/components/PaymentReceipt'
import { customerAccount, movementLabel } from '@/lib/customerAccounts'
import { CustomerForm } from '@/components/CustomerForm'
import { openExternal } from '@/lib/external'

export function CustomersPage() {
  const customers = useCustomers()
  const movements = useCreditMovements()
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(false)
  const [paying, setPaying] = useState<Customer | null>(null)
  const [statement, setStatement] = useState<Customer | null>(null)
  const [receipt, setReceipt] = useState<{ data: ReceiptData; customer: Customer } | null>(null)

  /** Debt on credit and credit in favor are kept apart: only the owner decides to cross them. */
  const balances = useMemo(() => {
    const byCustomer = new Map<string, CreditMovement[]>()
    for (const m of movements.data ?? []) byCustomer.set(m.customerId, [...(byCustomer.get(m.customerId) ?? []), m])
    const map = new Map<string, { balance: number; inFavor: number; last: CreditMovement | null }>()
    for (const [id, moves] of byCustomer) {
      const acc = customerAccount(moves)
      const last = moves.reduce<CreditMovement | null>((a, m) => (!a || m.at > a.at ? m : a), null)
      map.set(id, { balance: acc.debt, inFavor: acc.unallocated, last })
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
              const inFavor = b?.inFavor ?? 0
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
                  <td className={`px-4 py-3 text-right font-extrabold tabular ${balance > 0 ? 'text-warn' : 'text-ink-soft'}`}>
                    {money(balance)}
                    {inFavor > 0 && <div className="text-xs font-semibold text-ok">{money(inFavor)} a favor</div>}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-soft">{b?.last ? `${movementLabel(b.last)} ${money(b.last.amount)} · ${dateOnly(b.last.at)}` : '—'}</td>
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
      {paying && (
        <PaymentModal
          customer={paying}
          balance={balances.get(paying.id)?.balance ?? 0}
          onClose={() => setPaying(null)}
          onPaid={data => {
            setReceipt({ data, customer: paying })
            setPaying(null)
          }}
        />
      )}
      {receipt && <ReceiptModal data={receipt.data} customer={receipt.customer} onClose={() => setReceipt(null)} />}
      {statement && <StatementModal customer={statement} movements={(movements.data ?? []).filter(m => m.customerId === statement.id)} onClose={() => setStatement(null)} />}
    </>
  )
}

/**
 * One payment for the whole debt: it covers the oldest invoices first. Touch an invoice to pay that one first.
 */
function PaymentModal({ customer, balance, onClose, onPaid }: { customer: Customer; balance: number; onClose: () => void; onPaid: (r: ReceiptData) => void }) {
  const { user, branch } = useCurrentUser()
  const credit = useCustomerCredit(customer.id)
  const official = useOfficialNumber()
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
              const res = await pay.mutateAsync({ customerId: customer.id, amount, methodId, branch, userId: user!.id, refs: first, supplierId: supplierId ?? undefined })
              toast.success(`Abono ${res.number} registrado. Queda debiendo ${money(Math.max(0, balance - amount))}.`)
              // The slip for the customer: total before, payment, what each invoice still owes and the new total.
              const left = new Map(preview.map(i => [i.ref, i.balance - i.take]))
              onPaid({
                number: res.number,
                at: new Date().toISOString(),
                branch,
                userId: user!.id,
                methodId,
                supplierName: suppliers.data?.find(x => x.id === supplierId)?.name,
                amount,
                before: balance,
                after: balance - amount,
                applied: res.allocations.map(a => ({ ...a, left: left.get(a.ref) })),
                pending: preview.filter(i => i.balance - i.take > 0).map(i => ({ ref: i.ref, at: i.at, balance: i.balance - i.take })),
              })
            } catch (e) {
              toast.error((e as Error).message)
            }
          }}
        >
          Registrar abono e imprimir recibo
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
                    <b>{official(i.ref)}</b> <span className="text-xs text-ink-soft">{dateOnly(i.at)}</span> · debe {money(i.balance)}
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

/** Receipt shown right after a payment, or reprinted from the statement. */
function ReceiptModal({ data, customer, onClose }: { data: ReceiptData; customer: Customer; onClose: () => void }) {
  return (
    <Modal
      open
      onClose={onClose}
      title={`Recibo ${data.number}`}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cerrar
          </Button>
          <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>
            Imprimir recibo
          </Button>
        </>
      }
    >
      <div className="rounded-2xl bg-muted p-3">
        <PaymentReceipt r={data} customer={customer} />
      </div>
    </Modal>
  )
}

/**
 * Customer statement ("estado de cuenta"): every invoice on credit with its date, value, what was paid
 * and what is left; every payment with its receipt. Printed on letter paper or saved as PDF.
 */
function StatementModal({ customer, movements, onClose }: { customer: Customer; movements: CreditMovement[]; onClose: () => void }) {
  const [show, setShow] = useState<'pendientes' | 'todas'>('pendientes')
  const [receipt, setReceipt] = useState<ReceiptData | null>(null)
  const today = new Date()
  const acc = useMemo(() => customerAccount(movements, today), [movements]) // eslint-disable-line react-hooks/exhaustive-deps
  const official = useOfficialNumber()
  const invoices = acc.invoices.filter(i => show === 'todas' || i.balance > 0).sort((a, b) => a.at.localeCompare(b.at))
  const billed = acc.invoices.reduce((a, i) => a + i.amount, 0)
  const paid = acc.payments.reduce((a, m) => a + m.amount, 0)
  const inv = staticData.invoicing

  // Balance after each payment, for the payments table and for reprinting its receipt.
  const afterOf = useMemo(() => {
    const map = new Map<string, { before: number; after: number }>()
    let running = 0
    for (const m of movements.slice().sort((a, b) => a.at.localeCompare(b.at))) {
      const before = running
      running += m.type === 'cargo' ? m.amount : -m.amount
      map.set(m.id, { before, after: running })
    }
    return map
  }, [movements])

  const sendWhatsApp = () => {
    const open = acc.invoices.filter(i => i.balance > 0)
    const text = [
      `Hola ${customer.name.split(' ')[0]} 💜, te compartimos tu estado de cuenta en Lila Store al ${dateOnly(today.toISOString())}:`,
      '',
      ...open.map(i => `• ${official(i.ref)} del ${dateOnly(i.at)}: debe ${money(i.balance)} de ${money(i.amount)}`),
      '',
      acc.debt > 0 ? `Total pendiente: ${money(acc.debt)}` : 'Tu cuenta está a paz y salvo. ¡Gracias!',
      ...(acc.unallocated > 0 ? [`Tienes saldo a favor de ${money(acc.unallocated)} para usar en tus compras.`] : []),
    ].join('\n')
    openExternal(`https://wa.me/57${customer.phone}?text=${encodeURIComponent(text)}`)
  }

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={`Estado de cuenta · ${customer.name}`}
        size="xl"
        footer={
          <>
            <Segmented
              value={show}
              onChange={setShow}
              options={[
                { value: 'pendientes', label: 'Pendientes' },
                { value: 'todas', label: 'Todas las facturas' },
              ]}
            />
            <span className="mr-auto" />
            {customer.phone && (
              <Button variant="secondary" icon={<MessageCircle className="size-4" />} onClick={sendWhatsApp}>
                WhatsApp
              </Button>
            )}
            <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>
              Imprimir o PDF
            </Button>
          </>
        }
      >
        <div className={`${receipt ? '' : 'print-quote '}bg-white text-sm text-black`}>
          <div className="mb-4 flex items-start justify-between gap-4 border-b border-line pb-3">
            <div>
              <div className="text-lg font-black">{inv.companyName || 'LILA STORE'}</div>
              <div className="text-xs text-ink-soft">NIT {inv.nit || '—'}</div>
            </div>
            <div className="text-right">
              <div className="font-extrabold">ESTADO DE CUENTA</div>
              <div className="text-xs text-ink-soft">Fecha de corte: {dateOnly(today.toISOString())}</div>
            </div>
          </div>
          <div className="mb-4 text-sm">
            <b>{customer.name}</b> · {customer.docType} {customer.docNumber}
            {customer.phone && ` · ${customer.phone}`}
          </div>
          <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Comprado a crédito" value={money(billed)} />
            <Stat label="Abonado" value={money(paid)} />
            <Stat label="Debe en total" value={money(acc.debt)} tone={acc.debt > 0 ? 'warn' : 'ok'} />
            {acc.unallocated > 0 && <Stat label="Saldo a favor" value={money(acc.unallocated)} tone="ok" />}
            <Stat label="Facturas pendientes" value={acc.invoices.filter(i => i.balance > 0).length} />
          </div>

          <div className="mb-1 text-xs font-bold uppercase text-ink-soft">{show === 'pendientes' ? 'Facturas pendientes' : 'Facturas a crédito'}</div>
          {!invoices.length ? (
            <p className="mb-4 text-sm text-ink-soft">{show === 'pendientes' ? 'No tiene facturas pendientes.' : 'Este cliente no tiene compras a crédito.'}</p>
          ) : (
            <div className="mb-4">
              <Table head={['Factura', 'Fecha', 'Valor', 'Abonado', 'Saldo', 'Días']}>
                {invoices.map(i => (
                  <tr key={i.ref}>
                    <td className="px-4 py-2 font-bold">{official(i.ref)}</td>
                    <td className="cell-short px-4 py-2">{dateOnly(i.at)}</td>
                    <td className="px-4 py-2 text-right tabular">{money(i.amount)}</td>
                    <td className="px-4 py-2 text-right tabular text-ok">{money(i.paid)}</td>
                    <td className="px-4 py-2 text-right font-bold tabular">{i.balance > 0 ? money(i.balance) : <Badge tone="ok">Pagada</Badge>}</td>
                    <td className={`px-4 py-2 text-right tabular ${i.balance > 0 && i.days > 60 ? 'font-bold text-bad' : ''}`}>{i.balance > 0 ? i.days : '—'}</td>
                  </tr>
                ))}
              </Table>
            </div>
          )}

          <div className="mb-1 text-xs font-bold uppercase text-ink-soft">Abonos y devoluciones</div>
          {!acc.payments.length ? (
            <p className="text-sm text-ink-soft">Sin abonos todavía.</p>
          ) : (
            <Table head={['Fecha', 'Recibo', 'Concepto', 'Valor', 'Aplicado a', 'Quedó debiendo', '']}>
              {acc.payments
                .slice()
                .reverse()
                .map(m => {
                  const b = afterOf.get(m.id)
                  return (
                    <tr key={m.id}>
                      <td className="cell-short px-4 py-2">{dateOnly(m.at)}</td>
                      <td className="cell-short px-4 py-2">{m.number ?? (m.methodId === 'nota_credito' ? official(m.ref) : '—')}</td>
                      <td className="px-4 py-2">
                        {movementLabel(m)}
                        {m.methodId && m.methodId !== 'nota_credito' && <div className="text-xs text-ink-soft">{staticData.paymentMethods.find(p => p.id === m.methodId)?.name ?? m.methodId}</div>}
                      </td>
                      <td className="px-4 py-2 text-right font-bold tabular text-ok">{money(m.amount)}</td>
                      <td className="px-4 py-2 text-xs text-ink-soft">{(m.allocations ?? []).map(a => `${official(a.ref)} ${money(a.amount)}`).join(' · ') || 'Saldo a favor'}</td>
                      <td className="px-4 py-2 text-right tabular">{b ? money(b.after) : ''}</td>
                      <td className="px-2 py-2 print:hidden">
                        {m.methodId !== 'nota_credito' && b && (
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={<Printer className="size-4" />}
                            aria-label="Reimprimir recibo"
                            onClick={() =>
                              setReceipt({
                                number: m.number ?? `Abono ${dateOnly(m.at)}`,
                                at: m.at,
                                branch: m.branch,
                                userId: m.userId,
                                methodId: m.methodId,
                                amount: m.amount,
                                before: b.before,
                                after: b.after,
                                applied: m.allocations ?? [],
                              })
                            }
                          />
                        )}
                      </td>
                    </tr>
                  )
                })}
            </Table>
          )}
        </div>
      </Modal>
      {receipt && <ReceiptModal data={receipt} customer={customer} onClose={() => setReceipt(null)} />}
    </>
  )
}
