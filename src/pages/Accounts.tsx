import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { ArrowLeftRight, CreditCard, HandCoins, Landmark, Pencil, Plus, Wallet } from 'lucide-react'
import { api, staticData } from '@/lib/backend'
import { moneyKeys, useAction } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { dateTime, money } from '@/lib/format'
import { ledgerKindName } from '@/lib/ledger'
import type { Account, MoneyMove } from '@/lib/types'
import { useLedger } from '@/features/accounting/useLedger'
import { Badge, Button, Card, Empty, Input, Modal, MoneyInput, PageHeader, Segmented, Select, Skeleton, SkeletonRows, Table } from '@/components/ui'
import { accountName, accountOptions } from './Suppliers'

const typeName: Record<Account['type'], string> = { caja: 'Caja', banco: 'Banco', billetera: 'Billetera', tarjeta: 'Tarjeta de crédito' }
const typeIcon: Record<Account['type'], React.ReactNode> = {
  caja: <Wallet className="size-5" />,
  banco: <Landmark className="size-5" />,
  billetera: <Wallet className="size-5" />,
  tarjeta: <CreditCard className="size-5" />,
}

/**
 * Where the money is: each cash box, bank, wallet, the accountant's cash box and the credit cards,
 * with every movement and where it came from or went to.
 */
export function AccountsPage() {
  const { loading, lines, balances } = useLedger()
  const [selected, setSelected] = useState<string>(staticData.accounts[0]?.id ?? '')
  const [action, setAction] = useState<MoneyMove['kind'] | null>(null)
  const [editing, setEditing] = useState<Account | 'new' | null>(null)
  const accounts = staticData.accounts
  const mine = useMemo(() => lines.filter(l => l.accountId === selected).reverse(), [lines, selected])
  const money_ = accounts.filter(a => a.type !== 'tarjeta').reduce((a, x) => a + (balances.get(x.id) ?? 0), 0)
  const cardDebt = accounts.filter(a => a.type === 'tarjeta').reduce((a, x) => a + (balances.get(x.id) ?? 0), 0)
  const current = accounts.find(a => a.id === selected)

  return (
    <>
      <PageHeader
        title="Cuentas y dinero"
        subtitle="Cuánto hay en cada caja, banco, billetera y en la caja de la contadora, y cuánto se debe en las tarjetas. Cada peso dice de dónde vino y a dónde fue."
        actions={
          <>
            <Button variant="secondary" icon={<HandCoins className="size-4" />} onClick={() => setAction('retiro')}>
              Retiro / aporte
            </Button>
            <Button variant="secondary" icon={<CreditCard className="size-4" />} onClick={() => setAction('pago_tarjeta')}>
              Pagar tarjeta
            </Button>
            <Button icon={<ArrowLeftRight className="size-4" />} onClick={() => setAction('traslado')}>
              Trasladar dinero
            </Button>
          </>
        }
      />
      <div className="mb-4 grid gap-2 sm:grid-cols-2">
        <Card className="p-4">
          <div className="text-xs font-bold uppercase text-ink-soft">Dinero disponible</div>
          <div className="text-3xl font-black tabular">{loading ? '—' : money(money_)}</div>
          <div className="text-xs text-ink-soft">Cajas, bancos y billeteras</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-bold uppercase text-ink-soft">Deuda en tarjetas de crédito</div>
          <div className={`text-3xl font-black tabular ${cardDebt < 0 ? 'text-bad' : ''}`}>{loading ? '—' : money(Math.max(0, -cardDebt))}</div>
          <div className="text-xs text-ink-soft">Pagos a proveedores hechos con tarjeta que falta pagarle al banco</div>
        </Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <div className="space-y-2">
          {accounts.map(a => {
            const bal = balances.get(a.id) ?? 0
            return (
              <button
                key={a.id}
                onClick={() => setSelected(a.id)}
                className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition cursor-pointer ${selected === a.id ? 'border-lila-400 bg-lila-50' : 'border-line bg-white hover:border-lila-200'}`}
              >
                <span className="rounded-xl bg-lila-100 p-2 text-lila-600">{typeIcon[a.type]}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{a.name}</span>
                  <span className="text-xs text-ink-soft">{typeName[a.type]}</span>
                </span>
                {loading ? (
                  <Skeleton className="h-5 w-20" />
                ) : (
                  <span className={`font-extrabold tabular ${bal < 0 ? 'text-bad' : ''}`}>{a.type === 'tarjeta' ? (bal < 0 ? `debe ${money(-bal)}` : money(bal)) : money(bal)}</span>
                )}
              </button>
            )
          })}
          <Button variant="ghost" icon={<Plus className="size-4" />} onClick={() => setEditing('new')} className="w-full">
            Agregar cuenta o tarjeta
          </Button>
        </div>
        <Card>
          <div className="flex items-center justify-between border-b border-line p-4">
            <div>
              <div className="font-extrabold">{current?.name}</div>
              <div className="text-xs text-ink-soft">{mine.length} movimientos</div>
            </div>
            {current && (
              <Button size="sm" variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setEditing(current)}>
                Saldo inicial
              </Button>
            )}
          </div>
          {loading ? (
            <SkeletonRows rows={6} />
          ) : !mine.length ? (
            <Empty icon={<Wallet className="size-6" />} title="Sin movimientos" />
          ) : (
            <Table head={['Fecha', 'Movimiento', 'Detalle', 'Entra', 'Sale']}>
              {mine.slice(0, 400).map(l => (
                <tr key={l.id}>
                  <td className="px-4 py-2 text-ink-soft whitespace-nowrap">{l.at === '0000' ? 'Inicio' : dateTime(l.at)}</td>
                  <td className="px-4 py-2">
                    <Badge tone={l.amount > 0 ? 'ok' : 'gray'}>{ledgerKindName[l.kind]}</Badge>
                  </td>
                  <td className="px-4 py-2">
                    {l.detail}
                    {l.ref && <span className="ml-1 text-xs text-ink-soft">{l.ref}</span>}
                  </td>
                  <td className="px-4 py-2 text-right font-bold text-ok tabular">{l.amount > 0 ? money(l.amount) : ''}</td>
                  <td className="px-4 py-2 text-right font-bold text-bad tabular">{l.amount < 0 ? money(-l.amount) : ''}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>
      {action && <MoveMoneyModal initial={action} from={selected} onClose={() => setAction(null)} />}
      {editing && <AccountModal account={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  )
}

export function MoveMoneyModal({ initial, from: fromDefault, onClose }: { initial: MoneyMove['kind']; from?: string; onClose: () => void }) {
  const { isOwner } = useCurrentUser()
  const [kind, setKind] = useState<MoneyMove['kind']>(initial)
  const [from, setFrom] = useState<string | null>(kind === 'aporte' ? null : (fromDefault ?? null))
  const [to, setTo] = useState<string | null>(null)
  const [amount, setAmount] = useState(0)
  const [note, setNote] = useState('')
  const move = useAction(api.moveMoney, moneyKeys)
  const cards = staticData.accounts.filter(a => a.type === 'tarjeta')
  const ready = amount > 0 && (kind === 'traslado' ? from && to && from !== to : kind === 'retiro' ? from : kind === 'aporte' ? to : from && to)
  const titles: Record<string, string> = {
    traslado: 'Trasladar dinero entre cuentas',
    retiro: 'Retiro o aporte de dinero',
    aporte: 'Retiro o aporte de dinero',
    pago_tarjeta: 'Pagar tarjeta de crédito',
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={titles[kind] ?? 'Mover dinero'}
      footer={
        <Button
          loading={move.isPending}
          disabled={!ready}
          onClick={async () => {
            try {
              const m = await move.mutateAsync({ kind, from: kind === 'aporte' ? null : from, to: kind === 'retiro' ? null : to, amount, note })
              toast.success(`${m.number} registrado`)
              onClose()
            } catch (e) {
              toast.error((e as Error).message)
            }
          }}
        >
          Registrar {money(amount)}
        </Button>
      }
    >
      <div className="grid gap-4">
        {(kind === 'retiro' || kind === 'aporte') && (
          <Segmented
            value={kind}
            onChange={setKind}
            options={[
              { value: 'retiro', label: 'Sale del negocio (retiro de la dueña)' },
              { value: 'aporte', label: 'Entra al negocio (aporte)' },
            ]}
          />
        )}
        {kind !== 'aporte' && (
          <Select
            label={kind === 'pago_tarjeta' ? '¿De dónde sale el dinero para pagar?' : '¿De dónde sale?'}
            value={from}
            onChange={setFrom}
            options={accountOptions(a => a.type !== 'tarjeta')}
            placeholder="Elige la cuenta"
          />
        )}
        {kind === 'traslado' && <Select label="¿A dónde va?" value={to} onChange={setTo} options={accountOptions(a => a.type !== 'tarjeta' && a.id !== from)} placeholder="Elige la cuenta" />}
        {kind === 'aporte' && <Select label="¿A qué cuenta entra?" value={to} onChange={setTo} options={accountOptions(a => a.type !== 'tarjeta')} placeholder="Elige la cuenta" />}
        {kind === 'pago_tarjeta' &&
          (cards.length ? (
            <Select label="Tarjeta que se paga" value={to} onChange={setTo} options={cards.map(c => ({ value: c.id, label: c.name }))} placeholder="Elige la tarjeta" />
          ) : (
            <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn">No hay tarjetas de crédito creadas. Agrégala en Cuentas → Agregar cuenta o tarjeta.</p>
          ))}
        <MoneyInput label="Valor" value={amount} onChange={setAmount} />
        <Input label="Nota" value={note} onChange={e => setNote(e.target.value)} placeholder={kind === 'retiro' ? 'Para qué se sacó' : 'Detalle'} />
        {kind === 'retiro' && !isOwner && <p className="text-xs text-ink-soft">Los retiros de las cajas de las sedes los hace la dueña.</p>}
        {from && kind !== 'aporte' && <p className="text-xs text-ink-soft">Sale de {accountName(from)}.</p>}
      </div>
    </Modal>
  )
}

function AccountModal({ account, onClose }: { account: Account | null; onClose: () => void }) {
  const [name, setName] = useState(account?.name ?? '')
  const [type, setType] = useState<Account['type']>(account?.type ?? 'banco')
  const [opening, setOpening] = useState(account?.openingBalance ?? 0)
  const [owesCard, setOwesCard] = useState(account?.type === 'tarjeta' && (account.openingBalance ?? 0) < 0 ? -(account.openingBalance ?? 0) : 0)
  const save = useAction(async () => {
    const openingBalance = type === 'tarjeta' ? -owesCard : opening
    if (account) await api.updateAccount(account.id, { name, openingBalance })
    else {
      await api.addAccount(name, type, '')
    }
  }, [...moneyKeys])
  return (
    <Modal
      open
      onClose={onClose}
      title={account ? `Saldo inicial de ${account.name}` : 'Nueva cuenta o tarjeta'}
      footer={
        <Button
          loading={save.isPending}
          disabled={!name.trim()}
          onClick={async () => {
            try {
              await save.mutateAsync(undefined)
              toast.success('Guardado')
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
      <div className="grid gap-4">
        <Input label="Nombre" value={name} onChange={e => setName(e.target.value)} placeholder="Ej: Tarjeta Visa Bancolombia" />
        {!account && (
          <Segmented
            value={type}
            onChange={setType}
            options={[
              { value: 'banco', label: 'Banco' },
              { value: 'billetera', label: 'Billetera' },
              { value: 'caja', label: 'Caja' },
              { value: 'tarjeta', label: 'Tarjeta de crédito' },
            ]}
          />
        )}
        {account &&
          (type === 'tarjeta' ? (
            <MoneyInput label="Lo que se debía en la tarjeta al empezar" value={owesCard} onChange={setOwesCard} />
          ) : (
            <MoneyInput label="Saldo al empezar a usar el sistema" value={opening} onChange={setOpening} hint="Lo que había en esta cuenta el día que se pasó de Alegra al sistema." />
          ))}
        {!account && <p className="text-xs text-ink-soft">Después de crearla, toca “Saldo inicial” para poner con cuánto empieza.</p>}
      </div>
    </Modal>
  )
}
