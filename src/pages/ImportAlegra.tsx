import { useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { AlertTriangle, CheckCircle2, FileUp, Loader2, PackageOpen, Upload } from 'lucide-react'
import { Badge, Button, Card, PageHeader, Segmented, Table } from '@/components/ui'
import { api, mode } from '@/lib/backend'
import { qk, useProducts } from '@/lib/queries'
import { useQueryClient } from '@tanstack/react-query'
import { convertAlegraItems, readStockRows, rowsToObjects, variantIdsOf, type AlegraImport, type StockFile, type StockRow } from '@/features/import/alegra'
import { downloadCsv } from '@/lib/csv'
import type { BranchId } from '@/lib/types'
import { money } from '@/lib/format'

type FileInfo = { name: string; rows: number; columns: string[] }

const SAMPLE = {
  products: 1801,
  priceLists: ['DETAL', 'DISTRIBUIDOR'],
  warehouses: ['ARMENIA (sede cerrada)', 'ARMENIA 2', 'QUIMBAYA'],
  receivables: { docs: 12, total: 1903185 },
  payables: { docs: 10, total: 17131120 },
}

/** Reads the header and counts rows of a CSV exported from Alegra (Excel → Guardar como CSV). */
async function readCsv(file: File): Promise<FileInfo> {
  const text = await file.text()
  const lines = text.split(/\r?\n/).filter(l => l.trim())
  const sep = (lines[0]?.match(/;/g)?.length ?? 0) > (lines[0]?.match(/,/g)?.length ?? 0) ? ';' : ','
  return {
    name: file.name,
    rows: Math.max(0, lines.length - 1),
    columns: (lines[0] ?? '')
      .split(sep)
      .map(c => c.replace(/"/g, '').trim())
      .slice(0, 12),
  }
}

const checks = [
  { tone: 'ok' as const, title: 'Variantes agrupadas', text: 'Alegra guarda cada tono o aroma como un ítem aparte ("ACEITE EOS / PINK CHAMPAGNE"). Se agrupan en un solo producto con sus variantes.' },
  { tone: 'ok' as const, title: 'Precios con IVA', text: 'Alegra guarda los precios sin IVA (ej. $35.294). Se convierten al precio final que ve el cliente ($42.000).' },
  {
    tone: 'warn' as const,
    title: 'Productos con impuesto "Ninguno"',
    text: 'Algunos productos no tienen IVA configurado (ej. Aceite EOS). Quedan con 19% por defecto y la lista va a la contadora para confirmar.',
  },
  {
    tone: 'ok' as const,
    title: 'Códigos de barras',
    text: 'En Alegra están en Campos adicionales → "Código de barras" (no en Referencia). Se importan desde ese campo. Los productos que no tengan se pueden escanear después o se les genera etiqueta.',
  },
  { tone: 'warn' as const, title: 'Bodega ARMENIA 2', text: 'La sede cerró. Sus existencias se suman a Armenia (confírmalo con Diana).' },
  {
    tone: 'ok' as const,
    title: 'Fiados y cuentas por pagar',
    text: `${SAMPLE.receivables.docs} fiados por $1.903.185 y ${SAMPLE.payables.docs} cuentas por pagar a proveedores por $17.131.120 entran con su saldo.`,
  },
]

export function ImportAlegraPage() {
  return mode === 'demo' ? <DemoImport /> : <RealImport />
}

function DemoImport() {
  const ref = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<FileInfo[]>([])
  const [step, setStep] = useState<'upload' | 'review' | 'importing' | 'done'>('upload')
  const [progress, setProgress] = useState(0)

  const run = () => {
    setStep('importing')
    let p = 0
    const t = setInterval(() => {
      p += 7 + Math.random() * 9
      setProgress(Math.min(100, Math.round(p)))
      if (p >= 100) {
        clearInterval(t)
        setStep('done')
        toast.success('Importación terminada')
      }
    }, 220)
  }

  return (
    <>
      <PageHeader title="Traer los datos de Alegra" subtitle="Productos, precios, existencias por sede, clientes y saldos pendientes. Para que Diana no empiece de cero el día que apague Alegra." />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_380px]">
        <Card className="p-4 sm:p-5">
          {step === 'upload' && (
            <div className="space-y-4">
              <div className="rounded-2xl border-2 border-dashed border-lila-200 p-4 text-center sm:p-8">
                <FileUp className="mx-auto mb-2 size-8 text-lila-500" />
                <div className="font-bold">Sube los archivos exportados de Alegra</div>
                <p className="mx-auto mt-1 max-w-md text-sm text-ink-soft">Ítems de venta, Contactos y Cuentas por cobrar. En Alegra se exportan a Excel; guárdalos como CSV.</p>
                <input
                  ref={ref}
                  type="file"
                  accept=".csv,.txt"
                  multiple
                  hidden
                  onChange={async e => {
                    const list = Array.from(e.target.files ?? [])
                    setFiles(await Promise.all(list.map(readCsv)))
                    e.target.value = ''
                  }}
                />
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <Button variant="secondary" icon={<Upload className="size-4" />} onClick={() => ref.current?.click()}>
                    Elegir archivos
                  </Button>
                  <Button icon={<PackageOpen className="size-4" />} onClick={() => setStep('review')}>
                    Usar los datos de la cuenta de Alegra
                  </Button>
                </div>
              </div>
              {files.map(f => (
                <div key={f.name} className="rounded-xl bg-muted p-3 text-sm">
                  <div className="font-bold">
                    {f.name} · {f.rows.toLocaleString('es-CO')} filas
                  </div>
                  <div className="text-xs text-ink-soft">Columnas: {f.columns.join(', ')}</div>
                </div>
              ))}
              {files.length > 0 && <Button onClick={() => setStep('review')}>Revisar antes de importar</Button>}
            </div>
          )}
          {step === 'review' && (
            <div className="space-y-3">
              <div className="font-extrabold">Revisión antes de importar</div>
              {checks.map(c => (
                <div key={c.title} className="flex gap-3 rounded-xl border border-line p-3 text-sm">
                  {c.tone === 'ok' ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-ok" /> : <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warn" />}
                  <div>
                    <div className="font-bold">{c.title}</div>
                    <div className="text-ink-soft">{c.text}</div>
                  </div>
                </div>
              ))}
              <div className="flex gap-2 pt-2">
                <Button variant="secondary" onClick={() => setStep('upload')}>
                  Volver
                </Button>
                <Button onClick={run}>Importar todo</Button>
              </div>
            </div>
          )}
          {step === 'importing' && (
            <div className="py-10 text-center">
              <Loader2 className="mx-auto mb-3 size-8 animate-spin text-lila-600" />
              <div className="font-bold">Importando… {progress}%</div>
              <div className="mx-auto mt-3 h-2.5 max-w-sm rounded-full bg-muted">
                <div className="h-full rounded-full bg-lila-500 transition-all" style={{ width: `${progress}%` }} />
              </div>
            </div>
          )}
          {step === 'done' && (
            <div className="py-10 text-center">
              <CheckCircle2 className="mx-auto mb-3 size-10 text-ok" />
              <div className="text-lg font-extrabold">Listo para apagar Alegra</div>
              <p className="mx-auto mt-1 max-w-sm text-sm text-ink-soft">En el demo no se reemplazan los datos de prueba. En el sistema real, aquí ya estaría todo su catálogo, clientes y saldos.</p>
            </div>
          )}
        </Card>
        <Card className="space-y-3 p-4 text-sm sm:p-5">
          <div className="font-extrabold">Lo que hay hoy en Alegra</div>
          <div className="flex justify-between">
            <span>Productos activos</span>
            <b>{SAMPLE.products.toLocaleString('es-CO')}</b>
          </div>
          <div className="flex justify-between">
            <span>Listas de precios</span>
            <span>{SAMPLE.priceLists.join(' y ')}</span>
          </div>
          <div>
            <span>Bodegas</span>
            <div className="mt-1 flex flex-wrap gap-1">
              {SAMPLE.warehouses.map(w => (
                <Badge key={w}>{w}</Badge>
              ))}
            </div>
          </div>
          <div className="flex justify-between">
            <span>Fiados por cobrar</span>
            <b>$1.903.185</b>
          </div>
          <div className="flex justify-between">
            <span>Por pagar a proveedores</span>
            <b>$17.131.120</b>
          </div>
          <p className="text-xs text-ink-soft">Tomado de la revisión de la cuenta de Alegra (27 nov 2026).</p>
        </Card>
      </div>
    </>
  )
}

/**
 * Real migration: the owner uploads the "Ítems de venta" Excel exported from Alegra.
 * It is read in the browser, shown for review and sent in parts of 100 products.
 * Importing the same file again updates prices and barcodes without duplicating.
 */
function RealImport() {
  const ref = useRef<HTMLInputElement>(null)
  const qc = useQueryClient()
  const [reading, setReading] = useState(false)
  const [data, setData] = useState<AlegraImport | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [done, setDone] = useState(false)

  const read = async (file: File) => {
    setReading(true)
    setDone(false)
    try {
      const { readSheet } = await import('read-excel-file/browser')
      const rows = (await readSheet(file)) as unknown[][]
      const result = await convertAlegraItems(rowsToObjects(rows))
      if (!result.products.length) throw new Error('No encontré productos activos. ¿Es el archivo de Ítems de venta de Alegra?')
      setData(result)
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo leer el archivo')
    } finally {
      setReading(false)
    }
  }

  const run = async () => {
    if (!data) return
    setProgress(0)
    try {
      for (let i = 0; i < data.products.length; i += 100) {
        await api.importCatalog(data.products.slice(i, i + 100))
        setProgress(Math.min(100, Math.round(((i + 100) / data.products.length) * 100)))
      }
      await qc.invalidateQueries({ queryKey: qk.products })
      setDone(true)
      toast.success('Productos importados')
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setProgress(null)
    }
  }

  const variants = data?.products.reduce((a, p) => a + p.variants.length, 0) ?? 0
  return (
    <>
      <PageHeader title="Traer datos de Alegra" subtitle="Sube el Excel de Ítems de venta que exporta Alegra. Se revisa aquí antes de guardar nada." />
      <Card className="p-4 sm:p-5">
        <input ref={ref} type="file" accept=".xlsx" className="hidden" onChange={e => e.target.files?.[0] && read(e.target.files[0])} />
        <div className="rounded-2xl border-2 border-dashed border-lila-200 p-4 text-center sm:p-8">
          <FileUp className="mx-auto mb-2 size-8 text-lila-500" />
          <div className="font-bold">Excel de Ítems de venta (.xlsx)</div>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-soft">En Alegra: Inventario → Ítems de venta → ⋮ → Exportar listado → Excel.</p>
          <Button className="mt-3" variant="secondary" loading={reading} icon={<Upload className="size-4" />} onClick={() => ref.current?.click()}>
            Elegir archivo
          </Button>
        </div>
      </Card>
      {data && (
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[1fr_360px]">
          <Card>
            <div className="border-b border-line p-4 font-extrabold">Vista previa (primeros 40)</div>
            <Table head={['Producto', 'Variantes', 'IVA', 'Detal', 'Distribuidor', 'Costo', 'Códigos']}>
              {data.products.slice(0, 40).map(p => (
                <tr key={p.id}>
                  <td className="px-4 py-2">
                    <div className="font-bold">{p.name}</div>
                    <div className="text-xs text-ink-soft">{p.brand}</div>
                  </td>
                  <td className="px-4 py-2 text-xs">{p.variants.map(v => v.name).join(', ')}</td>
                  <td className="px-4 py-2">{p.taxRate}%</td>
                  <td className="px-4 py-2 text-right tabular">{money(p.variants[0].priceRetail)}</td>
                  <td className="px-4 py-2 text-right tabular">{money(p.variants[0].priceWholesale)}</td>
                  <td className="px-4 py-2 text-right tabular">{money(p.variants[0].cost)}</td>
                  <td className="px-4 py-2 font-mono text-xs">{p.variants[0].barcodes.join(' ') || '—'}</td>
                </tr>
              ))}
            </Table>
          </Card>
          <Card className="space-y-3 p-4 text-sm sm:p-5">
            <div className="font-extrabold">Resumen</div>
            <div className="flex items-center gap-2">
              <PackageOpen className="size-4 text-lila-600" /> {data.products.length} productos con {variants} variantes
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-ok" /> {data.inactive} ítems inactivos no se traen
            </div>
            <div className="flex items-center gap-2">
              <AlertTriangle className="size-4 text-warn" /> {data.noBarcode} variantes sin código de barras
            </div>
            {data.noTax.length > 0 && (
              <div className="rounded-xl bg-warn-soft p-3">
                <div className="font-bold">{data.noTax.length} sin IVA en Alegra (quedan con 19%)</div>
                <div className="mt-1 max-h-32 overflow-auto text-xs text-ink-soft">{data.noTax.join(' · ')}</div>
              </div>
            )}
            <p className="text-xs text-ink-soft">Las existencias se cargan abajo, con el reporte de inventario por bodega.</p>
            {done ? (
              <Badge tone="ok">Importación terminada</Badge>
            ) : (
              <Button className="w-full" loading={progress !== null} onClick={run}>
                {progress !== null ? `Importando… ${progress}%` : `Importar ${data.products.length} productos`}
              </Button>
            )}
            {progress !== null && <Loader2 className="mx-auto size-4 animate-spin text-lila-600" />}
          </Card>
        </div>
      )}
      <StockImport />
    </>
  )
}

type Target = BranchId | 'skip'
type Loaded = { file: string; data: StockFile; target: Target }
type Line = { variantId: string; branch: BranchId; qty: number; cost: number; name: string }

/**
 * Opening stock. Each file is Alegra's "Valor de inventario" filtered by one warehouse; the owner says
 * to which branch it goes (two warehouses can go to the same branch: they add up). Only active items
 * of Alegra are loaded by default; inactive duplicates that still show units are listed apart.
 */
function StockImport() {
  const ref = useRef<HTMLInputElement>(null)
  const qc = useQueryClient()
  const products = useProducts()
  const [files, setFiles] = useState<Loaded[]>([])
  const [reading, setReading] = useState(false)
  const [withInactive, setWithInactive] = useState(false)
  const [withCost, setWithCost] = useState(true)
  const [plan, setPlan] = useState<{ lines: Line[]; unmatched: StockRow[]; inactive: (StockRow & { warehouse: string })[]; negatives: (StockRow & { warehouse: string })[]; zeroed: number } | null>(
    null,
  )
  const [progress, setProgress] = useState<number | null>(null)
  const [done, setDone] = useState<{ moved: number; costs: number } | null>(null)

  const read = async (list: FileList) => {
    setReading(true)
    setDone(null)
    try {
      const { readSheet } = await import('read-excel-file/browser')
      const added: Loaded[] = []
      for (const file of Array.from(list)) {
        const data = readStockRows((await readSheet(file)) as unknown[][])
        added.push({ file: file.name, data, target: 'skip' })
      }
      setFiles(fs => {
        const all = [...fs.filter(f => !added.some(a => a.data.warehouse === f.data.warehouse)), ...added]
        // ARMENIA 2 is the store that stays open; the old ARMENIA warehouse was closed.
        return all.map(f => ({
          ...f,
          target: f.target !== 'skip' ? f.target : f.data.warehouse.toUpperCase().includes('QUIMBAYA') ? 'quimbaya' : f.data.warehouse.toUpperCase() === 'ARMENIA 2' ? 'armenia' : 'skip',
        }))
      })
      setPlan(null)
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo leer el archivo')
    } finally {
      setReading(false)
    }
  }

  const prepare = () =>
    buildPlan().catch(err => {
      toast.error((err as Error).message || 'No se pudo revisar el inventario')
    })

  const buildPlan = async () => {
    const catalog = products.data ?? []
    const byId = new Map(catalog.flatMap(p => p.variants.map(v => [v.id, { p, v }] as const)))
    const byCode = new Map(catalog.flatMap(p => p.variants.flatMap(v => v.barcodes.map(c => [c, { p, v }] as const))))
    const sum = new Map<string, Line>()
    const unmatched: StockRow[] = []
    const inactive: (StockRow & { warehouse: string })[] = []
    const negatives: (StockRow & { warehouse: string })[] = []
    // Every product of the catalog starts at 0 in the branches being loaded, so what is not in the files ends at 0.
    const branches = [...new Set(files.filter(f => f.target !== 'skip').map(f => f.target as BranchId))]
    for (const b of branches) for (const [id, { p, v }] of byId) if (!p.isService) sum.set(`${id}|${b}`, { variantId: id, branch: b, qty: 0, cost: 0, name: `${p.name} ${v.name}` })
    for (const f of files) {
      if (f.target === 'skip') continue
      for (const r of f.data.rows) {
        if (!r.active) {
          if (r.qty !== 0) inactive.push({ ...r, warehouse: f.data.warehouse })
          if (!withInactive) continue
        }
        if (r.qty < 0) negatives.push({ ...r, warehouse: f.data.warehouse })
        let hit = null
        for (const id of await variantIdsOf(r.name)) if (byId.has(id)) hit = byId.get(id)!
        if (!hit && /^\d{8,}$/.test(r.reference)) hit = byCode.get(r.reference) ?? null
        if (!hit) {
          if (r.qty > 0 && r.active) unmatched.push(r)
          continue
        }
        const key = `${hit.v.id}|${f.target}`
        const cur = sum.get(key)
        if (!cur) continue // services (fletes) have no stock
        cur.qty += Math.max(0, r.qty)
        if (r.active && r.cost > 0) cur.cost = r.cost
      }
    }
    const lines = [...sum.values()]
    setPlan({ lines, unmatched, inactive, negatives, zeroed: lines.filter(l => l.qty === 0).length })
  }

  const run = async () => {
    if (!plan) return
    setProgress(0)
    let moved = 0
    let costs = 0
    try {
      const lines = plan.lines.map(l => ({ variantId: l.variantId, branch: l.branch, qty: l.qty, ...(withCost && l.cost ? { cost: l.cost } : {}) }))
      const step = 120
      for (let i = 0; i < lines.length; i += step) {
        const r = await api.loadStock(lines.slice(i, i + step))
        moved += r.moved
        costs += r.costs
        setProgress(Math.min(100, Math.round(((i + step) / lines.length) * 100)))
      }
      await qc.invalidateQueries({ queryKey: qk.products })
      setDone({ moved, costs })
      toast.success('Inventario cargado')
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setProgress(null)
    }
  }

  const units = (b: BranchId) => plan?.lines.filter(l => l.branch === b).reduce((a, l) => a + l.qty, 0) ?? 0
  const downloadList = (name: string, rows: (StockRow & { warehouse?: string })[]) =>
    downloadCsv(
      name,
      ['Bodega', 'Ítem', 'Referencia', 'Cantidad', 'Costo promedio'],
      rows.map(r => [r.warehouse ?? '', r.name, r.reference, r.qty, Math.round(r.cost)]),
    )

  return (
    <Card className="mt-6 p-4 sm:p-5">
      <div className="mb-1 text-lg font-extrabold">Cantidades de inventario</div>
      <p className="mb-4 text-sm text-ink-soft">
        En Alegra: Reportes → Administrativos → Valor de inventario → filtro Bodega → Descargar (un archivo por bodega). Primero importa los productos de arriba. Cargar otra vez los mismos archivos no
        duplica nada: deja las cantidades iguales a las del archivo.
      </p>
      <input ref={ref} type="file" accept=".xlsx" multiple className="hidden" onChange={e => e.target.files?.length && read(e.target.files)} />
      <Button variant="secondary" loading={reading} icon={<Upload className="size-4" />} onClick={() => ref.current?.click()}>
        Elegir archivos de las bodegas
      </Button>
      {files.length > 0 && (
        <div className="mt-4 space-y-2">
          {files.map((f, i) => (
            <div key={f.data.warehouse} className="flex flex-wrap items-center gap-3 rounded-xl border border-line p-3 text-sm">
              <div className="min-w-48 flex-1">
                <div className="font-bold">Bodega {f.data.warehouse}</div>
                <div className="text-xs text-ink-soft">
                  {f.data.rows.filter(r => r.active).length} ítems activos ·{' '}
                  {f.data.rows
                    .filter(r => r.active && r.qty > 0)
                    .reduce((a, r) => a + r.qty, 0)
                    .toLocaleString('es-CO')}{' '}
                  unidades
                </div>
              </div>
              <Segmented<Target>
                value={f.target}
                onChange={t => {
                  setFiles(fs => fs.map((x, j) => (j === i ? { ...x, target: t } : x)))
                  setPlan(null)
                }}
                options={[
                  { value: 'armenia', label: 'Va a Armenia' },
                  { value: 'quimbaya', label: 'Va a Quimbaya' },
                  { value: 'skip', label: 'No cargar' },
                ]}
              />
            </div>
          ))}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={withCost} onChange={e => setWithCost(e.target.checked)} className="accent-lila-600" /> Actualizar el costo de cada producto con el costo promedio de Alegra
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={withInactive}
              onChange={e => {
                setWithInactive(e.target.checked)
                setPlan(null)
              }}
              className="accent-lila-600"
            />{' '}
            Sumar también las unidades de los ítems <b>inactivos</b> de Alegra que tienen el mismo nombre
          </label>
          <Button disabled={!files.some(f => f.target !== 'skip') || products.isLoading} loading={products.isLoading} onClick={prepare}>
            Revisar antes de cargar
          </Button>
        </div>
      )}
      {plan && (
        <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_360px]">
          <div className="space-y-3 text-sm">
            {plan.unmatched.length > 0 && (
              <div className="rounded-xl bg-warn-soft p-3">
                <div className="flex items-center justify-between gap-2 font-bold">
                  {plan.unmatched.length} ítems con unidades que no están en el catálogo importado
                  <Button size="sm" variant="secondary" onClick={() => downloadList('items-sin-producto.csv', plan.unmatched)}>
                    Descargar lista
                  </Button>
                </div>
                <p className="mt-1 text-xs">
                  Casi siempre son productos creados en Alegra después de exportar los ítems. Exporta otra vez los Ítems de venta, impórtalos arriba y vuelve a cargar estas cantidades.
                </p>
                <div className="mt-1 max-h-28 overflow-auto text-xs">{plan.unmatched.map(r => `${r.name} (${r.qty})`).join(' · ')}</div>
              </div>
            )}
            {plan.inactive.length > 0 && (
              <div className="rounded-xl bg-lila-50 p-3">
                <div className="flex items-center justify-between gap-2 font-bold">
                  {plan.inactive.length} ítems inactivos en Alegra todavía muestran unidades ({plan.inactive.reduce((a, r) => a + r.qty, 0).toLocaleString('es-CO')}){' '}
                  {withInactive ? '· se suman' : '· no se cargan'}
                  <Button size="sm" variant="secondary" onClick={() => downloadList('items-inactivos-con-unidades.csv', plan.inactive)}>
                    Descargar lista
                  </Button>
                </div>
                <p className="mt-1 text-xs">
                  Son productos que se desactivaron en Alegra (muchos tienen un duplicado activo con el mismo nombre). Revisa unos cuantos en la estantería antes de decidir si se suman.
                </p>
              </div>
            )}
            {plan.negatives.length > 0 && (
              <div className="rounded-xl bg-bad-soft p-3 text-bad">
                <div className="flex items-center justify-between gap-2 font-bold">
                  {plan.negatives.length} ítems con cantidad negativa en Alegra quedan en 0
                  <Button size="sm" variant="secondary" onClick={() => downloadList('items-negativos.csv', plan.negatives)}>
                    Descargar lista
                  </Button>
                </div>
              </div>
            )}
          </div>
          <Card className="space-y-2 p-4 text-sm">
            <div className="font-extrabold">Así quedaría</div>
            <div className="flex justify-between">
              <span>Armenia</span>
              <b>{units('armenia').toLocaleString('es-CO')} unidades</b>
            </div>
            <div className="flex justify-between">
              <span>Quimbaya</span>
              <b>{units('quimbaya').toLocaleString('es-CO')} unidades</b>
            </div>
            <div className="flex justify-between text-ink-soft">
              <span>Productos que quedan en 0</span>
              <span>{plan.zeroed.toLocaleString('es-CO')}</span>
            </div>
            {done ? (
              <Badge tone="ok">
                Listo: {done.moved} cantidades y {done.costs} costos actualizados
              </Badge>
            ) : (
              <Button className="w-full" loading={progress !== null} onClick={run}>
                {progress !== null ? `Cargando… ${progress}%` : 'Cargar inventario'}
              </Button>
            )}
          </Card>
        </div>
      )}
    </Card>
  )
}
