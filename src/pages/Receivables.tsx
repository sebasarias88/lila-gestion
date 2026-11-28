import { useState } from 'react'
import toast from 'react-hot-toast'
import { CalendarClock, CheckCircle2 } from 'lucide-react'
import { api, staticData } from '@/lib/mock/db'
import { qk, useAction, useReceivables } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { dateOnly, daysFromNow, money } from '@/lib/format'
import { Badge, Button, Card, Empty, PageHeader, Segmented, SkeletonRows, Stat, Table } from '@/components/ui'

const methodName = (id: string) => staticData.paymentMethods.find(m => m.id === id)?.name ?? id

export function ReceivablesPage() {
  const { user } = useCurrentUser()
  const receivables = useReceivables()
  const [tab, setTab] = useState<'pendiente' | 'recibido'>('pendiente')
  const [selected, setSelected] = useState<string[]>([])
  const mark = useAction((ids: string[]) => api.markReceived(ids, user!.id), [qk.receivables, qk.expenses, qk.audit])

  const all = receivables.data ?? []
  const pending = all.filter(r => r.status === 'pendiente')
  const sum = (methodId: string) => pending.filter(r => r.methodId === methodId).reduce((a, r) => a + r.net, 0)
  const week = pending.filter(r => daysFromNow(r.dueDate) <= 7).reduce((a, r) => a + r.net, 0)
  const commissions = all.reduce((a, r) => a + r.commission + r.commissionTax, 0)
  const rows = all.filter(r => r.status === tab)
  const selectedNet = rows.filter(r => selected.includes(r.id)).reduce((a, r) => a + r.net, 0)

  return (
    <>
      <PageHeader
        title="Addi y Sistecrédito por cobrar"
        subtitle="Cada venta con Addi o Sistecrédito queda aquí con lo que te van a consignar y cuándo. Al recibir la consignación, la comisión se registra sola como gasto."
      />
      <div className="mb-4 stat-grid grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <Stat label="Addi te debe" value={money(sum('addi'))} hint="Paga 1 mes exacto después de cada venta" />
        <Stat label="Sistecrédito te debe" value={money(sum('sistecredito'))} hint="Paga a ~45 días" />
        <Stat label="Entra en los próximos 7 días" value={money(week)} tone="ok" />
        <Stat label="Comisiones del periodo" value={money(commissions)} hint="Addi 6,5% + IVA · Sistecrédito 3,5%" tone="bad" />
      </div>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
          <Segmented
            value={tab}
            onChange={v => {
              setTab(v)
              setSelected([])
            }}
            options={[
              { value: 'pendiente', label: 'Por recibir' },
              { value: 'recibido', label: 'Recibidos' },
            ]}
          />
          {tab === 'pendiente' && (
            <Button
              icon={<CheckCircle2 className="size-4" />}
              disabled={!selected.length}
              loading={mark.isPending}
              onClick={async () => {
                await mark.mutateAsync(selected)
                toast.success(`Consignación de ${money(selectedNet)} conciliada. Comisiones registradas como gasto.`)
                setSelected([])
              }}
            >
              Marcar consignación recibida {selected.length ? `· ${money(selectedNet)}` : ''}
            </Button>
          )}
        </div>
        {receivables.isLoading ? (
          <SkeletonRows rows={6} />
        ) : rows.length === 0 ? (
          <Empty icon={<CalendarClock className="size-6" />} title="Nada por aquí" />
        ) : (
          <Table head={['', 'Venta', 'Entidad', 'Fecha de pago', 'Venta bruta', 'Comisión', 'IVA comisión', 'Te consignan']}>
            {rows.map(r => {
              const d = daysFromNow(r.dueDate)
              return (
                <tr key={r.id} className="hover:bg-lila-50/50">
                  <td className="px-4 py-3">
                    {tab === 'pendiente' && (
                      <input
                        type="checkbox"
                        className="size-4 accent-lila-600"
                        checked={selected.includes(r.id)}
                        onChange={e => setSelected(s => (e.target.checked ? [...s, r.id] : s.filter(x => x !== r.id)))}
                      />
                    )}
                  </td>
                  <td className="px-4 py-3 font-bold">{r.saleNumber}</td>
                  <td className="px-4 py-3">{methodName(r.methodId)}</td>
                  <td className="px-4 py-3">
                    {dateOnly(r.dueDate)}{' '}
                    {r.status === 'pendiente' && (d < 0 ? <Badge tone="bad">Atrasado {-d} días</Badge> : d <= 7 ? <Badge tone="ok">En {d} días</Badge> : <Badge>En {d} días</Badge>)}
                  </td>
                  <td className="px-4 py-3 text-right tabular">{money(r.gross)}</td>
                  <td className="px-4 py-3 text-right text-bad tabular">−{money(r.commission)}</td>
                  <td className="px-4 py-3 text-right text-bad tabular">{r.commissionTax ? `−${money(r.commissionTax)}` : '—'}</td>
                  <td className="px-4 py-3 text-right font-extrabold tabular">{money(r.net)}</td>
                </tr>
              )
            })}
          </Table>
        )}
      </Card>
    </>
  )
}
