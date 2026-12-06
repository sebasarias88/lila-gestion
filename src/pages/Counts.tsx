import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { ClipboardCheck, ClipboardList, Plus, ScanBarcode, ShieldCheck } from 'lucide-react'
import { api, staticData } from '@/lib/backend'
import { qk, useAction, useCounts, useProducts } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { branchName, dateTime } from '@/lib/format'
import type { BranchId, InventoryCount } from '@/lib/types'
import { Badge, Button, Card, Empty, Input, Modal, PageHeader, Select, SkeletonRows, Table } from '@/components/ui'
import { PinDialog } from '@/components/PinDialog'
import { ScanButton } from '@/components/CameraScanner'

const userName = (id: string | null) => staticData.users.find(u => u.id === id)?.name ?? '—'

export function CountsPage() {
  const { branch, isOwner } = useCurrentUser()
  const counts = useCounts()
  const [creating, setCreating] = useState(false)
  const [counting, setCounting] = useState<InventoryCount | null>(null)
  const [reviewing, setReviewing] = useState<InventoryCount | null>(null)
  const rows = (counts.data ?? []).filter(c => isOwner || c.branch === branch)

  return (
    <>
      <PageHeader
        title="Conteos de inventario"
        subtitle="Conteos sorpresa desde el celular o el computador. Quien cuenta no ve cuánto debería haber; las diferencias solo se aplican con el PIN de la dueña."
        actions={
          isOwner && (
            <Button icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>
              Nuevo conteo sorpresa
            </Button>
          )
        }
      />
      <Card>
        {counts.isLoading ? (
          <SkeletonRows rows={3} />
        ) : !rows.length ? (
          <Empty icon={<ClipboardList className="size-6" />} title="Sin conteos" text="La dueña crea un conteo sorpresa y le llega a la sede." />
        ) : (
          <Table head={['Conteo', 'Sede', 'Qué se cuenta', 'Creado', 'Contó', 'Diferencias', 'Estado', '']}>
            {rows.map(c => {
              const diff = c.lines.reduce((a, l) => a + (l.counted === null ? 0 : l.counted - l.expected), 0)
              return (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-bold">{c.number}</td>
                  <td className="px-4 py-3">{branchName[c.branch]}</td>
                  <td className="px-4 py-3">
                    {c.scope} · {c.lines.length} referencias
                  </td>
                  <td className="px-4 py-3 text-ink-soft">{dateTime(c.createdAt)}</td>
                  <td className="px-4 py-3">{userName(c.countedBy)}</td>
                  <td className="px-4 py-3 text-center">
                    {c.status === 'en_conteo' ? (
                      '—'
                    ) : isOwner ? (
                      diff === 0 ? (
                        <Badge tone="ok">Cuadra</Badge>
                      ) : (
                        <Badge tone="bad">
                          {diff > 0 ? '+' : ''}
                          {diff} und
                        </Badge>
                      )
                    ) : (
                      'Oculto'
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {c.status === 'en_conteo' && <Badge tone="lila">Por contar</Badge>}
                    {c.status === 'por_aprobar' && <Badge tone="warn">Por aprobar</Badge>}
                    {c.status === 'aplicado' && <Badge tone="ok">Aplicado</Badge>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {c.status === 'en_conteo' && (
                      <Button size="sm" icon={<ScanBarcode className="size-4" />} onClick={() => setCounting(c)}>
                        Contar
                      </Button>
                    )}
                    {c.status === 'por_aprobar' && isOwner && (
                      <Button size="sm" icon={<ShieldCheck className="size-4" />} onClick={() => setReviewing(c)}>
                        Revisar
                      </Button>
                    )}
                  </td>
                </tr>
              )
            })}
          </Table>
        )}
      </Card>
      {creating && <NewCount defaultBranch={branch} onClose={() => setCreating(false)} />}
      {counting && <CountSheet count={counting} onClose={() => setCounting(null)} />}
      {reviewing && <ReviewCount count={reviewing} onClose={() => setReviewing(null)} />}
    </>
  )
}

function NewCount({ defaultBranch, onClose }: { defaultBranch: BranchId; onClose: () => void }) {
  const { user } = useCurrentUser()
  const products = useProducts()
  const [branch, setBranch] = useState<BranchId>(defaultBranch)
  const [category, setCategory] = useState('Labios')
  const create = useAction(api.createCount, [qk.counts, qk.audit])
  const categories = useMemo(() => ['Todo', ...new Set((products.data ?? []).filter(p => !p.isService).map(p => p.category))], [products.data])
  return (
    <Modal
      open
      onClose={onClose}
      title="Conteo sorpresa"
      size="sm"
      footer={
        <Button
          loading={create.isPending}
          onClick={async () => {
            await create.mutateAsync({ branch, category, userId: user!.id })
            toast.success(`Conteo creado. A la sede ${branchName[branch]} le aparece para contar ya.`)
            onClose()
          }}
        >
          Crear conteo
        </Button>
      }
    >
      <div className="space-y-3">
        <Select<BranchId>
          label="Sede"
          value={branch}
          onChange={setBranch}
          options={[
            { value: 'armenia', label: 'Armenia' },
            { value: 'quimbaya', label: 'Quimbaya' },
          ]}
        />
        <Select label="Qué se cuenta" value={category} onChange={setCategory} options={categories.map(c => ({ value: c, label: c === 'Todo' ? 'Todo el inventario' : c }))} />
        <p className="text-xs text-ink-soft">Tip: cuenta una categoría distinta cada semana, sin avisar. Es la forma más efectiva de detectar faltantes a tiempo.</p>
      </div>
    </Modal>
  )
}

/** Blind count: the person never sees the expected quantity. */
function CountSheet({ count, onClose }: { count: InventoryCount; onClose: () => void }) {
  const { user } = useCurrentUser()
  const [counted, setCounted] = useState<Record<string, number>>({})
  const [scan, setScan] = useState('')
  const submit = useAction(api.submitCount, [qk.counts, qk.audit])
  const onScan = async (code = scan) => {
    const hit = await api.findByCode(code)
    if (hit && count.lines.some(l => l.variantId === hit.variant.id)) {
      setCounted(c => ({ ...c, [hit.variant.id]: (c[hit.variant.id] ?? 0) + 1 }))
      toast.success(`+1 ${hit.variant.name}`, { duration: 800 })
    } else toast.error('Ese producto no está en este conteo')
    setScan('')
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={`${count.number} · ${count.scope}`}
      size="lg"
      footer={
        <Button
          icon={<ClipboardCheck className="size-4" />}
          loading={submit.isPending}
          onClick={async () => {
            await submit.mutateAsync({ id: count.id, counted, userId: user!.id })
            toast.success('Conteo enviado. La dueña lo revisa y aprueba.')
            onClose()
          }}
        >
          Terminar conteo
        </Button>
      }
    >
      <div className="mb-3 flex gap-2">
        <div className="relative flex-1">
          <ScanBarcode className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-lila-500" />
          <input
            autoFocus
            value={scan}
            onChange={e => setScan(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && onScan()}
            placeholder="Escanea cada unidad (suma 1) o escribe la cantidad abajo…"
            className="h-11 w-full rounded-xl border-2 border-lila-200 pr-3 pl-11 font-semibold outline-none focus:border-lila-500"
          />
        </div>
        <ScanButton className="h-11" onCode={c => onScan(c)} />
      </div>
      <div className="space-y-2">
        {count.lines.map(l => (
          <div key={l.variantId} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2">
            <div className="flex-1 text-sm font-bold">{l.name}</div>
            <Input
              inputMode="numeric"
              placeholder="0"
              value={counted[l.variantId] ?? ''}
              onChange={e => setCounted(c => ({ ...c, [l.variantId]: Number(e.target.value.replace(/\D/g, '')) || 0 }))}
              className="w-24 text-center font-bold"
            />
          </div>
        ))}
      </div>
    </Modal>
  )
}

function ReviewCount({ count, onClose }: { count: InventoryCount; onClose: () => void }) {
  const [pin, setPin] = useState(false)
  const approve = useAction(api.approveCount, [qk.counts, qk.products, qk.audit])
  const diffs = count.lines.filter(l => (l.counted ?? 0) !== l.expected)
  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={`Revisar ${count.number}`}
        size="lg"
        footer={
          <Button icon={<ShieldCheck className="size-4" />} loading={approve.isPending} onClick={() => setPin(true)}>
            {diffs.length ? `Aprobar y ajustar ${diffs.length} productos` : 'Aprobar conteo'}
          </Button>
        }
      >
        <p className="mb-3 text-sm text-ink-soft">
          Contó {userName(count.countedBy)} en {branchName[count.branch]}. Al aprobar, el inventario queda igual a lo contado y cada ajuste aparece en el Kardex.
        </p>
        <Table head={['Producto', 'Sistema', 'Contado', 'Diferencia']}>
          {count.lines.map(l => {
            const d = (l.counted ?? 0) - l.expected
            return (
              <tr key={l.variantId} className={d ? 'bg-bad-soft/40' : ''}>
                <td className="px-4 py-2 font-semibold">{l.name}</td>
                <td className="px-4 py-2 text-center tabular">{l.expected}</td>
                <td className="px-4 py-2 text-center tabular">{l.counted}</td>
                <td className={`px-4 py-2 text-center font-extrabold tabular ${d < 0 ? 'text-bad' : d > 0 ? 'text-ok' : 'text-ink-soft'}`}>{d > 0 ? `+${d}` : d}</td>
              </tr>
            )
          })}
        </Table>
      </Modal>
      <PinDialog
        open={pin}
        onClose={() => setPin(false)}
        action={`Ajuste de inventario ${count.number}`}
        onApproved={async ownerId => {
          setPin(false)
          await approve.mutateAsync({ id: count.id, ownerId })
          toast.success('Inventario ajustado')
          onClose()
        }}
      />
    </>
  )
}
