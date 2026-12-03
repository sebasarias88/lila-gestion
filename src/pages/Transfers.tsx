import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { ArrowRight, PackageCheck, Plus, ScanBarcode, Send, Trash2, Truck } from 'lucide-react'
import { api, staticData } from '@/lib/backend'
import { qk, useAction, useProducts, useTransfers } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { branchName, dateTime } from '@/lib/format'
import { variantLabel } from '@/lib/pricing'
import type { BranchId, Transfer } from '@/lib/types'
import { Badge, Button, Card, Empty, Input, Modal, PageHeader, SkeletonRows } from '@/components/ui'

const userName = (id: string | null) => staticData.users.find(u => u.id === id)?.name ?? '—'

export function TransfersPage() {
  const { branch, isOwner } = useCurrentUser()
  const transfers = useTransfers()
  const [creating, setCreating] = useState(false)
  const [receiving, setReceiving] = useState<Transfer | null>(null)

  return (
    <>
      <PageHeader
        title="Traslados entre sedes"
        subtitle="Quien envía escanea lo que sale; quien recibe cuenta lo que llega sin ver lo enviado. Cualquier diferencia queda marcada."
        actions={
          <Button icon={<Send className="size-4" />} onClick={() => setCreating(true)}>
            Enviar a {branchName[branch === 'armenia' ? 'quimbaya' : 'armenia']}
          </Button>
        }
      />
      <Card>
        {transfers.isLoading ? (
          <SkeletonRows rows={4} />
        ) : !transfers.data?.length ? (
          <Empty icon={<Truck className="size-6" />} title="Sin traslados" />
        ) : (
          <ul className="divide-y divide-line">
            {transfers.data.map(t => {
              const sent = t.lines.reduce((a, l) => a + l.qtySent, 0)
              const got = t.lines.reduce((a, l) => a + (l.qtyReceived ?? 0), 0)
              const canReceive = t.status === 'en_camino' && (isOwner || t.to === branch)
              return (
                <li key={t.id} className="p-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="font-extrabold">{t.number}</div>
                    <div className="flex items-center gap-1.5 text-sm font-bold">
                      {branchName[t.from]} <ArrowRight className="size-4 text-lila-500" /> {branchName[t.to]}
                    </div>
                    {t.status === 'en_camino' && <Badge tone="lila">En camino</Badge>}
                    {t.status === 'recibido' && <Badge tone="ok">Recibido completo</Badge>}
                    {t.status === 'con_diferencias' && <Badge tone="bad">Llegaron {sent - got} unidades menos</Badge>}
                    <div className="ml-auto flex items-center gap-2">
                      <span className="text-sm text-ink-soft">{sent} unidades</span>
                      {canReceive && (
                        <Button size="sm" icon={<PackageCheck className="size-4" />} onClick={() => setReceiving(t)}>
                          Recibir
                        </Button>
                      )}
                    </div>
                  </div>
                  <div className="mt-1 text-xs text-ink-soft">
                    Envió {userName(t.sentBy)} · {dateTime(t.createdAt)}
                    {t.receivedAt && ` · Recibió ${userName(t.receivedBy)} · ${dateTime(t.receivedAt)}`}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {t.lines.map(l => (
                      <span key={l.variantId} className={`rounded-lg px-2 py-1 text-xs ${l.qtyReceived !== null && l.qtyReceived < l.qtySent ? 'bg-bad-soft font-bold text-bad' : 'bg-muted'}`}>
                        {l.name} · {l.qtyReceived !== null && l.qtyReceived !== l.qtySent ? `${l.qtyReceived} de ${l.qtySent}` : l.qtySent}
                      </span>
                    ))}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
      {creating && <NewTransfer from={branch} onClose={() => setCreating(false)} />}
      {receiving && <ReceiveTransfer transfer={receiving} onClose={() => setReceiving(null)} />}
    </>
  )
}

function NewTransfer({ from, onClose }: { from: BranchId; onClose: () => void }) {
  const { user } = useCurrentUser()
  const products = useProducts()
  const to: BranchId = from === 'armenia' ? 'quimbaya' : 'armenia'
  const [q, setQ] = useState('')
  const [lines, setLines] = useState<{ variantId: string; name: string; qty: number; max: number }[]>([])
  const send = useAction(api.createTransfer, [qk.transfers, qk.products, qk.audit])

  const matches = useMemo(() => {
    const term = q.trim().toLowerCase()
    if (term.length < 2) return []
    return (products.data ?? [])
      .filter(p => !p.isService)
      .flatMap(p => p.variants.map(v => ({ p, v })))
      .filter(({ p, v }) => `${p.name} ${v.name} ${v.barcodes.join(' ')}`.toLowerCase().includes(term))
      .slice(0, 6)
  }, [q, products.data])

  const addLine = (variantId: string, name: string, max: number) => {
    setLines(ls => (ls.some(l => l.variantId === variantId) ? ls.map(l => (l.variantId === variantId ? { ...l, qty: Math.min(max, l.qty + 1) } : l)) : [...ls, { variantId, name, qty: 1, max }]))
    setQ('')
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Traslado ${branchName[from]} → ${branchName[to]}`}
      size="lg"
      footer={
        <Button
          icon={<Send className="size-4" />}
          disabled={!lines.length}
          loading={send.isPending}
          onClick={async () => {
            const n = await send.mutateAsync({ from, to, lines, userId: user!.id })
            toast.success(`${n} enviado. ${branchName[to]} lo ve "en camino" y debe confirmar al recibir.`)
            onClose()
          }}
        >
          Enviar {lines.reduce((a, l) => a + l.qty, 0)} unidades
        </Button>
      }
    >
      <div className="relative">
        <ScanBarcode className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-lila-500" />
        <input
          autoFocus
          value={q}
          onChange={e => setQ(e.target.value)}
          onKeyDown={async e => {
            if (e.key !== 'Enter') return
            const hit = await api.findByCode(q)
            if (hit) addLine(hit.variant.id, variantLabel(hit.product, hit.variant.name), hit.variant.stock[from])
            else if (matches.length === 1) addLine(matches[0].v.id, variantLabel(matches[0].p, matches[0].v.name), matches[0].v.stock[from])
          }}
          placeholder="Escanea cada producto que sale o búscalo por nombre…"
          className="h-11 w-full rounded-xl border-2 border-lila-200 pr-3 pl-11 font-semibold outline-none focus:border-lila-500"
        />
      </div>
      {matches.length > 0 && (
        <div className="mt-2 rounded-xl border border-line">
          {matches.map(({ p, v }) => (
            <button
              key={v.id}
              onClick={() => addLine(v.id, variantLabel(p, v.name), v.stock[from])}
              className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-lila-50 cursor-pointer"
            >
              <span className="font-semibold">{variantLabel(p, v.name)}</span>
              <span className="text-xs text-ink-soft">{v.stock[from]} disponibles</span>
            </button>
          ))}
        </div>
      )}
      <div className="mt-4 space-y-2">
        {lines.length === 0 && <p className="py-6 text-center text-sm text-ink-soft">Cada escaneo suma una unidad.</p>}
        {lines.map(l => (
          <div key={l.variantId} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2">
            <div className="flex-1 text-sm font-bold">{l.name}</div>
            <input
              type="number"
              min={1}
              max={l.max}
              value={l.qty}
              onChange={e => setLines(ls => ls.map(x => (x.variantId === l.variantId ? { ...x, qty: Math.min(x.max, Math.max(1, Number(e.target.value) || 1)) } : x)))}
              className="w-20 rounded-lg border border-line px-2 py-1 text-center font-bold"
            />
            <span className="w-24 text-xs text-ink-soft">de {l.max} en sede</span>
            <button onClick={() => setLines(ls => ls.filter(x => x.variantId !== l.variantId))} className="text-ink-soft hover:text-bad cursor-pointer" aria-label="Quitar">
              <Trash2 className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </Modal>
  )
}

/** Blind receiving: the person counts what arrived without seeing what was sent. */
function ReceiveTransfer({ transfer, onClose }: { transfer: Transfer; onClose: () => void }) {
  const { user } = useCurrentUser()
  const [count, setCount] = useState<Record<string, number>>({})
  const receive = useAction(api.receiveTransfer, [qk.transfers, qk.products, qk.audit])
  return (
    <Modal
      open
      onClose={onClose}
      title={`Recibir ${transfer.number}`}
      size="lg"
      footer={
        <Button
          icon={<PackageCheck className="size-4" />}
          loading={receive.isPending}
          onClick={async () => {
            const missing = await receive.mutateAsync({ id: transfer.id, received: count, userId: user!.id })
            if (missing) toast.error(`Faltan ${missing} unidades. Quedó registrado y se avisó a la dueña por Telegram.`)
            else toast.success('Traslado completo. Inventario actualizado en las dos sedes.')
            onClose()
          }}
        >
          Confirmar recepción
        </Button>
      }
    >
      <p className="mb-4 rounded-xl bg-lila-50 p-3 text-sm text-ink-soft">Cuenta lo que llegó y escribe la cantidad. No mostramos cuánto se envió para que el conteo sea real.</p>
      <div className="space-y-2">
        {transfer.lines.map(l => (
          <div key={l.variantId} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2">
            <div className="flex-1 text-sm font-bold">{l.name}</div>
            <Input
              inputMode="numeric"
              placeholder="0"
              value={count[l.variantId] ?? ''}
              onChange={e => setCount(c => ({ ...c, [l.variantId]: Number(e.target.value.replace(/\D/g, '')) || 0 }))}
              className="w-24 text-center font-bold"
            />
          </div>
        ))}
      </div>
      <Button variant="ghost" size="sm" className="mt-2" icon={<Plus className="size-4" />} onClick={() => setCount(Object.fromEntries(transfer.lines.map(l => [l.variantId, l.qtySent])))}>
        Demo: llenar como si llegó todo
      </Button>
    </Modal>
  )
}
