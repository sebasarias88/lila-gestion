import { useEffect, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { RotateCcw, Save, ScanBarcode } from 'lucide-react'
import { api } from '@/lib/backend'
import { qk, useAction, useProducts } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { branchName, money } from '@/lib/format'
import { variantLabel } from '@/lib/pricing'
import type { BranchId } from '@/lib/types'
import { Badge, Button, Card, Input, PageHeader, Segmented, Select, SkeletonRows, cx } from '@/components/ui'

type Mode = 'dejar' | 'sumar'
const PAGE = 100
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

/** Pending changes survive a reload, per branch, so a long session of updates is never lost. */
const draftKey = (b: BranchId) => `lila.stock-adjust.${b}`
const loadDraft = (b: BranchId): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(draftKey(b)) ?? '{}')
  } catch {
    return {}
  }
}

/**
 * Ajuste de inventario: the owner finds products by brand, category, name, price or barcode and
 * types the quantity she has (or the units that just arrived). Scanning a barcode in "Sumar
 * llegada" adds one unit each time. Everything is saved together as one adjustment.
 */
export function StockAdjustPage() {
  const { branch } = useCurrentUser()
  const products = useProducts()
  const [q, setQ] = useState('')
  const [brand, setBrand] = useState('')
  const [category, setCategory] = useState('')
  const [mode, setMode] = useState<Mode>('dejar')
  const [onlyChanged, setOnlyChanged] = useState(false)
  const [shown, setShown] = useState(PAGE)
  const [values, setValues] = useState<Record<string, string>>(() => loadDraft(branch))
  const [reason, setReason] = useState('')
  const inputs = useRef(new Map<string, HTMLInputElement>())
  const save = useAction(api.adjustStock, [qk.products, qk.counts, qk.audit])

  useEffect(() => setValues(loadDraft(branch)), [branch])
  useEffect(() => {
    try {
      localStorage.setItem(draftKey(branch), JSON.stringify(values))
    } catch {
      /* private mode: the draft just isn't kept */
    }
  }, [values, branch])

  const all = useMemo(
    () =>
      (products.data ?? [])
        .filter(p => !p.isService)
        .flatMap(p => p.variants.map(v => ({ p, v, label: variantLabel(p, v.name), text: norm(`${p.name} ${v.name} ${p.brand} ${p.category} ${v.barcodes.join(' ')} ${v.priceRetail}`) }))),
    [products.data],
  )
  const brands = useMemo(() => [...new Set(all.map(r => r.p.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')), [all])
  const categories = useMemo(() => [...new Set(all.map(r => r.p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')), [all])

  // The quantity each changed product will be left with.
  const finalOf = (variantId: string, current: number) => {
    const raw = values[variantId]
    if (raw === undefined || raw === '') return null
    return mode === 'sumar' ? current + Number(raw) : Number(raw)
  }
  const changes = all
    .map(r => ({ r, current: r.v.stock[branch], next: finalOf(r.v.id, r.v.stock[branch]) }))
    .filter((c): c is typeof c & { next: number } => c.next !== null && c.next !== c.current)
  const up = changes.reduce((a, c) => a + Math.max(0, c.next - c.current), 0)
  const down = changes.reduce((a, c) => a + Math.max(0, c.current - c.next), 0)

  const rows = useMemo(() => {
    const term = norm(q)
    return all
      .filter(r => !term || r.text.includes(term))
      .filter(r => !brand || r.p.brand === brand)
      .filter(r => !category || r.p.category === category)
      .filter(r => !onlyChanged || (values[r.v.id] ?? '') !== '')
  }, [all, q, brand, category, onlyChanged, values])

  useEffect(() => setShown(PAGE), [q, brand, category, onlyChanged])

  const setValue = (id: string, v: string) => setValues(cur => ({ ...cur, [id]: v.replace(/\D/g, '') }))

  // Enter on an exact barcode: in "Sumar llegada" adds one unit, otherwise jumps to its quantity.
  const onScan = () => {
    const code = q.trim()
    if (!code) return
    const hit = all.filter(r => r.v.barcodes.includes(code))
    if (hit.length !== 1) return
    const id = hit[0].v.id
    if (mode === 'sumar') {
      setValues(cur => ({ ...cur, [id]: String(Number(cur[id] || 0) + 1) }))
      toast.success(`+1 ${hit[0].label}`, { duration: 1200 })
      setQ('')
    } else setTimeout(() => inputs.current.get(id)?.focus(), 50)
  }

  const switchMode = (m: Mode) => {
    if (Object.values(values).some(v => v !== '') && !confirm('Al cambiar el modo se borran las cantidades escritas. ¿Continuar?')) return
    setValues({})
    setMode(m)
  }

  const submit = async () => {
    try {
      const r = await save.mutateAsync({ branch, reason, lines: changes.map(c => ({ variantId: c.r.v.id, qty: c.next })) })
      toast.success(`Ajuste ${r.number} guardado: ${r.products} productos en ${branchName[branch]}`)
      setValues({})
      setReason('')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="pb-28">
      <PageHeader
        title="Ajuste de inventario"
        subtitle={`Busca por marca, categoría, nombre, precio o código y escribe la cantidad. Se ajusta la sede ${branchName[branch]} (cámbiala arriba). Lo que llega con factura del proveedor va por Compras, para que quede el costo y el IVA.`}
      />
      <Card className="mb-4 space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 basis-full sm:basis-80">
            <ScanBarcode className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-lila-500" />
            <input
              value={q}
              onChange={e => setQ(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && onScan()}
              placeholder="Escanea o busca por nombre, marca, categoría, precio o código…"
              className="h-11 w-full rounded-xl border border-line bg-white pr-3 pl-10 text-sm outline-none focus:border-lila-400"
            />
          </div>
          <Segmented<Mode>
            value={mode}
            onChange={switchMode}
            options={[
              { value: 'dejar', label: 'Dejar en (cantidad total)' },
              { value: 'sumar', label: 'Sumar llegada' },
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            className="w-full sm:min-w-48 sm:flex-1"
            value={brand || '__all'}
            onChange={v => setBrand(v === '__all' ? '' : v)}
            options={[{ value: '__all', label: 'Todas las marcas' }, ...brands.map(b => ({ value: b, label: b }))]}
          />
          <Select
            className="w-full sm:min-w-48 sm:flex-1"
            value={category || '__all'}
            onChange={v => setCategory(v === '__all' ? '' : v)}
            options={[{ value: '__all', label: 'Todas las categorías' }, ...categories.map(c => ({ value: c, label: c }))]}
          />
          <Segmented<'todos' | 'cambiados'>
            value={onlyChanged ? 'cambiados' : 'todos'}
            onChange={v => setOnlyChanged(v === 'cambiados')}
            options={[
              { value: 'todos', label: 'Todos' },
              { value: 'cambiados', label: `Cambiados (${changes.length})` },
            ]}
          />
        </div>
        <p className="text-xs text-ink-soft">
          {rows.length.toLocaleString('es-CO')} productos ·{' '}
          {mode === 'dejar'
            ? 'Escribe cuántas unidades hay en total. Deja vacío lo que no cambia.'
            : 'Escribe cuántas unidades llegaron (se suman a lo que hay) o escanea cada unidad.'}
        </p>
      </Card>

      <Card className="overflow-hidden">
        {products.isLoading ? (
          <SkeletonRows rows={8} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left text-xs font-bold text-ink-soft uppercase">
                <tr>
                  <th className="px-4 py-3">Producto</th>
                  <th className="px-4 py-3">Código</th>
                  <th className="px-4 py-3 text-right">Precio</th>
                  <th className="px-4 py-3 text-center">Hay en {branchName[branch]}</th>
                  <th className="px-4 py-3 text-center">{mode === 'dejar' ? 'Dejar en' : 'Llegaron'}</th>
                  <th className="px-4 py-3 text-center">Queda</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.slice(0, shown).map(({ p, v, label }) => {
                  const current = v.stock[branch]
                  const next = finalOf(v.id, current)
                  const changed = next !== null && next !== current
                  return (
                    <tr key={v.id} className={cx(changed && 'bg-lila-50/60')}>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold">{label}</div>
                        <div className="text-xs text-ink-soft">
                          {p.brand} · {p.category}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs">{v.barcodes[0] ?? '—'}</td>
                      <td className="px-4 py-2.5 text-right tabular">{money(v.priceRetail)}</td>
                      <td className="px-4 py-2.5 text-center font-bold tabular">{current}</td>
                      <td className="px-4 py-2.5 text-center">
                        <input
                          ref={el => {
                            if (el) inputs.current.set(v.id, el)
                            else inputs.current.delete(v.id)
                          }}
                          inputMode="numeric"
                          value={values[v.id] ?? ''}
                          placeholder={mode === 'dejar' ? String(current) : '0'}
                          onChange={e => setValue(v.id, e.target.value)}
                          onFocus={e => e.target.select()}
                          className="h-10 w-20 rounded-lg border border-line text-center font-bold outline-none placeholder:font-normal placeholder:text-ink-soft/60 focus:border-lila-500 focus:ring-2 focus:ring-lila-100"
                        />
                      </td>
                      <td className="px-4 py-2.5 text-center tabular">
                        {changed ? (
                          <Badge tone={next! > current ? 'ok' : 'warn'}>
                            {next} ({next! > current ? '+' : ''}
                            {next! - current})
                          </Badge>
                        ) : (
                          <span className="text-ink-soft">—</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!rows.length && <p className="py-8 text-center text-sm text-ink-soft">No hay productos con esos filtros.</p>}
            {rows.length > shown && (
              <div className="p-4 text-center">
                <Button variant="secondary" onClick={() => setShown(s => s + PAGE)}>
                  Ver más ({rows.length - shown} restantes)
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>

      {changes.length > 0 && (
        <div className="pop-in fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 px-4 py-3 shadow-[0_-8px_24px_rgba(80,40,140,0.08)] backdrop-blur lg:left-64">
          <div className="mx-auto flex max-w-6xl flex-wrap items-end gap-3">
            <div className="text-sm">
              <div className="font-extrabold">
                {changes.length} productos cambiados · {branchName[branch]}
              </div>
              <div className="text-ink-soft">
                <span className="text-ok">+{up}</span> / <span className="text-bad">−{down}</span> unidades
              </div>
            </div>
            <Input label="Motivo" value={reason} onChange={e => setReason(e.target.value)} placeholder="Ej.: llegó pedido Trendy, organización de stock" className="min-w-60 flex-1" />
            <Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={() => confirm('¿Borrar todas las cantidades escritas?') && setValues({})}>
              Borrar
            </Button>
            <Button icon={<Save className="size-4" />} loading={save.isPending} disabled={!reason.trim() || changes.length > 300} onClick={submit}>
              Guardar ajuste
            </Button>
          </div>
          {changes.length > 300 && <p className="mx-auto mt-1 max-w-6xl text-xs text-bad">Guarda máximo 300 productos por ajuste: filtra por marca y guarda por partes.</p>}
        </div>
      )}
    </div>
  )
}
