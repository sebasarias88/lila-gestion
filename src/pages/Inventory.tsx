import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { AlertTriangle, Barcode, BadgePercent, CalendarX2, History, Plus, Printer, Tags } from 'lucide-react'
import { api, staticData } from '@/lib/mock/db'
import { qk, useAction, useKardex, useProducts } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { branchName, dateOnly, dateTime, daysFromNow, money } from '@/lib/format'
import { activePromo, variantLabel } from '@/lib/pricing'
import { Barcode as BarcodeSvg } from '@/components/Barcode'
import { printPage } from '@/lib/external'
import type { KardexType, Product, Variant } from '@/lib/types'
import { Badge, Button, Card, Input, Modal, PageHeader, Segmented, SkeletonRows, Stat, Table } from '@/components/ui'

type Filter = 'todos' | 'bajo' | 'vencer'

const kardexLabel: Record<KardexType, string> = {
  venta: 'Venta',
  compra: 'Compra',
  traslado_salida: 'Traslado enviado',
  traslado_entrada: 'Traslado recibido',
  ajuste: 'Ajuste',
  devolucion: 'Devolución',
  inicial: 'Saldo inicial',
}

export function InventoryPage() {
  const { isOwner } = useCurrentUser()
  const products = useProducts()
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('todos')
  const [kardexFor, setKardexFor] = useState<{ p: Product; v: Variant } | null>(null)
  const [barcodeFor, setBarcodeFor] = useState<{ p: Product; v: Variant } | null>(null)
  const [promoOpen, setPromoOpen] = useState(false)
  const [labelsOpen, setLabelsOpen] = useState(false)

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase()
    return (products.data ?? [])
      .filter(p => !p.isService)
      .flatMap(p => p.variants.map(v => ({ p, v })))
      .filter(({ p, v }) => !term || `${p.name} ${p.brand} ${v.name} ${v.barcodes.join(' ')}`.toLowerCase().includes(term))
      .filter(({ v }) => (filter === 'bajo' ? v.stock.armenia + v.stock.quimbaya <= v.minStock * 2 || v.stock.armenia < v.minStock || v.stock.quimbaya < v.minStock : true))
      .filter(({ v }) => (filter === 'vencer' ? v.lots.some(l => daysFromNow(l.expiresAt) <= 60) : true))
  }, [products.data, q, filter])

  const all = (products.data ?? []).filter(p => !p.isService).flatMap(p => p.variants)
  const value = all.reduce((a, v) => a + v.cost * (v.stock.armenia + v.stock.quimbaya), 0)
  const low = all.filter(v => v.stock.armenia < v.minStock || v.stock.quimbaya < v.minStock).length
  const expiring = all.filter(v => v.lots.some(l => daysFromNow(l.expiresAt) <= 60)).length

  return (
    <>
      <PageHeader title="Inventario" subtitle="Existencias por sede, varios códigos de barra por variante, vencimientos y el Kardex de cada movimiento." />
      <div className="mb-4 stat-grid grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <Stat label="Referencias" value={all.length} hint="Productos con sus variantes" />
        {isOwner && <Stat label="Valor del inventario" value={money(value)} hint="Al costo promedio, sin IVA" />}
        <Stat label="Bajo el mínimo" value={low} tone={low ? 'warn' : undefined} hint="En alguna de las sedes" />
        <Stat label="Por vencer (60 días)" value={expiring} tone={expiring ? 'bad' : undefined} hint="Sugerido: ponerlos en promoción" />
      </div>
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
          <div className="w-full sm:w-72">
            <Input placeholder="Buscar producto, marca o código…" value={q} onChange={e => setQ(e.target.value)} />
          </div>
          <div className="ml-auto flex flex-wrap gap-2">
            {isOwner && filter === 'vencer' && rows.length > 0 && (
              <Button size="sm" icon={<BadgePercent className="size-4" />} onClick={() => setPromoOpen(true)}>
                Poner en promoción ({rows.length})
              </Button>
            )}
            <Button size="sm" variant="secondary" icon={<Tags className="size-4" />} disabled={!rows.length} onClick={() => setLabelsOpen(true)}>
              Etiquetas
            </Button>
          </div>
          <Segmented<Filter>
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'todos', label: 'Todos' },
              { value: 'bajo', label: 'Bajo stock' },
              { value: 'vencer', label: 'Por vencer' },
            ]}
          />
        </div>
        {products.isLoading ? (
          <SkeletonRows rows={10} />
        ) : (
          <Table head={['Producto', 'Códigos de barra', 'Armenia', 'Quimbaya', 'Detal', 'Distribuidor', isOwner ? 'Costo / margen' : '', 'Vencimiento', '']}>
            {rows.map(({ p, v }) => {
              const lot = v.lots.slice().sort((a, b) => a.expiresAt.localeCompare(b.expiresAt))[0]
              const days = lot ? daysFromNow(lot.expiresAt) : null
              const margin = 1 - v.cost / (v.priceRetail / 1.19)
              return (
                <tr key={v.id} className="hover:bg-lila-50/50">
                  <td className="px-4 py-3">
                    <div className="font-bold">{variantLabel(p, v.name)}</div>
                    <div className="text-xs text-ink-soft">
                      {p.brand} · {p.category} · IVA {p.taxRate}%
                    </div>
                    {activePromo(v) > 0 && (
                      <Badge tone="bad">
                        Promo −{activePromo(v)}% hasta {dateOnly(v.promoUntil!)}
                      </Badge>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex max-w-56 flex-wrap gap-1">
                      {v.barcodes.map(b => (
                        <span key={b} className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px]">
                          {b}
                        </span>
                      ))}
                      <button
                        onClick={() => setBarcodeFor({ p, v })}
                        className="rounded-md border border-dashed border-lila-300 px-1.5 py-0.5 text-[11px] font-bold text-lila-600 hover:bg-lila-50 cursor-pointer"
                      >
                        + código
                      </button>
                    </div>
                  </td>
                  <StockCell n={v.stock.armenia} min={v.minStock} />
                  <StockCell n={v.stock.quimbaya} min={v.minStock} />
                  <td className="px-4 py-3 text-right tabular">{money(v.priceRetail)}</td>
                  <td className="px-4 py-3 text-right tabular">{money(v.priceWholesale)}</td>
                  <td className="px-4 py-3 text-right tabular">
                    {isOwner && (
                      <>
                        <div>{money(v.cost)}</div>
                        <div className="text-xs text-ok">{Math.round(margin * 100)}%</div>
                      </>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {lot && days !== null && days <= 60 ? (
                      <Badge tone={days <= 20 ? 'bad' : 'warn'}>
                        <CalendarX2 className="size-3" /> {days} días · {lot.qty} und
                      </Badge>
                    ) : (
                      <span className="text-xs text-ink-soft">{lot ? dateOnly(lot.expiresAt) : '—'}</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <Button size="sm" variant="ghost" icon={<History className="size-4" />} onClick={() => setKardexFor({ p, v })}>
                      Kardex
                    </Button>
                  </td>
                </tr>
              )
            })}
          </Table>
        )}
      </Card>
      {kardexFor && <KardexModal p={kardexFor.p} v={kardexFor.v} onClose={() => setKardexFor(null)} />}
      {promoOpen && <PromoModal variants={rows.map(r => r.v)} onClose={() => setPromoOpen(false)} />}
      {labelsOpen && <LabelsModal rows={rows.slice(0, 30)} onClose={() => setLabelsOpen(false)} />}
      {barcodeFor && <BarcodeModal p={barcodeFor.p} v={barcodeFor.v} onClose={() => setBarcodeFor(null)} />}
    </>
  )
}

function StockCell({ n, min }: { n: number; min: number }) {
  return (
    <td className="px-4 py-3 text-center">
      <span className={n === 0 ? 'font-extrabold text-bad' : n < min ? 'font-extrabold text-warn' : 'font-bold'}>{n}</span>
      {n < min && <AlertTriangle className="ml-1 inline size-3.5 text-warn" />}
    </td>
  )
}

/** Every movement of one variant: answers "where did those 5 units go?". */
function KardexModal({ p, v, onClose }: { p: Product; v: Variant; onClose: () => void }) {
  const kardex = useKardex(v.id)
  const userName = (id: string) => staticData.users.find(u => u.id === id)?.name ?? '—'
  return (
    <Modal open onClose={onClose} title={`Kardex · ${variantLabel(p, v.name)}`} size="xl">
      {kardex.isLoading ? (
        <SkeletonRows rows={5} />
      ) : (
        <Table head={['Fecha', 'Sede', 'Movimiento', 'Documento', 'Persona', 'Cantidad', 'Saldo']}>
          {(kardex.data ?? []).map(k => (
            <tr key={k.id}>
              <td className="px-4 py-2 whitespace-nowrap text-ink-soft">{dateTime(k.at)}</td>
              <td className="px-4 py-2">{branchName[k.branch]}</td>
              <td className="px-4 py-2 font-semibold">{kardexLabel[k.type]}</td>
              <td className="px-4 py-2">{k.ref}</td>
              <td className="px-4 py-2">{userName(k.userId)}</td>
              <td className={`px-4 py-2 text-right font-extrabold tabular ${k.qty < 0 ? 'text-bad' : 'text-ok'}`}>{k.qty > 0 ? `+${k.qty}` : k.qty}</td>
              <td className="px-4 py-2 text-right font-bold tabular">{k.balance}</td>
            </tr>
          ))}
        </Table>
      )}
    </Modal>
  )
}

function BarcodeModal({ p, v, onClose }: { p: Product; v: Variant; onClose: () => void }) {
  const { user } = useCurrentUser()
  const [code, setCode] = useState('')
  const add = useAction((c: string) => api.addBarcode(v.id, c, user!.id), [qk.products, qk.audit])
  const save = async () => {
    try {
      await add.mutateAsync(code.trim())
      toast.success('Código agregado. Ya se puede escanear en la caja.')
      setCode('')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title="Códigos de barra"
      size="sm"
      footer={
        <>
          <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => toast('En el sistema real imprime la etiqueta con su código para pegar en el producto.', { icon: '🏷️' })}>
            Imprimir etiqueta
          </Button>
          <Button icon={<Plus className="size-4" />} disabled={code.trim().length < 6} loading={add.isPending} onClick={save}>
            Agregar
          </Button>
        </>
      }
    >
      <div className="mb-3 font-bold">{variantLabel(p, v.name)}</div>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {v.barcodes.map(b => (
          <span key={b} className="inline-flex items-center gap-1 rounded-lg bg-muted px-2 py-1 font-mono text-xs">
            <Barcode className="size-3.5" />
            {b}
          </span>
        ))}
      </div>
      <Input
        label="Escanea o escribe el nuevo código"
        autoFocus
        value={code}
        onChange={e => setCode(e.target.value.replace(/\s/g, ''))}
        onKeyDown={e => e.key === 'Enter' && code.length >= 6 && save()}
      />
      <p className="mt-2 text-xs text-ink-soft">Cuando el proveedor cambia el empaque y llega con otro código, solo lo agregas aquí. Sin crear atributos ni productos nuevos.</p>
    </Modal>
  )
}

/** Expiring products: one click puts them on sale in the store and on the website. */
function PromoModal({ variants, onClose }: { variants: Variant[]; onClose: () => void }) {
  const { user } = useCurrentUser()
  const [pct, setPct] = useState(20)
  const [days, setDays] = useState(15)
  const set = useAction(api.setPromotion, [qk.products, qk.audit])
  return (
    <Modal
      open
      onClose={onClose}
      title="Promoción por vencimiento"
      size="sm"
      footer={
        <Button
          icon={<BadgePercent className="size-4" />}
          loading={set.isPending}
          onClick={async () => {
            await set.mutateAsync({ variantIds: variants.map(v => v.id), pct, days, userId: user!.id })
            toast.success(`${variants.length} productos en promoción. Ya salen con el descuento en la caja y en lilastore.com.co.`)
            onClose()
          }}
        >
          Activar promoción
        </Button>
      }
    >
      <p className="mb-3 text-sm text-ink-soft">{variants.length} productos vencen en los próximos 60 días. Mejor venderlos con descuento que perderlos.</p>
      <div className="mb-3 flex flex-wrap gap-2">
        {[10, 15, 20, 30, 40].map(n => (
          <button key={n} onClick={() => setPct(n)} className={`rounded-xl px-3 py-2 text-sm font-bold cursor-pointer ${pct === n ? 'bg-lila-600 text-white' : 'bg-muted hover:bg-lila-100'}`}>
            {n}%
          </button>
        ))}
      </div>
      <Input label="Días de la promoción" inputMode="numeric" value={days} onChange={e => setDays(Math.min(90, Number(e.target.value.replace(/\D/g, '')) || 1))} />
    </Modal>
  )
}

/** Printable price labels with a real EAN-13 barcode. */
function LabelsModal({ rows, onClose }: { rows: { p: Product; v: Variant }[]; onClose: () => void }) {
  return (
    <Modal
      open
      onClose={onClose}
      title={`Etiquetas (${rows.length})`}
      size="xl"
      footer={
        <Button icon={<Printer className="size-4" />} onClick={printPage}>
          Imprimir etiquetas
        </Button>
      }
    >
      <div className="print-labels grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {rows.map(({ p, v }) => (
          <div key={v.id} className="rounded-lg border border-dashed border-line bg-white p-2 text-center text-black">
            <div className="truncate text-[11px] font-bold">{variantLabel(p, v.name)}</div>
            <div className="text-sm font-black">
              {money(Math.round(v.priceRetail * (1 - activePromo(v) / 100)))}
              {activePromo(v) > 0 && <span className="ml-1 text-[10px] font-bold">−{activePromo(v)}%</span>}
            </div>
            {v.barcodes[0] && <BarcodeSvg code={v.barcodes[0]} height={36} />}
          </div>
        ))}
      </div>
    </Modal>
  )
}
