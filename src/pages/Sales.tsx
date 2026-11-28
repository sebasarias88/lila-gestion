import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { CloudOff, Eye, ReceiptText, Undo2 } from 'lucide-react'
import { api, staticData } from '@/lib/mock/db'
import { qk, useAction, useCustomers, useSales } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { branchName, dateTime, money } from '@/lib/format'
import type { Sale } from '@/lib/types'
import { Badge, Button, Card, Empty, Input, Modal, PageHeader, Segmented, SkeletonRows, Table } from '@/components/ui'
import { PinDialog } from '@/components/PinDialog'
import { Ticket } from '@/components/Ticket'

const methodName = (id: string) => staticData.paymentMethods.find(m => m.id === id)?.name ?? id

export function SalesPage() {
  const { branch, isOwner } = useCurrentUser()
  const sales = useSales()
  const customers = useCustomers()
  const [scope, setScope] = useState<'branch' | 'all'>('branch')
  const [q, setQ] = useState('')
  const [view, setView] = useState<Sale | null>(null)
  const [ret, setRet] = useState<Sale | null>(null)

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase()
    return (sales.data ?? [])
      .filter(s => scope === 'all' || s.branch === branch)
      .filter(s => !term || s.number.toLowerCase().includes(term) || (customers.data?.find(c => c.id === s.customerId)?.name ?? '').toLowerCase().includes(term))
      .slice(0, 120)
  }, [sales.data, scope, branch, q, customers.data])

  const pending = (sales.data ?? []).filter(s => s.dianStatus === 'pendiente').length

  return (
    <>
      <PageHeader
        title="Ventas"
        subtitle="Cada venta con su documento DIAN. Nada se borra: las anulaciones y devoluciones generan nota crédito."
        actions={
          isOwner && (
            <Segmented
              value={scope}
              onChange={setScope}
              options={[
                { value: 'branch', label: `Sede ${branchName[branch]}` },
                { value: 'all', label: 'Todas las sedes' },
              ]}
            />
          )
        }
      />
      {pending > 0 && (
        <div className="mb-4 flex items-center gap-2 rounded-2xl bg-warn-soft px-4 py-3 text-sm font-semibold text-warn">
          <CloudOff className="size-4" /> {pending} documento(s) esperando internet para enviarse a la DIAN. Se envían solos.
        </div>
      )}
      <Card>
        <div className="border-b border-line p-4">
          <Input placeholder="Buscar por número o cliente…" value={q} onChange={e => setQ(e.target.value)} className="max-w-sm" />
        </div>
        {sales.isLoading ? (
          <SkeletonRows rows={8} />
        ) : rows.length === 0 ? (
          <Empty icon={<ReceiptText className="size-6" />} title="Sin ventas" text="Las ventas que hagas en la caja aparecen aquí." />
        ) : (
          <Table head={['Documento', 'Fecha', 'Cliente', 'Sede', 'Pago', 'Total', 'DIAN', '']}>
            {rows.map(s => (
              <tr key={s.id} className="hover:bg-lila-50/50">
                <td className="px-4 py-3">
                  <div className="font-bold">{s.number}</div>
                  <div className="text-xs text-ink-soft">
                    {s.docType === 'pos' ? 'Tiquete POS' : s.docType === 'interna' ? 'Sin doc. electrónico' : 'Factura'} · {s.priceList === 'detal' ? 'Detal' : 'Distribuidor'}
                  </div>
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-ink-soft">{dateTime(s.createdAt)}</td>
                <td className="px-4 py-3">{customers.data?.find(c => c.id === s.customerId)?.name ?? <span className="text-ink-soft">Consumidor final</span>}</td>
                <td className="px-4 py-3">{branchName[s.branch]}</td>
                <td className="px-4 py-3 text-xs">{s.payments.map(p => methodName(p.methodId)).join(' + ')}</td>
                <td className="px-4 py-3 text-right font-extrabold tabular">
                  {money(s.total)}
                  {s.creditNotes.length > 0 && <div className="text-xs font-semibold text-bad">−{money(s.creditNotes.reduce((a, c) => a + c.amount, 0))}</div>}
                </td>
                <td className="px-4 py-3">
                  {s.status === 'anulada' ? (
                    <Badge tone="bad">Anulada</Badge>
                  ) : s.status === 'devolucion_parcial' ? (
                    <Badge tone="warn">Devolución parcial</Badge>
                  ) : s.dianStatus === 'no_aplica' ? (
                    <Badge tone="gray">No se envía</Badge>
                  ) : s.dianStatus === 'aceptada' ? (
                    <Badge tone="ok">Aceptada</Badge>
                  ) : (
                    <Badge tone="warn">Pendiente</Badge>
                  )}
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant="ghost" icon={<Eye className="size-4" />} onClick={() => setView(s)} />
                    <Button size="sm" variant="ghost" icon={<Undo2 className="size-4" />} disabled={s.status === 'anulada'} onClick={() => setRet(s)} className="whitespace-nowrap">
                      Devolver
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <Modal open={!!view} onClose={() => setView(null)} title={view?.number ?? ''} size="md">
        {view && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-muted p-3">
              <Ticket sale={view} customer={customers.data?.find(c => c.id === view.customerId)} />
            </div>
            {view.creditNotes.map(c => (
              <div key={c.id} className="rounded-2xl border border-bad/30 bg-bad-soft p-3 text-sm">
                <div className="font-bold text-bad">
                  Nota crédito {c.number} · {money(c.amount)}
                </div>
                <div className="text-ink-soft">
                  {dateTime(c.createdAt)} · {c.reason} · autorizó {staticData.users.find(u => u.id === c.approvedBy)?.name}
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>
      {ret && <ReturnFlow sale={ret} onClose={() => setRet(null)} />}
    </>
  )
}

/** One button for the whole process: credit note, stock back, cash reversed, audit entry. */
function ReturnFlow({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const { user } = useCurrentUser()
  const alreadyReturned = (variantId: string) =>
    sale.creditNotes
      .flatMap(c => c.lines)
      .filter(l => l.variantId === variantId)
      .reduce((a, l) => a + l.qty, 0)
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(sale.lines.map(l => [l.variantId, l.qty - alreadyReturned(l.variantId)])))
  const [reason, setReason] = useState('')
  const [pin, setPin] = useState(false)
  const action = useAction(api.returnSale, [qk.sales, qk.products, qk.audit, qk.receivables])
  const amount = sale.lines.reduce((a, l) => a + l.unitPrice * (qty[l.variantId] ?? 0), 0)

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={`Anular o devolver · ${sale.number}`}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button variant="danger" disabled={amount <= 0 || reason.trim().length < 4} loading={action.isPending} onClick={() => setPin(true)}>
              Generar nota crédito por {money(amount)}
            </Button>
          </>
        }
      >
        <p className="mb-4 text-sm text-ink-soft">
          Una factura electrónica no se puede borrar: se emite una nota crédito a la DIAN. El sistema la hace por ti, devuelve los productos al inventario y reversa la caja. Elige cuánto se devuelve
          de cada producto (todo = anulación total).
        </p>
        <div className="space-y-2">
          {sale.lines.map(l => {
            const max = l.qty - alreadyReturned(l.variantId)
            return (
              <div key={l.variantId} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold">{l.name}</div>
                  <div className="text-xs text-ink-soft">
                    Vendidos {l.qty} · {money(l.unitPrice)} c/u
                  </div>
                </div>
                <input
                  type="number"
                  min={0}
                  max={max}
                  value={qty[l.variantId] ?? 0}
                  onChange={e => setQty(q => ({ ...q, [l.variantId]: Math.min(max, Math.max(0, Number(e.target.value) || 0)) }))}
                  className="w-20 rounded-lg border border-line px-2 py-1 text-center font-bold tabular"
                />
              </div>
            )
          })}
        </div>
        <div className="mt-4">
          <Input label="Motivo" placeholder="Ej: producto defectuoso, error de digitación…" value={reason} onChange={e => setReason(e.target.value)} />
        </div>
      </Modal>
      <PinDialog
        open={pin}
        onClose={() => setPin(false)}
        action={`Nota crédito de ${money(amount)} sobre ${sale.number}`}
        onApproved={async ownerId => {
          setPin(false)
          const nc = await action.mutateAsync({
            saleId: sale.id,
            lines: Object.entries(qty)
              .filter(([, n]) => n > 0)
              .map(([variantId, n]) => ({ variantId, qty: n })),
            reason,
            approvedBy: ownerId,
            userId: user!.id,
          })
          toast.success(`Nota crédito ${nc} aceptada por la DIAN. Inventario y caja actualizados.`)
          onClose()
        }}
      />
    </>
  )
}
