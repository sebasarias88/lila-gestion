import { useState } from 'react'
import toast from 'react-hot-toast'
import { Camera, Plus, Wallet } from 'lucide-react'
import { api, mode, staticData } from '@/lib/backend'
import { qk, useAction, useExpenses } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { branchName, dateTime, money } from '@/lib/format'
import { Badge, Button, Card, Empty, Input, Modal, MoneyInput, PageHeader, Select, SkeletonRows, Table } from '@/components/ui'

const categories = ['Nómina', 'Arriendo', 'Servicios públicos', 'Insumos', 'Fletes', 'Transporte', 'Publicidad', 'Comisiones', 'Mantenimiento', 'Otros']

export function ExpensesPage() {
  const { branch, isOwner } = useCurrentUser()
  const expenses = useExpenses()
  const [open, setOpen] = useState(false)
  const rows = (expenses.data ?? []).filter(e => isOwner || e.branch === branch)
  const byCat = new Map<string, number>()
  rows.forEach(e => byCat.set(e.category, (byCat.get(e.category) ?? 0) + e.amount))
  const total = rows.reduce((a, e) => a + e.amount, 0)

  return (
    <>
      <PageHeader
        title="Gastos y egresos"
        subtitle="Nómina, arriendo, servicios y todo lo que sale. Si se paga con la caja, se descuenta solo del cierre."
        actions={
          <Button icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>
            Registrar gasto
          </Button>
        }
      />
      {isOwner && (
        <Card className="mb-4 p-4">
          <div className="mb-3 flex justify-between text-sm font-bold">
            <span>Gastos por categoría</span>
            <span className="tabular">{money(total)}</span>
          </div>
          <div className="space-y-2">
            {[...byCat.entries()]
              .sort((a, b) => b[1] - a[1])
              .map(([cat, v]) => (
                <div key={cat} className="grid grid-cols-[140px_1fr_110px] items-center gap-3 text-sm">
                  <span className="font-semibold">{cat}</span>
                  <div className="h-2.5 rounded-full bg-muted">
                    <div className="h-full rounded-full bg-lila-400" style={{ width: `${(v / total) * 100}%` }} />
                  </div>
                  <span className="text-right tabular">{money(v)}</span>
                </div>
              ))}
          </div>
        </Card>
      )}
      <Card>
        {expenses.isLoading ? (
          <SkeletonRows rows={6} />
        ) : !rows.length ? (
          <Empty icon={<Wallet className="size-6" />} title="Sin gastos" />
        ) : (
          <Table head={['Fecha', 'Categoría', 'Descripción', 'Sede', 'Pagado desde', 'Registró', 'IVA', 'Valor']}>
            {rows.map(e => (
              <tr key={e.id}>
                <td className="px-4 py-3 whitespace-nowrap text-ink-soft">{dateTime(e.at)}</td>
                <td className="px-4 py-3">
                  <Badge tone="lila">{e.category}</Badge>
                </td>
                <td className="px-4 py-3">{e.description}</td>
                <td className="px-4 py-3">{branchName[e.branch]}</td>
                <td className="px-4 py-3">{staticData.accounts.find(a => a.id === e.accountId)?.name}</td>
                <td className="px-4 py-3">{staticData.users.find(u => u.id === e.userId)?.name}</td>
                <td className="px-4 py-3 text-right tabular text-ok">{e.tax ? money(e.tax) : '—'}</td>
                <td className="px-4 py-3 text-right font-extrabold tabular">{money(e.amount)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {open && <ExpenseModal onClose={() => setOpen(false)} />}
    </>
  )
}

function ExpenseModal({ onClose }: { onClose: () => void }) {
  const { user, branch } = useCurrentUser()
  const isOwner = user?.role !== 'seller'
  const [category, setCategory] = useState('Insumos')
  const [description, setDescription] = useState('')
  const [saleRef, setSaleRef] = useState('')
  const [amount, setAmount] = useState(0)
  const [accountId, setAccountId] = useState(`caja-${branch}`)
  const create = useAction(api.createExpense, [qk.expenses, qk.audit, ['cash']])
  return (
    <Modal
      open
      onClose={onClose}
      title="Registrar gasto"
      size="sm"
      footer={
        <Button
          disabled={!description || !amount}
          loading={create.isPending}
          onClick={async () => {
            try {
              await create.mutateAsync({
                category,
                description,
                amount,
                tax: 0,
                branch,
                accountId,
                userId: user!.id,
                ...(category === 'Fletes' && saleRef.trim() ? { saleRef: saleRef.trim().toUpperCase() } : {}),
              })
              toast.success('Gasto registrado')
              onClose()
            } catch (e) {
              toast.error((e as Error).message)
            }
          }}
        >
          Guardar gasto
        </Button>
      }
    >
      <div className="space-y-3">
        <Select label="Categoría" value={category} onChange={setCategory} options={categories.filter(c => isOwner || !['Nómina', 'Arriendo'].includes(c)).map(c => ({ value: c, label: c }))} />
        <Input
          label="Descripción"
          placeholder={category === 'Fletes' ? 'Ej: envío Servientrega a Pereira' : 'Ej: rollo de papel térmico'}
          value={description}
          onChange={e => setDescription(e.target.value)}
        />
        {category === 'Fletes' && (
          <Input
            label="Venta o cliente del envío (opcional)"
            placeholder="Ej: LG1234"
            value={saleRef}
            onChange={e => setSaleRef(e.target.value)}
            hint="Los fletes de compras a proveedores se registran en la compra y se suman al costo de los productos."
          />
        )}
        <MoneyInput label="Valor" value={amount} onChange={setAmount} />
        <Select
          label="Pagado desde"
          value={accountId}
          onChange={setAccountId}
          options={staticData.accounts.filter(a => isOwner || a.id === `caja-${branch}`).map(a => ({ value: a.id, label: a.name }))}
        />
        {mode === 'demo' && (
          <button
            className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line py-4 text-sm font-bold text-ink-soft hover:border-lila-300 cursor-pointer"
            onClick={() => toast('En el sistema real se toma la foto del soporte con el celular.', { icon: '📸' })}
          >
            <Camera className="size-4" /> Foto del soporte
          </button>
        )}
      </div>
    </Modal>
  )
}
