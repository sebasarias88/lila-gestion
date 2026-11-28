import { useState } from 'react'
import toast from 'react-hot-toast'
import { CheckCheck, EyeOff, HandCoins, Lock, Receipt, Send } from 'lucide-react'
import { api, staticData } from '@/lib/mock/db'
import { qk, useAction, useCashSessions, useCashSummary } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { branchName, dateTime, money } from '@/lib/format'
import { Badge, Button, Card, Input, Modal, MoneyInput, PageHeader, Select, Skeleton, SkeletonRows, Table } from '@/components/ui'

const methodName = (id: string) => staticData.paymentMethods.find(m => m.id === id)?.name ?? id
const userName = (id: string | null) => staticData.users.find(u => u.id === id)?.name ?? '—'

export function CashPage() {
  const { branch, isOwner } = useCurrentUser()
  const sessions = useCashSessions()
  const open = sessions.data?.find(s => s.branch === branch && !s.closedAt)
  const summary = useCashSummary(open?.id)
  const [closing, setClosing] = useState(false)
  const [collecting, setCollecting] = useState(false)
  const verify = useAction((ids: string[]) => api.verifyCollections(ids, 'u-diana'), [qk.cashSummary(open?.id ?? ''), qk.audit])
  const history = (sessions.data ?? []).filter(s => s.closedAt && (isOwner || s.branch === branch))

  return (
    <>
      <PageHeader
        title={`Caja ${branchName[branch]}`}
        subtitle="Todo lo que entró y salió en el turno, separado por medio de pago. El cierre es ciego: quien cierra cuenta el efectivo sin ver cuánto debería haber."
        actions={
          <>
            <Button variant="secondary" icon={<HandCoins className="size-4" />} onClick={() => setCollecting(true)} disabled={!open}>
              Registrar recaudo de crédito
            </Button>
            <Button icon={<Lock className="size-4" />} onClick={() => setClosing(true)} disabled={!open}>
              Cerrar caja
            </Button>
          </>
        }
      />
      {!summary.data ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="p-5">
            <div className="text-xs font-bold uppercase text-ink-soft">Turno abierto</div>
            <div className="mt-1 font-bold">
              {userName(summary.data.session.openedBy)} · {dateTime(summary.data.session.openedAt)}
            </div>
            <div className="mt-4 text-xs font-bold uppercase text-ink-soft">Ventas del turno</div>
            <div className="text-3xl font-black tabular">{money(summary.data.salesTotal)}</div>
            <div className="text-sm text-ink-soft">{summary.data.salesCount} ventas</div>
            <ul className="mt-4 space-y-1.5 text-sm">
              {summary.data.byMethod.map(m => (
                <li key={m.methodId} className="flex justify-between">
                  <span>{methodName(m.methodId)}</span>
                  <span className="font-bold tabular">{money(m.total)}</span>
                </li>
              ))}
            </ul>
            {isOwner && (
              <div className="mt-4 rounded-xl bg-lila-50 p-3 text-sm">
                <div className="flex justify-between">
                  <span>Base de apertura</span>
                  <span className="tabular">{money(summary.data.session.openingCash)}</span>
                </div>
                <div className="flex justify-between font-bold">
                  <span>Efectivo esperado</span>
                  <span className="tabular">{money(summary.data.expectedCash)}</span>
                </div>
                <div className="mt-1 text-xs text-ink-soft">Solo la dueña ve este valor.</div>
              </div>
            )}
          </Card>

          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <div className="font-extrabold">Abonos de fiados</div>
              <Badge tone="lila">{summary.data.abonos.length}</Badge>
            </div>
            {summary.data.abonos.length === 0 ? (
              <p className="text-sm text-ink-soft">Sin abonos en este turno.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {summary.data.abonos.map(a => (
                  <li key={a.id} className="flex justify-between gap-2">
                    <span>
                      {a.customer} <span className="text-xs text-ink-soft">· {methodName(a.methodId ?? '')}</span>
                    </span>
                    <span className="font-bold tabular">{money(a.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-6 mb-3 flex items-center justify-between">
              <div className="font-extrabold">Gastos pagados con la caja</div>
              <span className="font-bold text-bad tabular">−{money(summary.data.cashExpensesTotal)}</span>
            </div>
            <ul className="space-y-1 text-sm">
              {summary.data.cashExpenses.map(e => (
                <li key={e.id} className="flex justify-between">
                  <span>{e.description}</span>
                  <span className="tabular">{money(e.amount)}</span>
                </li>
              ))}
            </ul>
            <div className="mt-6 mb-2 font-extrabold">Cajón abierto sin venta</div>
            {summary.data.drawerOpenings.length === 0 ? (
              <p className="text-sm text-ink-soft">Ninguna vez.</p>
            ) : (
              summary.data.drawerOpenings.map(d => (
                <div key={d.id} className="text-sm">
                  <Badge tone="warn">{dateTime(d.at)}</Badge> {userName(d.userId)}: {d.reason}
                </div>
              ))
            )}
          </Card>

          <Card className="p-5">
            <div className="mb-1 flex items-center justify-between">
              <div className="font-extrabold">Recaudos de crédito recibidos</div>
              <span className="font-bold tabular">{money(summary.data.collectionsTotal)}</span>
            </div>
            <p className="mb-3 text-xs text-ink-soft">
              Cuotas que la gente viene a pagar de su crédito. No es una venta (nunca queda doble): es plata que se le entrega a la entidad y se cruza con su reporte.
            </p>
            <ul className="space-y-2 text-sm">
              {summary.data.collections.map(c => (
                <li key={c.id} className="flex items-center justify-between gap-2">
                  <span>
                    {c.customerName} <span className="text-xs text-ink-soft">· {c.entity}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="font-bold tabular">{money(c.amount)}</span>
                    {c.verified ? <Badge tone="ok">Entregado</Badge> : <Badge tone="warn">Por entregar</Badge>}
                  </span>
                </li>
              ))}
            </ul>
            {isOwner && summary.data.collections.some(c => !c.verified) && (
              <Button
                size="sm"
                variant="secondary"
                className="mt-3"
                icon={<CheckCheck className="size-4" />}
                loading={verify.isPending}
                onClick={async () => {
                  await verify.mutateAsync(summary.data!.collections.filter(c => !c.verified).map(c => c.id))
                  toast.success('Recaudos cruzados con el reporte y entregados a la entidad')
                }}
              >
                Cruzar y marcar entregados
              </Button>
            )}
          </Card>
        </div>
      )}

      <h2 className="mt-8 mb-3 text-lg font-extrabold">Cierres anteriores</h2>
      <Card>
        {sessions.isLoading ? (
          <SkeletonRows rows={3} />
        ) : (
          <Table head={['Sede', 'Cerró', 'Fecha', 'Contado', isOwner ? 'Esperado' : '', 'Diferencia']}>
            {history.map(s => (
              <tr key={s.id}>
                <td className="px-4 py-3">{branchName[s.branch]}</td>
                <td className="px-4 py-3">{userName(s.closedBy)}</td>
                <td className="px-4 py-3 text-ink-soft">{dateTime(s.closedAt!)}</td>
                <td className="px-4 py-3 text-right tabular">{money(s.countedCash ?? 0)}</td>
                <td className="px-4 py-3 text-right tabular">{isOwner ? money(s.expectedCash ?? 0) : ''}</td>
                <td className="px-4 py-3 text-right">
                  {s.difference === 0 ? (
                    <Badge tone="ok">Cuadrada</Badge>
                  ) : (
                    <Badge tone="bad">
                      {(s.difference ?? 0) > 0 ? 'Sobran' : 'Faltan'} {money(Math.abs(s.difference ?? 0))}
                    </Badge>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {closing && open && <CloseCash sessionId={open.id} onClose={() => setClosing(false)} />}
      {collecting && <CollectionModal onClose={() => setCollecting(false)} />}
    </>
  )
}

const bills = [100000, 50000, 20000, 10000, 5000, 2000, 1000]

/** Blind count by denomination; the difference only appears after confirming. */
function CloseCash({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const { user } = useCurrentUser()
  const [count, setCount] = useState<Record<number, number>>({})
  const [coins, setCoins] = useState(0)
  const close = useAction(api.closeCash, [qk.cashSessions, qk.audit])
  const counted = bills.reduce((a, b) => a + b * (count[b] ?? 0), 0) + coins
  const result = close.data
  return (
    <Modal
      open
      onClose={onClose}
      title={result ? 'Caja cerrada' : 'Cierre de caja'}
      size="md"
      footer={
        result ? (
          <Button onClick={onClose}>Listo</Button>
        ) : (
          <Button loading={close.isPending} disabled={!counted} onClick={() => close.mutate({ sessionId, counted, userId: user!.id })}>
            Cerrar con {money(counted)}
          </Button>
        )
      }
    >
      {result ? (
        <div className="space-y-4 text-center">
          <div className={`rounded-2xl p-6 ${result.difference === 0 ? 'bg-ok-soft text-ok' : 'bg-bad-soft text-bad'}`}>
            <div className="text-sm font-bold">{result.difference === 0 ? 'La caja cuadró' : (result.difference ?? 0) > 0 ? 'Sobrante' : 'Faltante'}</div>
            <div className="text-4xl font-black tabular">{money(Math.abs(result.difference ?? 0))}</div>
          </div>
          <p className="flex items-center justify-center gap-2 text-sm text-ink-soft">
            <Send className="size-4" /> Resumen del día enviado a la dueña por Telegram.
          </p>
        </div>
      ) : (
        <>
          <div className="mb-4 flex items-start gap-2 rounded-xl bg-lila-50 p-3 text-sm">
            <EyeOff className="mt-0.5 size-4 shrink-0 text-lila-600" />
            Cuenta el efectivo por denominación. No verás el valor esperado hasta confirmar.
          </div>
          <div className="grid grid-cols-2 gap-2">
            {bills.map(b => (
              <label key={b} className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2">
                <span className="font-bold tabular">{money(b)}</span>
                <input
                  inputMode="numeric"
                  value={count[b] ?? ''}
                  placeholder="0"
                  onChange={e => setCount(c => ({ ...c, [b]: Number(e.target.value.replace(/\D/g, '')) || 0 }))}
                  className="w-16 rounded-lg border border-line px-2 py-1 text-center font-bold"
                />
              </label>
            ))}
            <div className="col-span-2">
              <MoneyInput label="Monedas" value={coins} onChange={setCoins} />
            </div>
          </div>
          <div className="mt-4 flex justify-between rounded-xl bg-muted p-3 font-extrabold">
            <span>Total contado</span>
            <span className="tabular">{money(counted)}</span>
          </div>
        </>
      )}
    </Modal>
  )
}

function CollectionModal({ onClose }: { onClose: () => void }) {
  const { user, branch } = useCurrentUser()
  const [entity, setEntity] = useState('Sistecrédito')
  const [name, setName] = useState('')
  const [doc, setDoc] = useState('')
  const [amount, setAmount] = useState(0)
  const create = useAction(api.createCollection, [qk.collections, qk.audit, ['cash']])
  return (
    <Modal
      open
      onClose={onClose}
      title="Recaudo de crédito"
      size="sm"
      footer={
        <Button
          icon={<Receipt className="size-4" />}
          disabled={!name || !doc || !amount}
          loading={create.isPending}
          onClick={async () => {
            await create.mutateAsync({ entity, customerName: name, customerDoc: doc, amount, branch, userId: user!.id })
            toast.success('Recaudo registrado. No cuenta como venta; aparece en el cierre para entregarlo.')
            onClose()
          }}
        >
          Registrar
        </Button>
      }
    >
      <div className="space-y-3">
        <Select
          label="Entidad"
          value={entity}
          onChange={setEntity}
          options={[
            { value: 'Sistecrédito', label: 'Sistecrédito' },
            { value: 'Addi', label: 'Addi' },
          ]}
        />
        <Input label="Nombre de quien paga" value={name} onChange={e => setName(e.target.value)} autoFocus />
        <Input label="Cédula" inputMode="numeric" value={doc} onChange={e => setDoc(e.target.value.replace(/\D/g, ''))} />
        <MoneyInput label="Valor recibido" value={amount} onChange={setAmount} />
      </div>
    </Modal>
  )
}
