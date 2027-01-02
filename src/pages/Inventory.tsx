import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { AlertTriangle, Barcode, BadgePercent, CalendarX2, History, Pencil, Plus, Printer, Tags, Trash2 } from 'lucide-react'
import { api, staticData } from '@/lib/backend'
import { qk, useAction, useKardex, useProducts } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { branchName, dateOnly, dateTime, daysFromNow, money } from '@/lib/format'
import { activePromo, variantLabel } from '@/lib/pricing'
import { Barcode as BarcodeSvg } from '@/components/Barcode'
import { printPage } from '@/lib/external'
import type { KardexType, Product, Variant } from '@/lib/types'
import { ScanButton } from '@/components/CameraScanner'
import { Badge, Button, Card, Input, Modal, PageHeader, Segmented, Select, SkeletonRows, Stat, Table } from '@/components/ui'

type Filter = 'todos' | 'bajo' | 'vencer' | 'duplicados'
type StockFilter = 'todas' | 'armenia' | 'quimbaya' | 'sin'

/** Same text ignoring case, accents and extra spaces: "Shampoo  Aloe" = "shampoo aloe". */
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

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
  const [editing, setEditing] = useState<Product | 'new' | null>(null)
  const [shown, setShown] = useState(150)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const toggle = (id: string) =>
    setSelected(cur => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const [brand, setBrand] = useState<string>('')
  const [category, setCategory] = useState<string>('')
  const [stockIn, setStockIn] = useState<StockFilter>('todas')

  const listed = useMemo(() => (products.data ?? []).filter(p => !p.isService).flatMap(p => p.variants.map(v => ({ p, v }))), [products.data])
  const brands = useMemo(() => [...new Set(listed.map(r => r.p.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')), [listed])
  const categories = useMemo(() => [...new Set(listed.map(r => r.p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')), [listed])

  /**
   * Possible duplicates to clean up: a barcode used by more than one variant, or two variants
   * with the same name (ignoring case and accents). Each one gets the reason to show.
   */
  const duplicates = useMemo(() => {
    const byCode = new Map<string, string[]>()
    const byName = new Map<string, string[]>()
    for (const { p, v } of listed) {
      for (const b of v.barcodes) byCode.set(b, [...(byCode.get(b) ?? []), v.id])
      const key = norm(variantLabel(p, v.name))
      byName.set(key, [...(byName.get(key) ?? []), v.id])
    }
    const why = new Map<string, { group: string; reason: string }>()
    for (const [code, ids] of byCode) if (ids.length > 1) for (const id of ids) why.set(id, { group: `c:${code}`, reason: `Código ${code} repetido` })
    for (const [name, ids] of byName) if (ids.length > 1) for (const id of ids) if (!why.has(id)) why.set(id, { group: `n:${name}`, reason: 'Mismo nombre' })
    return why
  }, [listed])

  const rows = useMemo(() => {
    const term = norm(q)
    const out = listed
      .filter(({ p, v }) => !term || norm(`${p.name} ${p.brand} ${p.category} ${v.name} ${v.barcodes.join(' ')}`).includes(term))
      .filter(({ p }) => !brand || !brands.includes(brand) || p.brand === brand)
      .filter(({ p }) => !category || !categories.includes(category) || p.category === category)
      .filter(({ v }) =>
        stockIn === 'armenia' ? v.stock.armenia > 0 : stockIn === 'quimbaya' ? v.stock.quimbaya > 0 : stockIn === 'sin' ? v.stock.armenia <= 0 && v.stock.quimbaya <= 0 : true,
      )
      .filter(({ v }) => (filter === 'bajo' ? v.stock.armenia + v.stock.quimbaya <= v.minStock * 2 || v.stock.armenia < v.minStock || v.stock.quimbaya < v.minStock : true))
      .filter(({ v }) => (filter === 'vencer' ? v.lots.some(l => daysFromNow(l.expiresAt) <= 60) : true))
      .filter(({ v }) => (filter === 'duplicados' ? duplicates.has(v.id) : true))
    // Duplicates are shown next to each other.
    if (filter === 'duplicados') out.sort((a, b) => duplicates.get(a.v.id)!.group.localeCompare(duplicates.get(b.v.id)!.group))
    return out
  }, [listed, q, filter, brand, category, stockIn, duplicates, brands, categories])
  const filtered = !!(q || brand || category || stockIn !== 'todas' || filter !== 'todos')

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
          <div className="flex min-w-0 flex-1 basis-full gap-2 sm:basis-80">
            <div className="min-w-0 flex-1">
              <Input placeholder="Buscar producto, marca, categoría o código de barras…" value={q} onChange={e => setQ(e.target.value)} />
            </div>
            <ScanButton onCode={setQ} />
          </div>
          <div className="flex flex-wrap gap-2">
            {isOwner && filter === 'vencer' && rows.length > 0 && (
              <Button size="sm" icon={<BadgePercent className="size-4" />} onClick={() => setPromoOpen(true)}>
                Poner en promoción ({rows.length})
              </Button>
            )}
            <Button size="sm" variant="secondary" icon={<Tags className="size-4" />} disabled={!rows.length} onClick={() => setLabelsOpen(true)}>
              Etiquetas
            </Button>
            {isOwner && (
              <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
                Nuevo producto
              </Button>
            )}
          </div>
          <div className="flex w-full flex-wrap items-center gap-2">
            <Select
              className="w-full sm:min-w-48 sm:flex-1"
              value={brand && brands.includes(brand) ? brand : '__all'}
              onChange={v => setBrand(v === '__all' ? '' : v)}
              options={[{ value: '__all', label: 'Todas las marcas' }, ...brands.map(b => ({ value: b, label: b, hint: `${listed.filter(r => r.p.brand === b).length} referencias` }))]}
            />
            <Select
              className="w-full sm:min-w-48 sm:flex-1"
              value={category && categories.includes(category) ? category : '__all'}
              onChange={v => setCategory(v === '__all' ? '' : v)}
              options={[{ value: '__all', label: 'Todas las categorías' }, ...categories.map(c => ({ value: c, label: c }))]}
            />
            <Select<StockFilter>
              className="w-full sm:min-w-48 sm:flex-1"
              value={stockIn}
              onChange={setStockIn}
              options={[
                { value: 'todas', label: 'Con o sin stock' },
                { value: 'armenia', label: 'Con stock en Armenia' },
                { value: 'quimbaya', label: 'Con stock en Quimbaya' },
                { value: 'sin', label: 'Sin stock en ninguna sede' },
              ]}
            />
            <Segmented<Filter>
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'todos', label: 'Todos' },
                { value: 'bajo', label: 'Bajo stock' },
                { value: 'vencer', label: 'Por vencer' },
                { value: 'duplicados', label: `Duplicados (${duplicates.size})` },
              ]}
            />
          </div>
          <div className="flex min-h-8 w-full flex-wrap items-center justify-between gap-2 text-xs text-ink-soft">
            <span>
              {rows.length.toLocaleString('es-CO')} referencias
              {filter === 'duplicados' && ' · Las que comparten código de barras o tienen el mismo nombre aparecen juntas: edita o quita el código que sobra.'}
            </span>
            {filtered && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setQ('')
                  setBrand('')
                  setCategory('')
                  setStockIn('todas')
                  setFilter('todos')
                }}
              >
                Limpiar filtros
              </Button>
            )}
          </div>
        </div>
        {products.isLoading ? (
          <SkeletonRows rows={10} />
        ) : (
          <Table head={[
            ...(isOwner
              ? [
                  <input
                    key="all"
                    type="checkbox"
                    aria-label="Elegir todos los productos de la lista"
                    title="Elegir todos los productos de la lista (con los filtros actuales)"
                    className="size-4 accent-lila-600 cursor-pointer"
                    checked={rows.length > 0 && rows.every(r => selected.has(r.p.id))}
                    onChange={e => setSelected(e.target.checked ? new Set(rows.filter(r => !r.p.isService).map(r => r.p.id)) : new Set())}
                  />,
                ]
              : []),
            'Producto', 'Códigos de barra', 'Armenia', 'Quimbaya', 'Detal', 'Distribuidor', isOwner ? 'Costo / margen' : '', 'Vencimiento', '']}>
            {rows.slice(0, shown).map(({ p, v }) => {
              const lot = v.lots.slice().sort((a, b) => a.expiresAt.localeCompare(b.expiresAt))[0]
              const days = lot ? daysFromNow(lot.expiresAt) : null
              const margin = 1 - v.cost / (v.priceRetail / 1.19)
              return (
                <tr key={v.id} className={selected.has(p.id) ? 'bg-lila-50' : 'hover:bg-lila-50/50'}>
                  {isOwner && (
                    <td className="w-10 px-4 py-3">
                      {!p.isService && (
                        <input type="checkbox" aria-label={`Elegir ${variantLabel(p, v.name)}`} className="size-4 accent-lila-600 cursor-pointer" checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                      )}
                    </td>
                  )}
                  <td className="px-4 py-3">
                    <div className="font-bold">{variantLabel(p, v.name)}</div>
                    <div className="text-xs text-ink-soft">
                      {p.brand} · {p.category} · IVA {p.taxRate}%
                    </div>
                    {filter === 'duplicados' && duplicates.get(v.id) && <Badge tone="warn">{duplicates.get(v.id)!.reason}</Badge>}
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
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" icon={<History className="size-4" />} onClick={() => setKardexFor({ p, v })}>
                        Kardex
                      </Button>
                      {isOwner && (
                        <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={() => setEditing(p)}>
                          Editar
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </Table>
        )}
        {rows.length > shown && (
          <div className="border-t border-line p-4 text-center">
            <Button variant="ghost" onClick={() => setShown(n => n + 300)}>
              Ver más ({rows.length - shown} restantes)
            </Button>
          </div>
        )}
      </Card>
      {isOwner && selected.size > 0 && (
        <div className="pop-in fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 px-4 py-3 shadow-[0_-8px_24px_rgba(80,40,140,0.08)] backdrop-blur lg:left-64">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3">
            <div className="text-sm font-extrabold">{selected.size} productos elegidos</div>
            <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
              Quitar selección
            </Button>
            <Button variant="danger" className="ml-auto" icon={<Trash2 className="size-4" />} onClick={() => setBulkDeleting(true)}>
              Eliminar {selected.size} productos
            </Button>
          </div>
        </div>
      )}
      {bulkDeleting && (
        <BulkDeleteModal
          products={(products.data ?? []).filter(p => selected.has(p.id))}
          onClose={() => setBulkDeleting(false)}
          onDeleted={() => {
            setBulkDeleting(false)
            setSelected(new Set())
          }}
        />
      )}
      {editing && <ProductModal initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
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
      <div className="flex items-end gap-2">
        <Input
          className="flex-1"
          label="Escanea o escribe el nuevo código"
          autoFocus
          value={code}
          onChange={e => setCode(e.target.value.replace(/\s/g, ''))}
          onKeyDown={e => e.key === 'Enter' && code.length >= 6 && save()}
        />
        <ScanButton className="h-10" onCode={c => setCode(c.replace(/\s/g, ''))} />
      </div>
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

const emptyVariant = (productId: string): Variant => ({
  id: crypto.randomUUID(),
  productId,
  name: 'Única',
  barcodes: [],
  priceRetail: 0,
  priceWholesale: 0,
  cost: 0,
  stock: { armenia: 0, quimbaya: 0 },
  minStock: 2,
  lots: [],
})

/** Create or edit a product with its variants (tones, sizes, aromas). Owner only. */
function ProductModal({ initial, onClose }: { initial: Product | null; onClose: () => void }) {
  const { user } = useCurrentUser()
  const [p, setP] = useState<Product>(() => {
    if (initial) return structuredClone(initial)
    const id = crypto.randomUUID()
    return { id, name: '', brand: '', category: '', taxRate: 19, variants: [emptyVariant(id)] }
  })
  const save = useAction(() => api.saveProduct(p, user!.id), [qk.products, qk.audit])
  const setV = (i: number, patch: Partial<Variant>) => setP({ ...p, variants: p.variants.map((v, j) => (j === i ? { ...v, ...patch } : v)) })
  const num = (s: string) => Number(s.replace(/\D/g, '')) || 0
  const valid = p.name.trim() && p.variants.length > 0 && p.variants.every(v => v.name.trim() && v.priceRetail > 0)
  const [deleting, setDeleting] = useState(false)
  if (deleting && initial) return <DeleteProductModal product={initial} onClose={() => setDeleting(false)} onDeleted={onClose} />
  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={initial ? `Editar · ${initial.name}` : 'Nuevo producto'}
      footer={
        <>
          {initial && !initial.isService && (
            <Button variant="ghost" className="mr-auto text-bad" icon={<Trash2 className="size-4" />} onClick={() => setDeleting(true)}>
              Eliminar producto
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={save.isPending}
            disabled={!valid}
            onClick={async () => {
              try {
                await save.mutateAsync(undefined)
                toast.success('Producto guardado')
                onClose()
              } catch (err) {
                toast.error((err as Error).message)
              }
            }}
          >
            Guardar
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Input label="Nombre" value={p.name} onChange={e => setP({ ...p, name: e.target.value })} />
        <Input label="Marca" value={p.brand} onChange={e => setP({ ...p, brand: e.target.value })} />
        <Input label="Categoría" value={p.category} onChange={e => setP({ ...p, category: e.target.value })} />
        <div>
          <div className="mb-1 text-sm font-bold">IVA</div>
          <Segmented<string>
            value={String(p.taxRate)}
            onChange={v => setP({ ...p, taxRate: Number(v) })}
            options={[
              { value: '19', label: '19%' },
              { value: '5', label: '5%' },
              { value: '0', label: '0%' },
            ]}
          />
        </div>
      </div>
      <div className="mt-5 mb-2 flex items-center justify-between">
        <div className="font-extrabold">Variantes</div>
        <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setP({ ...p, variants: [...p.variants, emptyVariant(p.id)] })}>
          Agregar variante
        </Button>
      </div>
      <div className="space-y-3">
        {p.variants.map((v, i) => {
          const isNew = !initial?.variants.some(x => x.id === v.id)
          return (
            <div key={v.id} className="rounded-2xl border border-line p-3">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                <Input label="Variante (tono, tamaño…)" value={v.name} onChange={e => setV(i, { name: e.target.value })} />
                <div className="sm:col-span-2 lg:col-span-6">
                  <BarcodeChips codes={v.barcodes} onChange={barcodes => setV(i, { barcodes })} />
                </div>
                <Input
                  label="Precio detal (con IVA)"
                  inputMode="numeric"
                  value={v.priceRetail ? v.priceRetail.toLocaleString('es-CO') : ''}
                  onChange={e => setV(i, { priceRetail: num(e.target.value) })}
                />
                <Input
                  label="Precio distribuidor"
                  inputMode="numeric"
                  value={v.priceWholesale ? v.priceWholesale.toLocaleString('es-CO') : ''}
                  onChange={e => setV(i, { priceWholesale: num(e.target.value) })}
                />
                <Input label="Costo (sin IVA)" inputMode="numeric" value={v.cost ? v.cost.toLocaleString('es-CO') : ''} onChange={e => setV(i, { cost: num(e.target.value) })} />
                <Input label="Mínimo por sede" inputMode="numeric" value={String(v.minStock)} onChange={e => setV(i, { minStock: num(e.target.value) })} />
              </div>
              <div className="mt-3 flex flex-wrap items-end gap-3">
                {isNew ? (
                  <>
                    <div className="w-36">
                      <Input label="Inicial Armenia" inputMode="numeric" value={String(v.stock.armenia)} onChange={e => setV(i, { stock: { ...v.stock, armenia: num(e.target.value) } })} />
                    </div>
                    <div className="w-36">
                      <Input label="Inicial Quimbaya" inputMode="numeric" value={String(v.stock.quimbaya)} onChange={e => setV(i, { stock: { ...v.stock, quimbaya: num(e.target.value) } })} />
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-ink-soft">
                    Existencias: Armenia {v.stock.armenia} · Quimbaya {v.stock.quimbaya}. Cambian con ventas, compras, traslados y conteos.
                  </p>
                )}
                {isNew && p.variants.length > 1 && (
                  <Button size="sm" variant="ghost" className="ml-auto" icon={<Trash2 className="size-4" />} onClick={() => setP({ ...p, variants: p.variants.filter((_, j) => j !== i) })}>
                    Quitar
                  </Button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </Modal>
  )
}

/**
 * Every barcode of a variant as chips: scan or type one and press Enter to add it, ✕ to remove
 * it. A product without variations can have as many codes as its packages have had.
 */
function BarcodeChips({ codes, onChange }: { codes: string[]; onChange: (codes: string[]) => void }) {
  const [draft, setDraft] = useState('')
  const add = (raw: string) => {
    const news = raw.split(/[,\s]+/).map(c => c.trim()).filter(Boolean)
    if (!news.length) return
    onChange([...new Set([...codes, ...news])])
    setDraft('')
  }
  return (
    <div>
      <div className="mb-1 text-sm font-bold">Códigos de barras {codes.length > 1 && <span className="font-normal text-ink-soft">({codes.length})</span>}</div>
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-white p-1.5 focus-within:border-lila-400">
        {codes.map(c => (
          <span key={c} className="pop-in inline-flex items-center gap-1 rounded-lg bg-lila-50 px-2 py-1 font-mono text-xs text-lila-800">
            <Barcode className="size-3.5" />
            {c}
            <button type="button" aria-label={`Quitar el código ${c}`} onClick={() => onChange(codes.filter(x => x !== c))} className="ml-0.5 rounded p-0.5 text-ink-soft hover:bg-white hover:text-bad cursor-pointer">
              ×
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault()
              add(draft)
            }
          }}
          onBlur={() => add(draft)}
          placeholder={codes.length ? 'Agregar otro código…' : 'Escanea o escribe el código y Enter'}
          className="h-8 min-w-44 flex-1 bg-transparent px-1.5 text-sm outline-none"
        />
        <ScanButton className="h-8 shrink-0 px-2" onCode={c => add(c)} />
      </div>
      <p className="mt-1 text-xs text-ink-soft">Puedes poner varios códigos al mismo producto (por ejemplo, cuando el proveedor cambia el empaque). Cualquiera de ellos sirve para venderlo.</p>
    </div>
  )
}

/** Deleting a product: its units leave the inventory as an adjustment; old sales keep its name. */
function DeleteProductModal({ product, onClose, onDeleted }: { product: Product; onClose: () => void; onDeleted: () => void }) {
  const { user } = useCurrentUser()
  const [reason, setReason] = useState('')
  const del = useAction(api.deleteProduct, [qk.products, qk.audit])
  const arm = product.variants.reduce((a, v) => a + v.stock.armenia, 0)
  const qui = product.variants.reduce((a, v) => a + v.stock.quimbaya, 0)
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Eliminar producto"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="danger"
            loading={del.isPending}
            onClick={async () => {
              try {
                await del.mutateAsync({ productId: product.id, reason: reason.trim() || 'Producto eliminado', userId: user?.id })
                toast.success(`${product.name} eliminado`)
                onDeleted()
              } catch (e) {
                toast.error((e as Error).message)
              }
            }}
          >
            Sí, eliminar
          </Button>
        </>
      }
    >
      <div className="mb-2 font-bold">{product.name}</div>
      <ul className="mb-3 list-disc space-y-1 pl-5 text-sm text-ink-soft">
        <li>Deja de aparecer en el inventario y en la caja.</li>
        <li>Sus códigos de barras quedan libres para ponérselos a otro producto.</li>
        {arm + qui !== 0 ? (
          <li className="font-bold text-warn">
            Tiene {arm} en Armenia y {qui} en Quimbaya: esas unidades salen del inventario como ajuste (queda en el Kardex).
          </li>
        ) : (
          <li>No tiene unidades en ninguna sede.</li>
        )}
        <li>Las ventas, compras y reportes anteriores no cambian.</li>
      </ul>
      <p className="mb-3 text-xs text-ink-soft">Si es un duplicado con unidades, primero pasa esas unidades al producto bueno con Ajuste de inventario.</p>
      <Input label="Motivo" value={reason} onChange={e => setReason(e.target.value)} placeholder="Ej.: duplicado de otro producto" />
    </Modal>
  )
}

/** Deletes many products at once (sent in groups of 40), with a progress bar. */
function BulkDeleteModal({ products, onClose, onDeleted }: { products: Product[]; onClose: () => void; onDeleted: () => void }) {
  const { user } = useCurrentUser()
  const [reason, setReason] = useState('')
  const [progress, setProgress] = useState<number | null>(null)
  const del = useAction(api.deleteProducts, [qk.products, qk.audit])
  const arm = products.reduce((a, p) => a + p.variants.reduce((b, v) => b + v.stock.armenia, 0), 0)
  const qui = products.reduce((a, p) => a + p.variants.reduce((b, v) => b + v.stock.quimbaya, 0), 0)
  const withStock = products.filter(p => p.variants.some(v => v.stock.armenia || v.stock.quimbaya)).length
  const run = async () => {
    setProgress(0)
    try {
      const ids = products.map(p => p.id)
      for (let i = 0; i < ids.length; i += 40) {
        await del.mutateAsync({ productIds: ids.slice(i, i + 40), reason: reason.trim() || 'Ya no se vende', userId: user?.id })
        setProgress(Math.min(100, Math.round(((i + 40) / ids.length) * 100)))
      }
      toast.success(`${products.length} productos eliminados`)
      onDeleted()
    } catch (e) {
      toast.error((e as Error).message)
      setProgress(null)
    }
  }
  return (
    <Modal
      open
      onClose={progress === null ? onClose : () => undefined}
      size="md"
      title={`Eliminar ${products.length} productos`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={progress !== null}>
            Cancelar
          </Button>
          <Button variant="danger" loading={progress !== null} onClick={run}>
            {progress !== null ? `Eliminando… ${progress}%` : 'Sí, eliminar'}
          </Button>
        </>
      }
    >
      <ul className="mb-3 list-disc space-y-1 pl-5 text-sm text-ink-soft">
        <li>Dejan de aparecer en el inventario y en la caja, y sus códigos quedan libres.</li>
        {arm + qui !== 0 ? (
          <li className="font-bold text-warn">
            {withStock} de ellos tienen unidades ({arm} en Armenia y {qui} en Quimbaya): salen del inventario como ajuste (queda en el Kardex).
          </li>
        ) : (
          <li>Ninguno tiene unidades.</li>
        )}
        <li>Las ventas, compras y reportes anteriores no cambian.</li>
      </ul>
      <div className="mb-3 max-h-40 overflow-auto rounded-xl bg-muted p-2 text-xs">
        {products.map(p => (
          <div key={p.id}>{p.name}</div>
        ))}
      </div>
      <Input label="Motivo" value={reason} onChange={e => setReason(e.target.value)} placeholder="Ej.: ya no se vende" />
    </Modal>
  )
}
