/**
 * Orders from lilastore.com.co. The store (Next.js + Supabase) keeps its own catalog, cart and
 * Wompi payments; when an order is confirmed or paid it POSTs it here, signed with a secret both
 * systems share. The order lands in "Pedidos web", where it is invoiced with Factus and the
 * stock of the branch that ships it goes down.
 *
 * POST /api/web-orders
 *   x-lila-timestamp: unix seconds
 *   x-lila-signature: hex(HMAC-SHA256(WEB_ORDERS_SECRET, `${timestamp}.${rawBody}`))
 * Sending the same order again (same externalId) updates it: e.g. when Wompi approves it later.
 */
import type { PriceList, Product, SaleLine, WebOrder } from '../src/lib/types'
import type { Env } from './env'
import { errorResponse, json } from './http'
import { now, Store, uid } from './engine/store'

export type IncomingWebOrder = {
  externalId: string
  orderNumber: number
  catalog: 'detal' | 'mayoreo'
  customer: { name: string; docType?: string; docNumber?: string; phone?: string; email?: string; city?: string; address?: string }
  delivery?: 'envio' | 'recogida'
  /** webId = id of the product in the store; it links the product once and for all. */
  items: { sku?: string | null; webId?: string | null; name: string; qty: number; unitPrice: number }[]
  shipping?: number
  /** Surcharge of the payment method (e.g. card on the wholesale catalog), already inside `total`. */
  surcharge?: number
  total: number
  paymentMethod: string
  paid: boolean
  wantsInvoice?: boolean
  invoice?: { name?: string; docType?: string; docNumber?: string; email?: string } | null
  createdAt?: string
}

const enc = new TextEncoder()
const MAX_SKEW_SECONDS = 300

async function hmacHex(secret: string, text: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('')
}

function sameText(a: string, b: string) {
  let diff = a.length ^ b.length
  for (let i = 0; i < Math.min(a.length, b.length); i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const docType = (v: unknown): WebOrder['customerDocType'] => (v === 'NIT' || v === 'CE' || v === 'PP' ? v : 'CC')

/** Checks the shape of what the store sends; anything off is refused (nothing is half-saved). */
function parse(raw: unknown): IncomingWebOrder | string {
  const o = raw as IncomingWebOrder
  if (!o || typeof o !== 'object') return 'Cuerpo vacío'
  if (!text(o.externalId, 80)) return 'Falta externalId'
  if (!Number.isInteger(o.orderNumber) || o.orderNumber <= 0) return 'orderNumber inválido'
  if (o.catalog !== 'detal' && o.catalog !== 'mayoreo') return 'catalog debe ser detal o mayoreo'
  if (!o.customer || !text(o.customer.name, 120)) return 'Falta el nombre del cliente'
  if (!Array.isArray(o.items) || !o.items.length || o.items.length > 200) return 'El pedido no tiene productos'
  for (const i of o.items) if (!text(i?.name, 250) || !(i.qty > 0) || !(i.unitPrice >= 0)) return 'Hay un producto con datos inválidos'
  if (!(o.total >= 0) || !text(o.paymentMethod, 80)) return 'Total o medio de pago inválido'
  return o
}

export async function webOrdersRoute(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') return errorResponse(405, 'Método no permitido')
  if (!env.DB || !env.WEB_ORDERS_SECRET) return errorResponse(503, 'Recepción de pedidos web sin configurar')
  const raw = await request.text()
  if (raw.length > 200_000) return errorResponse(413, 'Pedido demasiado grande')
  const ts = Number(request.headers.get('x-lila-timestamp'))
  const sig = (request.headers.get('x-lila-signature') ?? '').toLowerCase()
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > MAX_SKEW_SECONDS) return errorResponse(401, 'Firma vencida')
  if (!sameText(sig, await hmacHex(env.WEB_ORDERS_SECRET, `${ts}.${raw}`))) return errorResponse(401, 'Firma inválida')
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return errorResponse(400, 'JSON inválido')
  }
  const o = parse(body)
  if (typeof o === 'string') return errorResponse(400, o)
  const order = await saveIncoming(new Store(env.DB), o)
  return json({ ok: true, id: order.id, number: order.number, unmatched: order.lines.filter(l => !l.variantId).length })
}

const plain = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Code that remembers a store product: its SKU when it has one, otherwise "web:<id of the store>". */
export const webCodeOf = (item: { sku?: string | null; webId?: string | null }) => text(item.sku, 80) || (text(item.webId, 80) ? `web:${text(item.webId, 80)}` : '')

/**
 * Finds the product of a web line: by its SKU or remembered web code (barcodes table), and else
 * by an exact name match with a single product of the inventory. Unknown lines stay to be linked by hand.
 */
async function lineOf(s: Store, item: IncomingWebOrder['items'][number], byName: () => Promise<Map<string, { product: Product; variantId: string }[]>>): Promise<SaleLine> {
  const code = webCodeOf(item)
  const codes = [text(item.sku, 80), text(item.webId, 80) ? `web:${text(item.webId, 80)}` : ''].filter(Boolean)
  let found: Awaited<ReturnType<Store['findVariant']>> = null
  for (const c of codes) {
    const row = await s.db.prepare('SELECT variant_id FROM barcodes WHERE code = ?').bind(c).first<{ variant_id: string }>()
    if (row && (found = await s.findVariant(row.variant_id))) break
  }
  if (!found) {
    const same = (await byName()).get(plain(item.name)) ?? []
    if (same.length === 1) found = await s.findVariant(same[0].variantId)
  }
  return {
    variantId: found?.variant.id ?? '',
    name: found ? `${found.product.name}${found.variant.name !== 'Única' ? ` · ${found.variant.name}` : ''}` : text(item.name, 250),
    qty: item.qty,
    unitPrice: Math.round(item.unitPrice),
    taxRate: found?.product.taxRate ?? 19,
    unitCost: found?.variant.cost ?? 0,
    ...(code && !found ? { note: `Código web: ${code}` } : {}),
  }
}

export async function saveIncoming(s: Store, o: IncomingWebOrder): Promise<WebOrder> {
  const existing = (await s.db.prepare("SELECT data FROM web_orders WHERE json_extract(data, '$.externalId') = ? LIMIT 1").bind(o.externalId).first<{ data: string }>())?.data
  const prev = existing ? (JSON.parse(existing) as WebOrder) : null
  // Inventory names, loaded only if some product is not found by its code.
  // One shared load even when several lines ask at the same time.
  let names: Promise<Map<string, { product: Product; variantId: string }[]>> | null = null
  const byName = () =>
    (names ??= s.all<Product>('products').then(products => {
      const map = new Map<string, { product: Product; variantId: string }[]>()
      for (const p of products)
        for (const v of p.variants) {
          const key = plain(v.name === 'Única' ? p.name : `${p.name} ${v.name}`)
          map.set(key, [...(map.get(key) ?? []), { product: p, variantId: v.id }])
        }
      return map
    }))
  const lines = prev?.saleId ? prev.lines : await Promise.all(o.items.map(i => lineOf(s, i, byName)))
  const inv = o.wantsInvoice ? o.invoice : null
  const order: WebOrder = {
    id: prev?.id ?? uid(),
    externalId: o.externalId,
    number: o.orderNumber,
    customerName: text(inv?.name, 160) || text(o.customer.name, 120),
    customerDocType: docType(inv?.docType ?? o.customer.docType),
    customerDoc: text(inv?.docNumber ?? o.customer.docNumber, 20),
    email: text(inv?.email ?? o.customer.email, 160),
    phone: text(o.customer.phone, 20),
    city: text(o.customer.city, 120),
    address: text(o.customer.address, 200),
    delivery: o.delivery === 'recogida' ? 'recogida' : 'envio',
    priceList: (o.catalog === 'mayoreo' ? 'distribuidor' : 'detal') as PriceList,
    lines,
    shipping: Math.round(o.shipping ?? 0),
    surcharge: Math.max(0, Math.round(o.surcharge ?? 0)),
    total: Math.round(o.total),
    paymentMethod: text(o.paymentMethod, 80),
    // Once paid it stays paid, even if a later message arrives out of order.
    paid: !!o.paid || !!prev?.paid,
    wantsInvoice: !!o.wantsInvoice,
    status: prev?.status ?? 'nuevo',
    branch: prev?.branch ?? null,
    saleId: prev?.saleId ?? null,
    createdAt: prev?.createdAt ?? (o.createdAt && !Number.isNaN(Date.parse(o.createdAt)) ? new Date(o.createdAt).toISOString() : now()),
  }
  s.put('web_orders', order)
  const missing = lines.filter(l => !l.variantId).length
  if (!prev) s.log('web', null, 'Pedido web recibido', `Pedido #${order.number} · ${order.customerName}${missing ? ` · ${missing} productos sin enlazar` : ''}`, missing ? 'warning' : 'info')
  else if (order.paid && !prev.paid) s.log('web', null, 'Pedido web pagado', `Pedido #${order.number} · ${order.paymentMethod}`)
  await s.commit()
  return order
}

/** The product a web line refers to, chosen by hand when its SKU was not found. */
export function linkedLine(line: SaleLine, product: Product, variantId: string): SaleLine {
  const v = product.variants.find(x => x.id === variantId)!
  return { ...line, variantId, name: `${product.name}${v.name !== 'Única' ? ` · ${v.name}` : ''}`, taxRate: product.taxRate, unitCost: v.cost, note: undefined }
}
