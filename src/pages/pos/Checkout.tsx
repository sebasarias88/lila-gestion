import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { CheckCircle2, CloudOff, Loader2, MessageCircle, Plus, Printer, Trash2 } from 'lucide-react'
import { api, staticData } from '@/lib/backend'
import { qk, useAction, useCustomerCredit, useSuppliers } from '@/lib/queries'
import { useCart, useCurrentUser } from '@/lib/session'
import { cartTotals, surchargeFor } from '@/lib/pricing'
import { useOnline } from '@/lib/online'
import { docTypeName, money, uid } from '@/lib/format'
import type { Customer, DocType, Payment, Sale, SaleLine } from '@/lib/types'
import { Badge, Button, Modal, MoneyInput, Select } from '@/components/ui'
import { Ticket } from '@/components/Ticket'
import { openExternal, printPage } from '@/lib/external'

type Draft = { key: string; methodId: string; amount: number; supplierId?: string }

export function Checkout({ open, onClose, lines, docType, customer }: { open: boolean; onClose: () => void; lines: SaleLine[]; docType: DocType; customer: Customer | null }) {
  const { user, branch } = useCurrentUser()
  const cart = useCart()
  const online = useOnline()
  const { total } = cartTotals(lines)
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [received, setReceived] = useState(0)
  const [done, setDone] = useState<Sale | null>(null)
  /** The cart clears its customer right after the sale, so the receipt keeps its own copy. */
  const [doneCustomer, setDoneCustomer] = useState<Customer | null>(null)
  const create = useAction(api.createSale, [qk.sales, qk.products, qk.receivables, qk.credit, qk.audit, qk.purchases, qk.supplierPayments])
  const suppliers = useSuppliers()
  const credit = useCustomerCredit(open ? (customer?.id ?? null) : null)
  /** Credit in favor only (from returns): debt on credit is never netted at the counter. */
  const inFavor = Math.max(0, credit.data?.unallocated ?? 0)

  // Reset only when the modal opens: after paying, the cart is cleared and the
  // receipt must stay on screen.
  useEffect(() => {
    if (open) {
      setDrafts([{ key: uid(), methodId: 'efectivo', amount: total }])
      setReceived(0)
      setDone(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const methods = staticData.paymentMethods.filter(m => (m.kind !== 'fiado' || customer) && (m.id !== 'saldo' || inFavor > 0))
  const payments: Payment[] = drafts.map(d => {
    const m = staticData.paymentMethods.find(x => x.id === d.methodId)!
    const noAccount = m.kind === 'fiado' || m.kind === 'entidad' || m.id === 'proveedor'
    return {
      methodId: d.methodId,
      accountId: noAccount ? (m.accountId ?? null) : (m.accountId ?? `caja-${branch}`),
      amount: d.amount,
      surcharge: surchargeFor(m, d.amount, cart.priceList),
      ...(m.id === 'proveedor' && d.supplierId ? { supplierId: d.supplierId } : {}),
    }
  })
  const covered = drafts.reduce((a, d) => a + d.amount, 0)
  const remaining = total - covered
  const surchargeTotal = payments.reduce((a, p) => a + p.surcharge, 0)
  const cashDue = payments.filter(p => p.methodId === 'efectivo').reduce((a, p) => a + p.amount + p.surcharge, 0)
  const change = received - cashDue
  const saldoUsed = drafts.filter(d => d.methodId === 'saldo').reduce((a, d) => a + d.amount, 0)
  const canPay = remaining === 0 && drafts.every(d => d.amount > 0 && (d.methodId !== 'proveedor' || d.supplierId)) && saldoUsed <= inFavor && (cashDue === 0 || received >= cashDue)

  /**
   * Choosing "saldo a favor" for more than the customer has: that line takes the whole
   * balance and the rest goes to a new cash line, so the cashier only has to confirm.
   */
  const pickMethod = (ds: Draft[], key: string, methodId: string): Draft[] => {
    const next = ds.map(x => (x.key === key ? { ...x, methodId } : x))
    if (methodId !== 'saldo') return next
    const usedElsewhere = next.filter(x => x.key !== key && x.methodId === 'saldo').reduce((a, x) => a + x.amount, 0)
    const available = Math.max(0, inFavor - usedElsewhere)
    const line = next.find(x => x.key === key)!
    if (line.amount <= available || available === 0) return next
    const rest = line.amount - available
    return [...next.map(x => (x.key === key ? { ...x, amount: available } : x)), { key: uid(), methodId: 'efectivo', amount: rest }]
  }

  /** Split payment: the new method takes what is missing, or half of the last line. */
  const addMethod = () =>
    setDrafts(ds => {
      if (remaining > 0) return [...ds, { key: uid(), methodId: 'nequi', amount: remaining }]
      const last = ds.at(-1)!
      const half = Math.round(last.amount / 2)
      return [...ds.slice(0, -1), { ...last, amount: last.amount - half }, { key: uid(), methodId: 'addi', amount: half }]
    })

  const quickCash = useMemo(() => {
    const opts = [cashDue, Math.ceil(cashDue / 10000) * 10000, Math.ceil(cashDue / 50000) * 50000, Math.ceil(cashDue / 100000) * 100000]
    return [...new Set(opts)].filter(n => n >= cashDue && n > 0).slice(0, 4)
  }, [cashDue])

  const confirm = async () => {
    let sale: Sale
    try {
      sale = await create.mutateAsync({
        id: uid(), // generated on the device: a retried sale can never be saved twice
        docType,
        priceList: cart.priceList,
        branch,
        sellerId: user!.id,
        customerId: customer?.id ?? null,
        lines,
        payments,
        online,
        quoteId: cart.quoteId ?? cart.editingQuote?.id ?? undefined,
      })
    } catch (e) {
      toast.error((e as Error).message)
      return
    }
    setDoneCustomer(customer)
    setDone(sale)
    cart.clear()
    if (payments.some(p => staticData.paymentMethods.find(m => m.id === p.methodId)?.opensDrawer)) toast('Cajón abierto', { icon: '🗄️', duration: 1500 })
  }

  if (done) {
    return (
      <Modal open={open} onClose={onClose} title={done.dianStatus === 'aceptada' || done.dianStatus === 'no_aplica' ? 'Venta registrada' : 'Venta guardada sin internet'} size="lg">
        <div className="grid gap-6 md:grid-cols-[1fr_auto]">
          <div className="space-y-4">
            {done.dianStatus === 'no_aplica' ? (
              <div className="flex items-start gap-3 rounded-2xl bg-muted p-4">
                <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-ink-soft" />
                <div>
                  <div className="font-extrabold">Venta registrada sin documento electrónico</div>
                  <div className="text-sm text-ink-soft">{done.number}. Cuenta en la caja, el inventario y todos los reportes, incluido el IVA.</div>
                </div>
              </div>
            ) : done.dianStatus === 'aceptada' ? (
              <div className="flex items-start gap-3 rounded-2xl bg-ok-soft p-4 text-ok">
                <CheckCircle2 className="mt-0.5 size-6 shrink-0" />
                <div>
                  <div className="font-extrabold">Aceptada por la DIAN</div>
                  <div className="text-sm">
                    {docTypeName[done.docType]} {done.dianNumber ?? done.number}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-3 rounded-2xl bg-warn-soft p-4 text-warn">
                <CloudOff className="mt-0.5 size-6 shrink-0" />
                <div>
                  <div className="font-extrabold">Guardada en el equipo</div>
                  <div className="text-sm">La venta, el inventario y la caja ya quedaron. El documento se envía solo a la DIAN cuando vuelva el internet.</div>
                </div>
              </div>
            )}
            {change > 0 && (
              <div className="rounded-2xl bg-lila-50 p-4">
                <div className="text-sm font-bold text-ink-soft">Cambio</div>
                <div className="text-4xl font-black tabular">{money(change)}</div>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button icon={<Printer className="size-4" />} onClick={() => printPage()}>
                Imprimir ticket
              </Button>
              {doneCustomer?.phone && (
                <Button
                  variant="secondary"
                  icon={<MessageCircle className="size-4" />}
                  onClick={() =>
                    openExternal(
                      `https://wa.me/57${doneCustomer.phone}?text=${encodeURIComponent(`Hola ${doneCustomer.name}, gracias por tu compra en Lila Store 💜. Tu ${done.docType === 'pos' ? 'tiquete' : 'factura'} ${done.dianNumber ?? done.number} por ${money(done.total)} llegó también a tu correo.`)}`,
                    )
                  }
                >
                  Enviar por WhatsApp
                </Button>
              )}
              <Button variant="secondary" onClick={onClose}>
                Nueva venta
              </Button>
            </div>
          </div>
          <div className="max-h-[60vh] overflow-auto rounded-2xl bg-muted p-3">
            <Ticket sale={done} customer={doneCustomer} />
          </div>
        </div>
      </Modal>
    )
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Cobrar"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Volver
          </Button>
          <Button size="lg" disabled={!canPay} loading={create.isPending} onClick={confirm}>
            {create.isPending ? (online && docType !== 'interna' ? 'Enviando a la DIAN…' : 'Guardando…') : `Confirmar ${money(total + surchargeTotal)}`}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-end justify-between rounded-2xl bg-lila-50 p-4">
          <div>
            <div className="text-sm font-bold text-ink-soft">Total a pagar</div>
            <div className="text-3xl font-black tabular">{money(total + surchargeTotal)}</div>
            {surchargeTotal > 0 && <div className="text-xs font-semibold text-lila-700">Incluye recargo por medio de pago (lista distribuidor): {money(surchargeTotal)}</div>}
          </div>
          {!online && (
            <Badge tone="warn">
              <CloudOff className="size-3.5" /> Sin internet
            </Badge>
          )}
        </div>

        <div className="space-y-2">
          {drafts.map((d, i) => {
            const p = payments.at(i)!
            const m = staticData.paymentMethods.find(x => x.id === d.methodId)!
            return (
              <div key={d.key} className="grid grid-cols-[1fr_160px_auto] items-end gap-2 rounded-2xl border border-line p-3">
                <Select
                  label={i === 0 ? 'Medio de pago' : `Medio de pago ${i + 1}`}
                  value={d.methodId}
                  onChange={v => setDrafts(ds => pickMethod(ds, d.key, v))}
                  options={methods.map(mm => ({
                    value: mm.id,
                    label: mm.name,
                    hint: [
                      cart.priceList === 'distribuidor' && mm.surchargeWholesalePct ? `Recargo ${mm.surchargeWholesalePct}%` : '',
                      mm.kind === 'entidad' && mm.payoutDays ? `Paga a ${mm.payoutDays} días` : '',
                      mm.kind === 'fiado' ? 'Queda en la cuenta del cliente' : '',
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  }))}
                />
                <MoneyInput label="Valor" value={d.amount} onChange={n => setDrafts(ds => ds.map(x => (x.key === d.key ? { ...x, amount: n } : x)))} />
                <button
                  disabled={drafts.length === 1}
                  onClick={() => setDrafts(ds => ds.filter(x => x.key !== d.key))}
                  className="mb-1 rounded-lg p-2 text-ink-soft hover:bg-muted hover:text-bad disabled:opacity-30 cursor-pointer"
                  aria-label="Quitar medio de pago"
                >
                  <Trash2 className="size-4" />
                </button>
                {m.id === 'proveedor' && (
                  <div className="col-span-3">
                    <Select
                      label="¿A qué proveedor le consignó el cliente?"
                      value={d.supplierId ?? null}
                      onChange={v => setDrafts(ds => ds.map(x => (x.key === d.key ? { ...x, supplierId: v } : x)))}
                      options={(suppliers.data ?? []).map(x => ({ value: x.id, label: x.name }))}
                      placeholder="Elige el proveedor"
                    />
                    <p className="mt-1 text-xs text-ink-soft">El dinero no entra a Lila: baja lo que se le debe a ese proveedor.</p>
                  </div>
                )}
                {m.id === 'saldo' && (
                  <div className={`col-span-3 text-xs ${d.amount > inFavor ? 'font-bold text-bad' : 'text-ink-soft'}`}>
                    {customer?.name} tiene {money(inFavor)} de saldo a favor.
                  </div>
                )}
                {(p.surcharge > 0 || m.kind === 'entidad') && (
                  <div className="col-span-3 text-xs text-ink-soft">
                    {p.surcharge > 0 && <span className="font-semibold text-lila-700">+ recargo {money(p.surcharge)} · </span>}
                    {m.kind === 'entidad' && m.commissionPct > 0 && (
                      <>
                        Queda como cuenta por cobrar a {m.name}: pago estimado en {m.payoutDays} días, descontando comisión.
                      </>
                    )}
                  </div>
                )}
              </div>
            )
          })}
          <Button variant="ghost" size="sm" icon={<Plus className="size-4" />} onClick={addMethod}>
            Pago mixto: agregar otro medio
          </Button>
          {remaining !== 0 && <p className="text-sm font-bold text-bad">{remaining > 0 ? `Faltan ${money(remaining)} por asignar` : `Te pasaste ${money(-remaining)}`}</p>}
        </div>

        {cashDue > 0 && (
          <div className="rounded-2xl border border-line p-3">
            <MoneyInput label={`Efectivo recibido (a cobrar ${money(cashDue)})`} value={received} onChange={setReceived} />
            <div className="mt-2 flex flex-wrap gap-2">
              {quickCash.map(n => (
                <button key={n} onClick={() => setReceived(n)} className="rounded-lg bg-muted px-3 py-1.5 text-sm font-bold tabular hover:bg-lila-100 cursor-pointer">
                  {money(n)}
                </button>
              ))}
            </div>
            {received >= cashDue && <div className="mt-2 text-lg font-extrabold text-ok tabular">Cambio: {money(change)}</div>}
          </div>
        )}
        {create.isPending && online && docType !== 'interna' && (
          <div className="flex items-center gap-2 text-sm text-ink-soft">
            <Loader2 className="size-4 animate-spin" /> Firmando y validando con la DIAN a través del proveedor…
          </div>
        )}
      </div>
    </Modal>
  )
}
