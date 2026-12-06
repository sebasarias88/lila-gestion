import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { ArrowRightLeft, CheckCircle2, Scale } from 'lucide-react'
import { api, staticData } from '@/lib/backend'
import { moneyKeys, useAction, useCollections, useReceivables, useSettlements } from '@/lib/queries'
import { dateOnly, dateTime, daysFromNow, money } from '@/lib/format'
import { Badge, Button, Card, Empty, Modal, PageHeader, Segmented, Select, SkeletonRows, Stat, Table } from '@/components/ui'
import type { Receivable, ThirdPartyCollection } from '@/lib/types'
import { accountName, accountOptions } from './Suppliers'

const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/**
 * Addi, Sistecrédito and the like. Two things run at the same time with each entity:
 * - sales paid with it: the entity owes Lila (minus its commission);
 * - instalments people pay at the register ("recaudos"): Lila owes that money to the entity.
 * Crossing both says who pays whom and how much, until both sides are at zero ("paz y salvo").
 */
export function ReceivablesPage() {
  const entities = staticData.paymentMethods.filter(m => m.kind === 'entidad')
  const [entityId, setEntityId] = useState(entities.find(e => e.id === 'sistecredito')?.id ?? entities[0]?.id ?? '')
  const receivables = useReceivables()
  const collections = useCollections()
  const settlements = useSettlements()
  const [crossing, setCrossing] = useState(false)
  const entity = entities.find(e => e.id === entityId)

  const data = useMemo(() => {
    const recs = (receivables.data ?? []).filter(r => r.methodId === entityId && r.status === 'pendiente').sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    const cols = (collections.data ?? []).filter(c => entity && norm(c.entity) === norm(entity.name) && !c.verified)
    const owesLila = recs.reduce((a, r) => a + r.net, 0)
    const lilaOwes = cols.reduce((a, c) => a + c.amount, 0)
    return { recs, cols, owesLila, lilaOwes, net: owesLila - lilaOwes }
  }, [receivables.data, collections.data, entityId, entity])

  const loading = receivables.isLoading || collections.isLoading
  const history = (settlements.data ?? []).filter(s => s.methodId === entityId)
  const peace = !loading && !data.recs.length && !data.cols.length

  return (
    <>
      <PageHeader
        title="Addi, Sistecrédito y otras entidades"
        subtitle="Lo que la entidad le debe a Lila por las ventas, lo que Lila le debe por los recaudos recibidos en caja, y el cruce entre los dos hasta quedar a paz y salvo."
        actions={
          <Button icon={<ArrowRightLeft className="size-4" />} disabled={loading || peace} onClick={() => setCrossing(true)}>
            Hacer cruce
          </Button>
        }
      />
      <Segmented className="mb-4" value={entityId} onChange={setEntityId} options={entities.map(e => ({ value: e.id, label: e.name }))} />
      <div className="mb-4 stat-grid grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <Stat label={`${entity?.name} le debe a Lila`} value={loading ? '—' : money(data.owesLila)} hint={`${data.recs.length} ventas, ya sin comisión`} tone="ok" />
        <Stat label={`Lila le debe a ${entity?.name}`} value={loading ? '—' : money(data.lilaOwes)} hint={`${data.cols.length} recaudos recibidos en caja`} tone={data.lilaOwes ? 'warn' : undefined} />
        <Stat
          label="Resultado del cruce"
          value={loading ? '—' : peace ? 'A paz y salvo' : data.net >= 0 ? `Les consignan ${money(data.net)}` : `Consignar ${money(-data.net)}`}
          tone={peace ? 'ok' : data.net >= 0 ? 'ok' : 'bad'}
          hint={peace ? 'No hay nada pendiente' : data.net >= 0 ? `${entity?.name} le paga a Lila la diferencia` : `Lila le paga a ${entity?.name} la diferencia`}
        />
        <Stat label="Comisión" value={`${entity?.commissionPct ?? 0}%${entity?.commissionPlusTax ? ' + IVA' : ''}`} hint={`Paga a ${entity?.payoutDays ?? 0} días`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="border-b border-line p-4 font-extrabold">Ventas por cobrar</div>
          {loading ? (
            <SkeletonRows rows={4} />
          ) : !data.recs.length ? (
            <Empty icon={<CheckCircle2 className="size-6" />} title="Nada por cobrar" />
          ) : (
            <Table head={['Venta', 'Paga', 'Bruto', 'Comisión', 'Neto']}>
              {data.recs.map(r => {
                const d = daysFromNow(r.dueDate)
                return (
                  <tr key={r.id}>
                    <td className="px-4 py-2 font-bold">{r.saleNumber}</td>
                    <td className="px-4 py-2">{d < 0 ? <Badge tone="bad">Atrasado {-d} días</Badge> : <span className="text-ink-soft">{dateOnly(r.dueDate)}</span>}</td>
                    <td className="px-4 py-2 text-right tabular">{money(r.gross)}</td>
                    <td className="px-4 py-2 text-right text-bad tabular">−{money(r.commission + r.commissionTax)}</td>
                    <td className="px-4 py-2 text-right font-bold tabular">{money(r.net)}</td>
                  </tr>
                )
              })}
            </Table>
          )}
        </Card>
        <Card>
          <div className="border-b border-line p-4 font-extrabold">Recaudos por entregar</div>
          {loading ? (
            <SkeletonRows rows={4} />
          ) : !data.cols.length ? (
            <Empty icon={<CheckCircle2 className="size-6" />} title="Nada por entregar" />
          ) : (
            <Table head={['Fecha', 'Cliente', 'Sede', 'Valor']}>
              {data.cols.map(c => (
                <tr key={c.id}>
                  <td className="px-4 py-2 text-ink-soft">{dateTime(c.at)}</td>
                  <td className="px-4 py-2">
                    {c.customerName}
                    <div className="text-xs text-ink-soft">CC {c.customerDoc}</div>
                  </td>
                  <td className="px-4 py-2 capitalize">{c.branch}</td>
                  <td className="px-4 py-2 text-right font-bold tabular">{money(c.amount)}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>
      <h2 className="mt-8 mb-3 text-lg font-extrabold">Cruces hechos</h2>
      <Card>
        {settlements.isLoading ? (
          <SkeletonRows rows={3} />
        ) : !history.length ? (
          <Empty icon={<Scale className="size-6" />} title="Sin cruces todavía" />
        ) : (
          <Table head={['Cruce', 'Fecha', 'Ventas (neto)', 'Comisiones', 'Recaudos', 'Resultado', 'Cuenta']}>
            {history.map(s => (
              <tr key={s.id}>
                <td className="px-4 py-2 font-bold">{s.number}</td>
                <td className="px-4 py-2 text-ink-soft">{dateTime(s.at)}</td>
                <td className="px-4 py-2 text-right tabular">{money(s.receivablesNet)}</td>
                <td className="px-4 py-2 text-right text-bad tabular">{money(s.commissions)}</td>
                <td className="px-4 py-2 text-right tabular">{money(s.collectionsTotal)}</td>
                <td className="px-4 py-2 text-right">{s.net >= 0 ? <Badge tone="ok">Recibido {money(s.net)}</Badge> : <Badge tone="warn">Pagado {money(-s.net)}</Badge>}</td>
                <td className="px-4 py-2">{accountName(s.accountId)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {crossing && entity && <CrossModal entityId={entity.id} entityName={entity.name} recs={data.recs} cols={data.cols} defaultAccount={entity.accountId} onClose={() => setCrossing(false)} />}
    </>
  )
}

function CrossModal({
  entityId,
  entityName,
  recs,
  cols,
  defaultAccount,
  onClose,
}: {
  entityId: string
  entityName: string
  recs: Receivable[]
  cols: ThirdPartyCollection[]
  defaultAccount: string | null
  onClose: () => void
}) {
  const [recIds, setRecIds] = useState(recs.filter(r => daysFromNow(r.dueDate) <= 0).map(r => r.id))
  const [colIds, setColIds] = useState(cols.map(c => c.id))
  const [accountId, setAccountId] = useState<string | null>(defaultAccount)
  const settle = useAction(api.settle, moneyKeys)
  const owes = recs.filter(r => recIds.includes(r.id)).reduce((a, r) => a + r.net, 0)
  const col = cols.filter(c => colIds.includes(c.id)).reduce((a, c) => a + c.amount, 0)
  const net = owes - col
  const toggle = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter(x => x !== id) : [...list, id])
  return (
    <Modal
      open
      onClose={onClose}
      title={`Cruce con ${entityName}`}
      size="lg"
      footer={
        <Button
          loading={settle.isPending}
          disabled={(!recIds.length && !colIds.length) || !accountId}
          onClick={async () => {
            try {
              const s = await settle.mutateAsync({ methodId: entityId, receivableIds: recIds, collectionIds: colIds, accountId: accountId! })
              toast.success(`${s.number} registrado`)
              onClose()
            } catch (e) {
              toast.error((e as Error).message)
            }
          }}
        >
          {net >= 0 ? `Registrar: ${entityName} consignó ${money(net)}` : `Registrar: Lila consignó ${money(-net)}`}
        </Button>
      }
    >
      <p className="mb-3 text-sm text-ink-soft">Marca lo que aparece en el reporte o extracto de {entityName}. Por defecto van las ventas que ya debían pagarse y todos los recaudos.</p>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <div className="mb-1 text-xs font-bold uppercase text-ink-soft">Ventas que pagan ({money(owes)})</div>
          <div className="max-h-72 space-y-1 overflow-auto">
            {recs.map(r => (
              <label key={r.id} className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-line px-2 py-1.5 text-sm">
                <span className="flex items-center gap-2">
                  <input type="checkbox" checked={recIds.includes(r.id)} onChange={() => toggle(recIds, setRecIds, r.id)} className="accent-lila-600" />
                  {r.saleNumber} <span className="text-xs text-ink-soft">{dateOnly(r.dueDate)}</span>
                </span>
                <span className="tabular">{money(r.net)}</span>
              </label>
            ))}
            {!recs.length && <p className="text-sm text-ink-soft">Ninguna.</p>}
          </div>
        </div>
        <div>
          <div className="mb-1 text-xs font-bold uppercase text-ink-soft">Recaudos que se descuentan ({money(col)})</div>
          <div className="max-h-72 space-y-1 overflow-auto">
            {cols.map(c => (
              <label key={c.id} className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-line px-2 py-1.5 text-sm">
                <span className="flex items-center gap-2">
                  <input type="checkbox" checked={colIds.includes(c.id)} onChange={() => toggle(colIds, setColIds, c.id)} className="accent-lila-600" />
                  {c.customerName}
                </span>
                <span className="tabular">{money(c.amount)}</span>
              </label>
            ))}
            {!cols.length && <p className="text-sm text-ink-soft">Ninguno.</p>}
          </div>
        </div>
      </div>
      <div className={`mt-4 rounded-xl p-3 text-center font-extrabold ${net >= 0 ? 'bg-ok-soft text-ok' : 'bg-warn-soft text-warn'}`}>
        {money(owes)} − {money(col)} = {net >= 0 ? `${entityName} le consigna a Lila ${money(net)}` : `Lila le consigna a ${entityName} ${money(-net)}`}
      </div>
      <Select
        className="mt-4"
        label={net >= 0 ? '¿A qué cuenta llegó la consignación?' : '¿De qué cuenta salió el pago?'}
        value={accountId}
        onChange={setAccountId}
        options={accountOptions(a => a.type !== 'tarjeta')}
      />
    </Modal>
  )
}
