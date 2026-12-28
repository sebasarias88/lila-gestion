import { useState } from 'react'
import toast from 'react-hot-toast'
import { Pencil, X } from 'lucide-react'
import { api, staticData } from '@/lib/backend'
import { qk, moneyKeys, useAction, useSupplierPayments } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { branchName, dateOnly, dateTime, money } from '@/lib/format'
import type { Purchase, PurchaseLine } from '@/lib/types'
import { QtyInput } from '@/components/QtyInput'
import { Badge, Button, Input, Modal, MoneyInput, Segmented, Table } from '@/components/ui'
import { accountName, owedOf } from '@/pages/Suppliers'

const lineTax = (l: PurchaseLine) => Math.round((l.unitCost * l.qty * l.taxRate) / 100)
const TAX_RATES = ['0', '5', '19'] as const

/**
 * A supplier invoice as it was entered: every line with its cost and IVA, the freight, what
 * was paid and from where. The owner and the accountant can correct it from here.
 */
export function PurchaseDetail({ purchase, onClose }: { purchase: Purchase; onClose: () => void }) {
  const { user } = useCurrentUser()
  const canEdit = user?.role === 'owner' || user?.role === 'accountant'
  const payments = useSupplierPayments()
  const [editing, setEditing] = useState(false)
  const p = purchase
  const paidWith = (payments.data ?? []).flatMap(sp => sp.allocations.filter(a => a.purchaseId === p.id).map(a => ({ sp, amount: a.amount })))
  const owed = owedOf(p)
  const freightOnInvoice = p.freight?.paidTo === 'proveedor' ? p.freight.amount : 0
  const userName = (id: string) => staticData.users.find(u => u.id === id)?.name ?? '—'

  if (editing) return <PurchaseEdit purchase={p} onClose={() => setEditing(false)} onSaved={onClose} />

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={`Factura ${p.invoiceNumber} · ${p.supplier}`}
      footer={
        canEdit && (
          <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>
            Corregir factura
          </Button>
        )
      }
    >
      <div className="mb-4 grid gap-2 text-sm sm:grid-cols-4">
        <Info label="Proveedor" value={p.supplier} hint={`NIT ${p.supplierNit || '—'}`} />
        <Info label="Fecha" value={dateOnly(p.createdAt)} hint={`${branchName[p.branch]} · ${p.source === 'xml' ? 'desde XML' : 'manual'}`} />
        <Info label="Vence" value={p.dueDate ? dateOnly(p.dueDate) : '—'} hint={p.userId ? `Ingresó ${userName(p.userId)}` : undefined} />
        <Info label="Estado" value={owed === 0 ? 'Pagada' : `Debe ${money(owed)}`} hint={p.paid ? `Pagado ${money(p.paid)}` : undefined} />
      </div>
      <Table head={['Producto', 'Cant.', 'Costo unit. sin IVA', 'Subtotal', 'IVA', 'Flete por und', 'Costo real und']}>
        {p.lines.map((l, i) => (
          <tr key={`${l.variantId}-${i}`}>
            <td className="px-4 py-2 font-semibold">{l.name}</td>
            <td className="px-4 py-2 text-center tabular">{l.qty}</td>
            <td className="px-4 py-2 text-right tabular">{money(l.unitCost)}</td>
            <td className="px-4 py-2 text-right tabular">{money(l.unitCost * l.qty)}</td>
            <td className="px-4 py-2 text-right tabular">
              {money(lineTax(l))}
              <div className="text-xs text-ink-soft">{l.taxRate}%</div>
            </td>
            <td className="px-4 py-2 text-right tabular text-ink-soft">{l.freightUnit ? money(l.freightUnit) : '—'}</td>
            <td className="px-4 py-2 text-right font-bold tabular">{money(l.unitCost + (l.freightUnit ?? 0))}</td>
          </tr>
        ))}
      </Table>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="space-y-1 rounded-xl border border-line p-3 text-sm">
          <Row label="Subtotal (sin IVA)" value={money(p.subtotal)} />
          <Row label="IVA descontable" value={money(p.tax)} strong />
          {p.freight && (
            <Row
              label={p.freight.paidTo === 'proveedor' ? 'Flete cobrado en la factura' : `Flete pagado a la transportadora (${accountName(p.freight.accountId)})`}
              value={money(p.freight.amount)}
            />
          )}
          <div className="border-t border-line pt-1">
            <Row label="Total de la factura" value={money(p.subtotal + p.tax + freightOnInvoice)} strong />
          </div>
        </div>
        <div className="rounded-xl border border-line p-3 text-sm">
          <div className="mb-1 font-bold">Pagos</div>
          {!paidWith.length && <p className="text-ink-soft">Sin pagos todavía.</p>}
          {paidWith.map(({ sp, amount }) => (
            <Row key={sp.id} label={`${sp.number} · ${dateOnly(sp.at)} · ${sp.fromCustomer ? `cliente ${sp.fromCustomer.name}` : accountName(sp.accountId)}`} value={money(amount)} />
          ))}
        </div>
      </div>
      {!!p.edits?.length && (
        <div className="mt-4 rounded-xl bg-muted p-3 text-xs">
          <div className="mb-1 font-bold">Correcciones</div>
          {p.edits.map(e => (
            <div key={e.at}>
              {dateTime(e.at)} · {userName(e.userId)} · antes {e.before.invoiceNumber}, total {money(e.before.total)}, IVA {money(e.before.tax)} · {e.reason}
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}

function PurchaseEdit({ purchase: p, onClose, onSaved }: { purchase: Purchase; onClose: () => void; onSaved: () => void }) {
  const [invoiceNumber, setInvoiceNumber] = useState(p.invoiceNumber)
  const [lines, setLines] = useState<PurchaseLine[]>(p.lines.map(l => ({ ...l })))
  const [freight, setFreight] = useState(p.freight?.amount ?? 0)
  const [due, setDue] = useState(p.dueDate ? p.dueDate.slice(0, 10) : '')
  const [reason, setReason] = useState('')
  const save = useAction(api.updatePurchase, [...moneyKeys, qk.products, qk.suppliers, qk.audit])
  const set = (i: number, patch: Partial<PurchaseLine>) => setLines(ls => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  const subtotal = lines.reduce((a, l) => a + l.unitCost * l.qty, 0)
  const tax = lines.reduce((a, l) => a + lineTax(l), 0)
  const total = subtotal + tax + (p.freight?.paidTo !== 'transportadora' ? freight : 0)
  const paid = p.paid ?? 0
  const tooLow = paid > total + 1

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={`Corregir factura ${p.invoiceNumber}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={save.isPending}
            disabled={!reason.trim() || !lines.length || tooLow}
            onClick={async () => {
              try {
                await save.mutateAsync({
                  id: p.id,
                  invoiceNumber,
                  lines,
                  freight: freight > 0 ? { ...(p.freight ?? { paidTo: 'proveedor' as const }), amount: freight } : undefined,
                  dueDate: due ? new Date(`${due}T12:00:00`).toISOString() : undefined,
                  reason,
                })
                toast.success('Factura corregida. El inventario, el costo y el IVA quedaron actualizados.')
                onSaved()
              } catch (e) {
                toast.error((e as Error).message)
              }
            }}
          >
            Guardar corrección
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-ink-soft">
        Al guardar, el inventario cambia solo por la diferencia, el costo promedio se recalcula y el IVA descontable y la contabilidad se actualizan solos. Lo que ya se pagó
        sigue pagado.
      </p>
      <div className="mb-3 grid gap-3 sm:grid-cols-3">
        <Input label="Número de factura" value={invoiceNumber} onChange={e => setInvoiceNumber(e.target.value)} />
        <Input label="Fecha de pago" type="date" value={due} onChange={e => setDue(e.target.value)} />
        <MoneyInput label={p.freight?.paidTo === 'transportadora' ? 'Flete (pagado a la transportadora)' : 'Flete cobrado en la factura'} value={freight} onChange={setFreight} />
      </div>
      <Table head={['Producto', 'Cant.', 'Costo unit. sin IVA', 'IVA', 'IVA $', '']}>
        {lines.map((l, i) => (
          <tr key={`${l.variantId}-${i}`}>
            <td className="px-3 py-2 font-semibold">{l.name}</td>
            <td className="px-3 py-2">
              <QtyInput value={l.qty} min={1} onChange={qty => set(i, { qty })} className="h-9 w-16 rounded-lg border border-line text-center" />
            </td>
            <td className="w-40 px-3 py-2">
              <MoneyInput value={l.unitCost} onChange={unitCost => set(i, { unitCost })} />
            </td>
            <td className="px-3 py-2">
              <Segmented value={String(l.taxRate) as (typeof TAX_RATES)[number]} onChange={v => set(i, { taxRate: Number(v) })} options={TAX_RATES.map(r => ({ value: r, label: `${r}%` }))} />
            </td>
            <td className="px-3 py-2 text-right tabular">{money(lineTax(l))}</td>
            <td className="px-3 py-2 text-right">
              <button
                type="button"
                aria-label="Quitar línea"
                disabled={lines.length === 1}
                onClick={() => setLines(ls => ls.filter((_, j) => j !== i))}
                className="rounded-lg p-1.5 text-ink-soft hover:bg-lila-50 hover:text-bad disabled:opacity-30 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </td>
          </tr>
        ))}
      </Table>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <Input label="¿Qué se corrigió? (queda en la auditoría)" value={reason} onChange={e => setReason(e.target.value)} className="sm:w-96" placeholder="Ej.: el IVA del shampoo era 19%, no 0%" />
        <div className="space-y-0.5 text-right text-sm">
          <div>
            Subtotal <b className="tabular">{money(subtotal)}</b> · IVA <b className="tabular">{money(tax)}</b>
          </div>
          <div className="text-base">
            Total <b className="tabular">{money(total)}</b> <span className="text-xs text-ink-soft">(antes {money(p.total)})</span>
          </div>
          {tooLow && <Badge tone="bad">Ya se pagaron {money(paid)}: el total no puede quedar por debajo</Badge>}
        </div>
      </div>
    </Modal>
  )
}

function Info({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl bg-muted p-3">
      <div className="text-xs font-bold text-ink-soft">{label}</div>
      <div className="font-bold">{value}</div>
      {hint && <div className="text-xs text-ink-soft">{hint}</div>}
    </div>
  )
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-ink-soft">{label}</span>
      <span className={strong ? 'font-extrabold tabular' : 'tabular'}>{value}</span>
    </div>
  )
}
