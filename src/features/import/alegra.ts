import type { Product, Variant } from '@/lib/types'

/**
 * Converts the "Ítems de venta" export of Alegra into Lila Gestión products.
 *
 * What Alegra does and how it is handled:
 * - Each tone/aroma is its own row, type "Variante", named "PRODUCTO / VARIANTE".
 *   They are grouped under one product; the parent row without variants is dropped.
 * - Prices are stored without IVA ("Precio: DETAL" 35.294). "Precio total" is the
 *   price the customer pays (42.000); the wholesale price is rebuilt the same way.
 * - Barcodes live in the extra fields "Código de barras" … "codigo barras 5"; a numeric
 *   "Referencia" of 8+ digits is also a barcode.
 * - Products with no tax configured keep 19% and go in a list for the accountant.
 * - Only active items are imported. The category in Alegra is really the brand.
 */

type Row = Record<string, unknown>
export type AlegraImport = { products: Product[]; noTax: string[]; noBarcode: number; inactive: number; services: number }

const num = (v: unknown) => {
  if (typeof v === 'number') return v
  const n = Number(String(v ?? '').replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}
const text = (v: unknown) => String(v ?? '').trim()
const title = (s: string) => s.toLowerCase().replace(/(^|\s|\/|-)(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase())

/** Stable id from the name, so importing the same file twice updates instead of duplicating. */
async function idOf(prefix: string, name: string) {
  const bytes = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(name.toUpperCase()))
  return `${prefix}-${[...new Uint8Array(bytes)]
    .slice(0, 8)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')}`
}

export function rowsToObjects(rows: unknown[][]): Row[] {
  const [head, ...body] = rows
  const keys = (head ?? []).map(h => text(h))
  return body.filter(r => r.some(c => c !== null && c !== '')).map(r => Object.fromEntries(keys.map((k, i) => [k, r[i]])))
}

export async function convertAlegraItems(rows: Row[]): Promise<AlegraImport> {
  const active = rows.filter(r => text(r['Estado']) === 'Activo')
  const noTax: string[] = []
  let services = 0
  const groups = new Map<string, { parent: Row | null; variants: { name: string; row: Row }[] }>()

  for (const r of active) {
    const name = text(r['Nombre'])
    if (!name) continue
    const isVariant = text(r['Tipo']) === 'Variante' && name.includes(' / ')
    const base = isVariant ? name.slice(0, name.indexOf(' / ')).trim() : name
    const g = groups.get(base.toUpperCase()) ?? { parent: null, variants: [] }
    if (isVariant) g.variants.push({ name: name.slice(name.indexOf(' / ') + 3).trim(), row: r })
    else g.parent = r
    groups.set(base.toUpperCase(), g)
  }

  const products: Product[] = []
  let noBarcode = 0
  for (const [key, g] of groups) {
    const first = g.parent ?? g.variants[0].row
    const baseName = g.parent ? text(g.parent['Nombre']) : text(g.variants[0].row['Nombre']).split(' / ')[0]
    const tax = text(first['Impuesto'])
    const taxRate = tax === '' ? 19 : num(tax)
    if (tax === '') noTax.push(baseName)
    // Alegra marks the parent row of products with variants as "not inventoried": look at the variants.
    const stockRows = g.variants.length ? g.variants.map(v => v.row) : [g.parent!]
    const isService = stockRows.every(r => text(r['Ítem inventariable']) === 'No')
    if (isService) services++
    const id = await idOf('p', key)
    const brand = text(first['Categoría'])
    const lines = g.variants.length ? g.variants : [{ name: 'Única', row: g.parent! }]
    const variants: Variant[] = []
    for (const { name, row } of lines) {
      const rate = text(row['Impuesto']) === '' ? 0 : num(row['Impuesto'])
      const retail = Math.round(num(row['Precio total']) || num(row['Precio: DETAL']) * (1 + rate / 100))
      const wholesaleBase = num(row['Precio: DISTRIBUIDOR'])
      const barcodes = ['Código de barras', 'codigo barras 2', 'Codigo barras 3', 'codigo barras 4', 'codigo barras 5', 'Referencia']
        .map(k => text(row[k]).replace(/\s/g, ''))
        .filter((c, i, all) => c && (i < 5 || /^\d{8,}$/.test(c)) && all.indexOf(c) === i)
      if (!barcodes.length) noBarcode++
      variants.push({
        id: await idOf('v', `${key}|${name}`),
        productId: id,
        name: name === 'Única' ? 'Única' : title(name),
        barcodes,
        priceRetail: retail,
        priceWholesale: wholesaleBase ? Math.round(wholesaleBase * (1 + rate / 100)) : retail,
        cost: Math.round(num(row['Costo inicial'])),
        stock: { armenia: 0, quimbaya: 0 },
        minStock: 2,
        lots: [],
      })
    }
    products.push({ id, name: title(baseName), brand: brand ? title(brand) : '—', category: brand ? title(brand) : 'Sin categoría', taxRate, ...(isService && { isService: true }), variants })
  }
  products.sort((a, b) => a.name.localeCompare(b.name, 'es'))
  return { products, noTax, noBarcode, inactive: rows.length - active.length, services }
}

/**
 * "Valor de inventario" report of Alegra, filtered by one warehouse ("bodega").
 * Each row is one item with the quantity in that warehouse and its average cost.
 * The item is matched to the imported catalog by the same stable id (name based),
 * or by its barcode when the name changed.
 */
export type StockRow = { name: string; reference: string; qty: number; cost: number; active: boolean }
export type StockFile = { warehouse: string; rows: StockRow[] }

export function readStockRows(rows: unknown[][]): StockFile {
  const objects = rowsToObjects(rows)
  const head = (rows[0] ?? []).map(h => text(h))
  const qtyKey = head.find(h => /^Cantidad en /i.test(h) && !/m[ií]nima|m[aá]xima/i.test(h))
  if (!qtyKey || !head.includes('Ítem')) throw new Error('Ese archivo no es el reporte "Valor de inventario" de Alegra filtrado por bodega.')
  return {
    warehouse: qtyKey.replace(/^Cantidad en /i, '').trim(),
    rows: objects
      .map(r => ({ name: text(r['Ítem']), reference: text(r['Referencia']).replace(/\s/g, ''), qty: num(r[qtyKey]), cost: num(r['Costo promedio']), active: text(r['Estado']) === 'Activo' }))
      .filter(r => r.name),
  }
}

/** Ids the catalog import gives to an item named like this one (with or without variant). */
export async function variantIdsOf(name: string) {
  const ids: string[] = []
  const i = name.indexOf(' / ')
  if (i > 0) ids.push(await idOf('v', `${name.slice(0, i).trim().toUpperCase()}|${name.slice(i + 3).trim()}`))
  ids.push(await idOf('v', `${name.toUpperCase()}|Única`))
  return ids
}
