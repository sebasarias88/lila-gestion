import { useState } from 'react'
import toast from 'react-hot-toast'
import { Link } from '@tanstack/react-router'
import { Calculator, HandCoins, Lock, Printer, Receipt, Send, Wallet } from 'lucide-react'
import { api, staticData } from '@/lib/backend'
import { qk, moneyKeys, useAction, useCashSessions, useCashSummary } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { branchName, dateTime, money } from '@/lib/format'
import { printPage } from '@/lib/external'
import type { CashSession, CashSummaryData } from '@/lib/types'
import { PinDialog } from '@/components/PinDialog'
import { Badge, Button, Card, Input, Modal, MoneyInput, PageHeader, Segmented, Select, Skeleton, SkeletonRows, Table } from '@/components/ui'
import { accountName, accountOptions } from './Suppliers'

const methodName = (id: string) => staticData.paymentMethods.find(m => m.id === id)?.name ?? id
const userName = (id: string | null) => staticData.users.find(u => u.id === id)?.name ?? '—'

export function CashPage() {
  const { branch, user } = useCurrentUser()
  const canSeeAll = user?.role !== 'seller'
  const sessions = useCashSessions()
  const open = sessions.data?.find(s => s.branch === branch && !s.closedAt)
  const summary = useCashSummary(open?.id)
  const [closing, setClosing] = useState(false)
  const [collecting, setCollecting] = useState(false)
  const [withdrawing, setWithdrawing] = useState(false)
  const [detail, setDetail] = useState<CashSession | null>(null)
  const [editingBase, setEditingBase] = useState(false)
  const history = (sessions.data ?? []).filter(s => s.closedAt && (canSeeAll || s.branch === branch))
  const d = summary.data

  return (
    <>
      <PageHeader
        title={`Caja ${branchName[branch]}`}
        subtitle="Todo lo que entró y salió del cajón en el turno, y cuánto efectivo debería haber al cerrar."
        actions={
          <>
            <Button variant="secondary" icon={<Receipt className="size-4" />} onClick={() => setCollecting(true)} disabled={!open}>
              Recaudo de crédito
            </Button>
            <Button variant="secondary" icon={<HandCoins className="size-4" />} onClick={() => setWithdrawing(true)} disabled={!open}>
              Sacar dinero
            </Button>
            <Button icon={<Lock className="size-4" />} onClick={() => setClosing(true)} disabled={!open}>
              Cerrar caja
            </Button>
          </>
        }
      />
      {!d ? (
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
              {userName(d.session.openedBy)} · {dateTime(d.session.openedAt)}
            </div>
            <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-line p-3">
              <div>
                <div className="text-xs font-bold uppercase text-ink-soft">Base con la que abrió</div>
                <div className="text-lg font-black tabular">{money(d.session.openingCash)}</div>
              </div>
              {user?.role !== 'accountant' && (
                <Button size="sm" variant="secondary" onClick={() => setEditingBase(true)}>
                  Corregir base
                </Button>
              )}
            </div>
            <div className="mt-4 text-xs font-bold uppercase text-ink-soft">Ventas del turno</div>
            <div className="text-3xl font-black tabular">{money(d.salesTotal)}</div>
            <div className="text-sm text-ink-soft">{d.salesCount} ventas</div>
            <ul className="mt-4 space-y-1.5 text-sm">
              {d.byMethod.map(m => (
                <li key={m.methodId} className="flex justify-between">
                  <span>{methodName(m.methodId)}</span>
                  <span className="font-bold tabular">{money(m.total)}</span>
                </li>
              ))}
            </ul>
            <div className="mt-4 rounded-xl bg-lila-50 p-3 text-sm">
              <CashBreakdown s={d} opening={d.session.openingCash} />
            </div>
          </Card>

          {editingBase && <OpeningCashModal session={d.session} onClose={() => setEditingBase(false)} />}
          <Card className="p-5">
            <Section title="Abonos de créditos" total={d.abonosTotal}>
              {d.abonos.map(a => (
                <Item key={a.id} left={`${a.customer} · ${methodName(a.methodId ?? '')}`} right={money(a.amount)} />
              ))}
            </Section>
            <Section title="Gastos y pagos con la caja" total={-d.cashExpensesTotal}>
              {d.cashExpenses.map(e => (
                <Item key={e.id} left={e.description} right={money(e.amount)} />
              ))}
              {d.supplierPayments.map(p => (
                <Item key={p.id} left={`Pago a proveedor ${p.number}`} right={money(p.amount)} />
              ))}
            </Section>
            <Section title="Devoluciones" total={-d.cashRefunds}>
              {d.returns.map(r => (
                <Item key={r.id} left={`${r.number} de ${r.saleNumber} · ${r.refund?.map(x => (x.method === 'efectivo' ? 'efectivo' : x.method)).join(', ') ?? ''}`} right={money(r.amount)} />
              ))}
            </Section>
            <Section title="Retiros y traslados" total={d.contributions - d.withdrawals}>
              {d.moves.map(m => (
                <Item key={m.id} left={`${m.note || m.kind} · ${userName(m.userId)}`} right={`${m.to === `caja-${d.session.branch}` ? '+' : '−'}${money(m.amount)}`} />
              ))}
            </Section>
            <div className="mt-5 mb-2 font-extrabold">Cajón abierto sin venta</div>
            {d.drawer.length === 0 ? (
              <p className="text-sm text-ink-soft">Ninguna vez.</p>
            ) : (
              d.drawer.map(x => (
                <div key={x.id} className="text-sm">
                  <Badge tone="warn">{dateTime(x.at)}</Badge> {userName(x.userId)}: {x.reason}
                </div>
              ))
            )}
          </Card>

          <Card className="p-5">
            <div className="mb-1 flex items-center justify-between">
              <div className="font-extrabold">Recaudos de crédito recibidos</div>
              <span className="font-bold tabular">{money(d.collectionsTotal)}</span>
            </div>
            <p className="mb-3 text-xs text-ink-soft">
              Cuotas que la gente viene a pagar de su crédito con Sistecrédito o Addi. No es una venta y nunca queda doble: entra a la caja y se le debe a la entidad. Se cruza en{' '}
              <Link to="/por-cobrar" className="font-bold text-lila-600 underline">
                Addi y Sistecrédito
              </Link>
              .
            </p>
            <ul className="space-y-2 text-sm">
              {d.collections.map(c => (
                <li key={c.id} className="flex items-center justify-between gap-2">
                  <span>
                    {c.customerName} <span className="text-xs text-ink-soft">· {c.entity}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="font-bold tabular">{money(c.amount)}</span>
                    {c.verified ? <Badge tone="ok">Cruzado</Badge> : <Badge tone="warn">Por cruzar</Badge>}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}

      <h2 className="mt-8 mb-3 text-lg font-extrabold">Cierres anteriores</h2>
      <Card>
        {sessions.isLoading ? (
          <SkeletonRows rows={3} />
        ) : (
          <Table head={['Sede', 'Cerró', 'Fecha', 'Ventas', 'Contado', 'Esperado', 'Retiro', 'Quedó de base', 'Diferencia']}>
            {history.map(s => (
              <tr key={s.id} className="cursor-pointer hover:bg-lila-50/40" onClick={() => setDetail(s)}>
                <td className="px-4 py-3">{branchName[s.branch]}</td>
                <td className="px-4 py-3">{userName(s.closedBy)}</td>
                <td className="px-4 py-3 text-ink-soft">{dateTime(s.closedAt!)}</td>
                <td className="px-4 py-3 text-right tabular">{s.summary ? money(s.summary.salesTotal) : '—'}</td>
                <td className="px-4 py-3 text-right tabular">{money(s.countedCash ?? 0)}</td>
                <td className="px-4 py-3 text-right tabular">{money(s.expectedCash ?? 0)}</td>
                <td className="px-4 py-3 text-right tabular">{s.closingWithdrawal ? money(s.closingWithdrawal) : '—'}</td>
                <td className="px-4 py-3 text-right tabular">{s.leftInDrawer !== undefined ? money(s.leftInDrawer) : '—'}</td>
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
      {closing && open && <CloseCash session={open} onClose={() => setClosing(false)} />}
      {collecting && <CollectionModal onClose={() => setCollecting(false)} />}
      {withdrawing && <WithdrawModal onClose={() => setWithdrawing(false)} />}
      {detail && <ClosingDetail session={detail} showExpected onClose={() => setDetail(null)} />}
    </>
  )
}

function Section({ title, total: raw, children }: { title: string; total: number; children: React.ReactNode }) {
  const total = Math.round(raw) || 0
  const items = Array.isArray(children) ? children.flat().filter(Boolean) : children ? [children] : []
  return (
    <div className="mb-5">
      <div className="mb-2 flex items-center justify-between">
        <div className="font-extrabold">{title}</div>
        <span className={`font-bold tabular ${total < 0 ? 'text-bad' : ''}`}>{total < 0 ? `−${money(-total)}` : money(total)}</span>
      </div>
      {items.length ? <ul className="space-y-1 text-sm">{children}</ul> : <p className="text-sm text-ink-soft">Nada en este turno.</p>}
    </div>
  )
}
const Item = ({ left, right }: { left: string; right: string }) => (
  <li className="flex justify-between gap-2">
    <span className="min-w-0 truncate">{left}</span>
    <span className="shrink-0 tabular">{right}</span>
  </li>
)

/** How the expected cash is built, line by line. */
function CashBreakdown({ s, opening }: { s: CashSummaryData; opening: number }) {
  const rows: [string, number][] = [
    ['Base de apertura', opening],
    ['Ventas en efectivo', s.cashSales],
    ['Abonos en efectivo', s.abonosCash],
    ['Recaudos Sistecrédito / Addi', s.collectionsTotal],
    ['Gastos y pagos', -s.cashExpensesTotal],
    ['Devoluciones en efectivo', -s.cashRefunds],
    ['Retiros y traslados', -s.withdrawals],
    ['Aportes', s.contributions],
  ]
  return (
    <div className="space-y-0.5">
      {rows
        .filter(([, v], i) => i === 0 || v)
        .map(([k, v]) => (
          <div key={k} className="flex justify-between">
            <span>{k}</span>
            <span className="tabular">{v < 0 ? `−${money(-v)}` : money(v)}</span>
          </div>
        ))}
      <div className="flex justify-between border-t border-lila-200 pt-1 font-bold">
        <span>Efectivo esperado</span>
        <span className="tabular">{money(s.expectedCash)}</span>
      </div>
    </div>
  )
}

const bills = [100000, 50000, 20000, 10000, 5000, 2000, 1000]

/**
 * Count by denomination with the expected cash in view, so whoever closes can look for a
 * difference before closing. Then the owner decides how much she takes and what stays as
 * the base for the next day.
 */
function CloseCash({ session, onClose }: { session: CashSession; onClose: () => void }) {
  const { user } = useCurrentUser()
  const isOwner = user?.role === 'owner'
  const [step, setStep] = useState<'count' | 'withdraw'>('count')
  const [count, setCount] = useState<Record<number, number>>({})
  const [coins, setCoins] = useState(0)
  const [withdrawal, setWithdrawal] = useState(0)
  const [withdrawalTo, setWithdrawalTo] = useState<string | null>(null)
  const [baseMode, setBaseMode] = useState<'left' | 'new'>('left')
  const [newBase, setNewBase] = useState(staticData.branches.find(b => b.id === session.branch)?.cashBase ?? 0)
  const [note, setNote] = useState('')
  const [pin, setPin] = useState(false)
  const close = useAction(api.closeCash, moneyKeys)
  const summary = useCashSummary(session.id)
  const expected = summary.data?.expectedCash
  /** Two ways to count: bill by bill, or just the final amount for a quick close. */
  const [countMode, setCountMode] = useState<'bills' | 'total'>('bills')
  const [total, setTotal] = useState(0)
  const counted = countMode === 'total' ? total : bills.reduce((a, b) => a + b * (count[b] ?? 0), 0) + coins
  const left = counted - withdrawal
  const result = close.data

  const submit = async (approvedBy: string | null) => {
    try {
      await close.mutateAsync({
        sessionId: session.id,
        counted,
        userId: user!.id,
        withdrawal,
        withdrawalTo,
        nextOpening: baseMode === 'left' ? null : newBase,
        note,
        approvedBy,
      })
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={result ? 'Caja cerrada' : step === 'count' ? 'Cierre de caja · contar' : 'Cierre de caja · retiro y base'}
      size="md"
      footer={
        result ? (
          <Button onClick={onClose}>Listo</Button>
        ) : step === 'count' ? (
          <Button disabled={!counted} onClick={() => setStep('withdraw')}>
            Contado: {money(counted)} · Siguiente
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={() => setStep('count')}>
              Volver
            </Button>
            <Button loading={close.isPending} disabled={withdrawal > counted} onClick={() => (withdrawal > 0 && !isOwner ? setPin(true) : submit(null))}>
              Cerrar caja
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="space-y-4 text-center">
          <div className={`rounded-2xl p-6 ${result.difference === 0 ? 'bg-ok-soft text-ok' : 'bg-bad-soft text-bad'}`}>
            <div className="text-sm font-bold">{result.difference === 0 ? 'La caja cuadró' : (result.difference ?? 0) > 0 ? 'Sobrante' : 'Faltante'}</div>
            <div className="text-4xl font-black tabular">{money(Math.abs(result.difference ?? 0))}</div>
          </div>
          <div className="text-sm">
            Contado {money(result.countedCash ?? 0)}
            {result.closingWithdrawal ? ` · retiro ${money(result.closingWithdrawal)}` : ''} · base para el siguiente turno <b>{money(result.leftInDrawer ?? 0)}</b>
          </div>
          <p className="flex items-center justify-center gap-2 text-sm text-ink-soft">
            <Send className="size-4" /> Queda guardado en el historial de cierres con todo el detalle.
          </p>
        </div>
      ) : step === 'count' ? (
        <>
          <div className="mb-4 flex items-start gap-2 rounded-xl bg-lila-50 p-3 text-sm">
            <Calculator className="mt-0.5 size-4 shrink-0 text-lila-600" />
            Cuenta el efectivo por billetes o escribe el total. Abajo ves cuánto debería haber: si no cuadra, revisa antes de cerrar.
          </div>
          <Segmented
            className="mb-3"
            value={countMode}
            onChange={setCountMode}
            options={[
              { value: 'bills', label: 'Por billetes' },
              { value: 'total', label: 'Valor total' },
            ]}
          />
          {countMode === 'total' ? (
            <MoneyInput label="¿Cuánto efectivo hay en la caja?" value={total} onChange={setTotal} />
          ) : (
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
          )}
          <div className="mt-4 space-y-2 rounded-xl bg-muted p-3">
            <div className="flex justify-between font-extrabold">
              <span>Total contado</span>
              <span className="tabular">{money(counted)}</span>
            </div>
            {summary.isLoading ? (
              <Skeleton className="h-5 w-full" />
            ) : expected !== undefined ? (
              <>
                <details className="text-sm">
                  <summary className="flex cursor-pointer justify-between font-bold">
                    <span>Debería haber</span>
                    <span className="tabular">{money(expected)}</span>
                  </summary>
                  <div className="mt-2 rounded-lg bg-white p-2 text-xs">
                    <CashBreakdown s={summary.data!} opening={session.openingCash} />
                  </div>
                </details>
                <div
                  className={`flex justify-between rounded-lg px-3 py-2 font-extrabold ${counted === expected ? 'bg-ok-soft text-ok' : counted > expected ? 'bg-warn-soft text-warn' : 'bg-bad-soft text-bad'}`}
                >
                  <span>{counted === expected ? 'La caja cuadra' : counted > expected ? 'Sobran' : 'Faltan'}</span>
                  <span className="tabular">{counted === expected ? '✓' : money(Math.abs(counted - expected))}</span>
                </div>
              </>
            ) : null}
          </div>
        </>
      ) : (
        <div className="grid gap-4">
          <div className="flex justify-between rounded-xl bg-muted p-3 font-extrabold">
            <span>Hay en la caja</span>
            <span className="tabular">{money(counted)}</span>
          </div>
          <MoneyInput
            label="¿Cuánto se lleva la dueña?"
            value={withdrawal}
            onChange={setWithdrawal}
            hint={isOwner ? 'Déjalo en 0 si no se saca nada.' : 'Si se saca dinero, la dueña lo autoriza con su PIN.'}
          />
          {withdrawal > 0 && (
            <Select
              label="¿A dónde va ese dinero?"
              value={withdrawalTo ?? 'duena'}
              onChange={v => setWithdrawalTo(v === 'duena' ? null : v)}
              options={[
                { value: 'duena', label: 'Se la lleva la dueña (retiro)' },
                ...accountOptions(a => a.type !== 'tarjeta' && a.id !== `caja-${session.branch}`).map(o => ({ ...o, label: `Se consigna / pasa a ${o.label}` })),
              ]}
            />
          )}
          <div>
            <span className="mb-1 block text-xs font-bold text-ink-soft">Base para el siguiente turno</span>
            <Segmented
              value={baseMode}
              onChange={setBaseMode}
              options={[
                { value: 'left', label: `Lo que quedó (${money(Math.max(0, left))})` },
                { value: 'new', label: 'Otro valor' },
              ]}
            />
            {baseMode === 'new' && (
              <div className="mt-2">
                <MoneyInput
                  value={newBase}
                  onChange={setNewBase}
                  hint={newBase > left ? `Se agregan ${money(newBase - left)} a la caja (aporte).` : newBase < left ? `Se sacan ${money(left - newBase)} más (retiro).` : undefined}
                />
              </div>
            )}
          </div>
          <Input label="Observaciones (opcional)" value={note} onChange={e => setNote(e.target.value)} />
        </div>
      )}
      <PinDialog
        open={pin}
        onClose={() => setPin(false)}
        action={`Retiro de ${money(withdrawal)} en el cierre`}
        onApproved={ownerId => {
          setPin(false)
          submit(ownerId)
        }}
      />
    </Modal>
  )
}

/** Mid-day withdrawal from the register (the owner, or a seller with the owner's PIN). */
function WithdrawModal({ onClose }: { onClose: () => void }) {
  const { branch, user } = useCurrentUser()
  const isOwner = user?.role === 'owner'
  const [amount, setAmount] = useState(0)
  const [to, setTo] = useState<string>('duena')
  const [note, setNote] = useState('')
  const [pin, setPin] = useState(false)
  const move = useAction(api.moveMoney, moneyKeys)
  const submit = async (approvedBy: string | null) => {
    try {
      const m = await move.mutateAsync({
        kind: to === 'duena' ? 'retiro' : 'traslado',
        from: `caja-${branch}`,
        to: to === 'duena' ? null : to,
        amount,
        note: note || (to === 'duena' ? 'Retiro de la dueña' : 'Traslado desde la caja'),
        approvedBy,
      })
      toast.success(`${m.number}: ${money(amount)} fuera de la caja`)
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={`Sacar dinero de la caja ${branchName[branch]}`}
      size="sm"
      footer={
        <Button loading={move.isPending} disabled={!(amount > 0)} onClick={() => (isOwner ? submit(null) : setPin(true))}>
          Registrar
        </Button>
      }
    >
      <div className="grid gap-3">
        <MoneyInput label="Valor" value={amount} onChange={setAmount} autoFocus />
        <Select
          label="¿A dónde va?"
          value={to}
          onChange={setTo}
          options={[{ value: 'duena', label: 'Se la lleva la dueña' }, ...accountOptions(a => a.type !== 'tarjeta' && a.id !== `caja-${branch}`).map(o => ({ ...o, label: `Pasa a ${o.label}` }))]}
        />
        <Input label="Motivo" value={note} onChange={e => setNote(e.target.value)} />
        {!isOwner && <p className="text-xs text-ink-soft">Necesita el PIN de la dueña. Queda en el cierre y en auditoría.</p>}
      </div>
      <PinDialog
        open={pin}
        onClose={() => setPin(false)}
        action={`Sacar ${money(amount)} de la caja`}
        onApproved={ownerId => {
          setPin(false)
          submit(ownerId)
        }}
      />
    </Modal>
  )
}

/** One closed register with everything that happened, printable on the 80 mm printer. */
function ClosingDetail({ session: s, showExpected, onClose }: { session: CashSession; showExpected: boolean; onClose: () => void }) {
  const live = useCashSummary(s.summary ? undefined : s.id)
  const sum = s.summary ?? (live.data as CashSummaryData | undefined)
  return (
    <Modal
      open
      onClose={onClose}
      title={`Cierre ${branchName[s.branch]} · ${dateTime(s.closedAt!)}`}
      footer={
        <Button variant="secondary" icon={<Printer className="size-4" />} onClick={printPage}>
          Imprimir
        </Button>
      }
    >
      {!sum ? (
        <SkeletonRows rows={6} />
      ) : (
        <div className="print-area space-y-4 bg-white text-sm">
          <div>
            <div className="text-lg font-black">Cierre de caja · {branchName[s.branch]}</div>
            <div className="text-ink-soft">
              Abrió {userName(s.openedBy)} {dateTime(s.openedAt)} · cerró {userName(s.closedBy)} {dateTime(s.closedAt!)}
            </div>
          </div>
          <Block title={`Ventas: ${money(sum.salesTotal)} en ${sum.salesCount}`}>
            {sum.byMethod.map(m => (
              <Line key={m.methodId} k={methodName(m.methodId)} v={money(m.total)} />
            ))}
          </Block>
          <Block title="Efectivo">
            <Line k="Base de apertura" v={money(s.openingCash)} />
            <Line k="Ventas en efectivo" v={money(sum.cashSales)} />
            {!!sum.abonosCash && <Line k="Abonos en efectivo" v={money(sum.abonosCash)} />}
            {!!sum.collectionsTotal && <Line k="Recaudos Sistecrédito / Addi" v={money(sum.collectionsTotal)} />}
            {!!sum.cashExpensesTotal && <Line k="Gastos y pagos" v={`−${money(sum.cashExpensesTotal)}`} />}
            {!!sum.cashRefunds && <Line k="Devoluciones en efectivo" v={`−${money(sum.cashRefunds)}`} />}
            {!!sum.withdrawals && <Line k="Retiros en el turno" v={`−${money(sum.withdrawals)}`} />}
            {!!sum.contributions && <Line k="Aportes" v={money(sum.contributions)} />}
            {showExpected && <Line k="Esperado" v={money(s.expectedCash ?? 0)} strong />}
            <Line k="Contado" v={money(s.countedCash ?? 0)} strong />
            <Line k="Diferencia" v={s.difference === 0 ? 'Cuadrada' : `${(s.difference ?? 0) > 0 ? 'Sobran' : 'Faltan'} ${money(Math.abs(s.difference ?? 0))}`} strong />
          </Block>
          <Block title="Después del cierre">
            <Line k={`Retiro${s.withdrawalTo ? ` a ${accountName(s.withdrawalTo)}` : ' de la dueña'}`} v={money(s.closingWithdrawal ?? 0)} />
            <Line k="Quedó de base para el siguiente turno" v={money(s.leftInDrawer ?? s.countedCash ?? 0)} strong />
          </Block>
          <Block title="Otros">
            <Line k="Abonos de créditos (todos los medios)" v={money(sum.abonosTotal)} />
            <Line k="Devoluciones (notas crédito)" v={money(sum.returnsTotal)} />
            <Line k="Aperturas del cajón sin venta" v={String(sum.drawerOpenings)} />
          </Block>
          {s.note && <p className="italic">Observaciones: {s.note}</p>}
          {!s.summary && <p className="text-xs text-ink-soft">Cierre hecho antes de la versión actual: el resumen se calculó de nuevo.</p>}
        </div>
      )}
    </Modal>
  )
}
const Block = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div>
    <div className="mb-1 border-b border-line pb-1 font-extrabold">{title}</div>
    <div className="space-y-0.5">{children}</div>
  </div>
)
const Line = ({ k, v, strong }: { k: string; v: string; strong?: boolean }) => (
  <div className={`flex justify-between gap-3 ${strong ? 'font-bold' : ''}`}>
    <span>{k}</span>
    <span className="tabular">{v}</span>
  </div>
)

function CollectionModal({ onClose }: { onClose: () => void }) {
  const { user, branch } = useCurrentUser()
  const entities = staticData.paymentMethods.filter(m => m.kind === 'entidad')
  const [entity, setEntity] = useState(entities.find(m => m.id === 'sistecredito')?.name ?? entities[0]?.name ?? 'Sistecrédito')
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
          icon={<Wallet className="size-4" />}
          disabled={!name || !doc || !amount}
          loading={create.isPending}
          onClick={async () => {
            await create.mutateAsync({ entity, customerName: name, customerDoc: doc, amount, branch, userId: user!.id })
            toast.success('Recaudo registrado. No cuenta como venta; se cruza con la entidad.')
            onClose()
          }}
        >
          Registrar
        </Button>
      }
    >
      <div className="space-y-3">
        <Select label="Entidad" value={entity} onChange={setEntity} options={entities.map(m => ({ value: m.name, label: m.name }))} />
        <Input label="Nombre de quien paga" value={name} onChange={e => setName(e.target.value)} autoFocus />
        <Input label="Cédula" inputMode="numeric" value={doc} onChange={e => setDoc(e.target.value.replace(/\D/g, ''))} />
        <MoneyInput label="Valor recibido" value={amount} onChange={setAmount} />
      </div>
    </Modal>
  )
}

/**
 * The cash counted in the drawer at the start of the day. The seller fixes it before the first
 * sale; after that only the owner can (the server checks it too).
 */
function OpeningCashModal({ session, onClose }: { session: CashSession; onClose: () => void }) {
  const { user } = useCurrentUser()
  const [amount, setAmount] = useState(session.openingCash)
  const [reason, setReason] = useState('')
  const save = useAction(api.setOpeningCash, [...moneyKeys, qk.audit])
  return (
    <Modal
      open
      onClose={onClose}
      title={`Base de la caja ${branchName[session.branch]}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={save.isPending}
            onClick={async () => {
              try {
                await save.mutateAsync({ sessionId: session.id, amount, reason, userId: user?.id })
                toast.success('Base corregida')
                onClose()
              } catch (e) {
                toast.error((e as Error).message)
              }
            }}
          >
            Guardar base
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-ink-soft">
        Cuenta el efectivo que hay en el cajón al empezar el día y escríbelo aquí. {user?.role === 'seller' ? 'Solo se puede corregir antes de la primera venta del turno.' : ''} Queda registrado en la
        auditoría.
      </p>
      <div className="space-y-3">
        <MoneyInput label="Efectivo en el cajón al abrir" value={amount} onChange={setAmount} hint={`Antes: ${money(session.openingCash)}`} />
        <Input label="Motivo (opcional)" value={reason} onChange={e => setReason(e.target.value)} placeholder="Ej.: conteo al abrir" />
      </div>
    </Modal>
  )
}
