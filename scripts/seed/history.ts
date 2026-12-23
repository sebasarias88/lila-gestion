/**
 * Builds months of realistic test history for Lila Gestión, through the real engine (ops.ts),
 * with the clock moved to each moment. Runs against the LOCAL D1 only (wrangler getPlatformProxy).
 *
 * Usage (bundled with esbuild, see scripts/seed/run.sh):
 *   node scripts/seed/out/history.mjs
 *
 * The stock the products have today is the target: after the whole history the stock of every
 * variant in each branch ends exactly where it started, because the opening inventory (kardex
 * "inicial") is recalculated at the end.
 */

// ── A clock the whole engine follows ─────────────────────────────────────
const RealDate = Date
let fakeNow = RealDate.now()
class FakeDate extends RealDate {
  constructor(...args: ConstructorParameters<DateConstructor> | []) {
    if (args.length === 0) super(fakeNow)
    else super(...(args as [string | number | Date]))
  }
  static now() {
    return fakeNow
  }
}
globalThis.Date = FakeDate as DateConstructor

import { getPlatformProxy } from 'wrangler'
import { ops, type Ctx } from '../../worker/engine/ops'
import { Store } from '../../worker/engine/store'
import type { BranchId, Customer, Product, Receivable, Sale, SaleLine, User } from '../../src/lib/types'

/** Bogotá is UTC-5: 10:30 local is 15:30Z. */
const at = (day: string, hour: number, minute = 0) => {
  fakeNow = RealDate.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10), hour + 5, minute, Math.floor(rand() * 60))
}

// ── Deterministic random numbers (same history every run) ────────────────
let seed = 20261223
function rand() {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1))
const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)]
const chance = (p: number) => rand() < p
function weighted<T>(items: [T, number][]): T {
  const total = items.reduce((a, [, w]) => a + w, 0)
  let r = rand() * total
  for (const [item, w] of items) if ((r -= w) <= 0) return item
  return items[items.length - 1][0]
}
const round100 = (n: number) => Math.round(n / 100) * 100

// ── People (the real users of the production database) ───────────────────
const DIANA = '2175db49-e78c-42d9-9fb0-b995990e471e'
const VALERIA = '692c8cbc-6736-4f94-8bc7-49eca996e394'
const ADRIANA = '1ce535c5-7d00-4f68-9c9c-ae7f94af884d'
const DANIELA = '8c271414-1942-4805-a8f0-181f991d74bc'
const users: Record<string, User> = {
  [DIANA]: { id: DIANA, name: 'Diana', role: 'owner', branch: null, maxDiscountPct: 100 } as User,
  [VALERIA]: { id: VALERIA, name: 'Valeria', role: 'accountant', branch: null, maxDiscountPct: 5 } as User,
  [ADRIANA]: { id: ADRIANA, name: 'Adriana', role: 'seller', branch: 'armenia', maxDiscountPct: 5 } as User,
  [DANIELA]: { id: DANIELA, name: 'Daniela', role: 'seller', branch: 'quimbaya', maxDiscountPct: 5 } as User,
}
const sellerOf: Record<BranchId, string> = { armenia: ADRIANA, quimbaya: DANIELA }

const START = process.env.SEED_FROM ?? '2026-07-01'
const END = process.env.SEED_TO ?? '2026-12-22'

const { env, dispose } = await getPlatformProxy<{ DB: D1Database }>({ configPath: 'wrangler.jsonc', persist: true, remoteBindings: false })
const db = env.DB
const ctxOf = (userId: string): Ctx => ({ store: new Store(db), env: { DB: db, DIAN_MODE: 'simulated' } as never, user: users[userId], approvedBy: DIANA })
const run = <T>(userId: string, fn: (ctx: Ctx) => Promise<T>) => fn(ctxOf(userId))

// ── 1. Start clean: business tables empty, stock back to the opening load ──
const BUSINESS = [
  'sales', 'customers', 'quotes', 'transfers', 'purchases', 'expenses', 'receivables', 'credit_movements', 'cash_sessions',
  'collections', 'audit', 'drawer_openings', 'web_orders', 'counts', 'bank_lines', 'employees', 'payroll_runs', 'suppliers',
  'supplier_payments', 'money_moves', 'settlements', 'counters',
]
for (const t of BUSINESS) await db.prepare(`DELETE FROM ${t}`).run()
await db.prepare("DELETE FROM kardex WHERE json_extract(data,'$.type') <> 'inicial'").run()
await db
  .prepare(
    "UPDATE stock SET qty = coalesce((SELECT sum(json_extract(k.data,'$.qty')) FROM kardex k WHERE json_extract(k.data,'$.type')='inicial' AND k.ref = stock.variant_id AND k.branch = stock.branch), 0)",
  )
  .run()
const target = new Map<string, number>() // `${variant}|${branch}` → stock that must remain at the end
for (const r of (await db.prepare('SELECT variant_id, branch, qty FROM stock').all<{ variant_id: string; branch: BranchId; qty: number }>()).results)
  target.set(`${r.variant_id}|${r.branch}`, r.qty)
const initialStock = (await db.prepare('SELECT sum(qty) n FROM stock').first<{ n: number }>())!.n
console.log(`Stock objetivo: ${initialStock} unidades en ${target.size} filas`)

// ── 2. The catalog that sells ──────────────────────────────────────────────
const products = (await db.prepare('SELECT data FROM products').all<{ data: string }>()).results.map(r => JSON.parse(r.data) as Product)
type Item = { variantId: string; name: string; priceRetail: number; priceWholesale: number; cost: number; taxRate: number; weight: Record<BranchId, number> }
const items: Item[] = []
for (const p of products)
  for (const v of p.variants) {
    if (!(v.priceRetail > 0)) continue
    const a = target.get(`${v.id}|armenia`) ?? 0
    const q = target.get(`${v.id}|quimbaya`) ?? 0
    if (a <= 0 && q <= 0) continue
    items.push({
      variantId: v.id,
      name: v.name === 'Única' ? p.name : `${p.name} · ${v.name}`,
      priceRetail: v.priceRetail,
      priceWholesale: v.priceWholesale > 0 ? v.priceWholesale : Math.round(v.priceRetail * 0.78),
      cost: v.cost > 0 ? v.cost : Math.round((v.priceRetail / 1.19) * 0.55),
      taxRate: p.taxRate ?? 19,
      // Products with more stock sell more (Pareto-like popularity).
      weight: { armenia: a > 0 ? Math.sqrt(a) * (0.4 + rand()) : 0, quimbaya: q > 0 ? Math.sqrt(q) * (0.4 + rand()) : 0 },
    })
  }
console.log(`Productos vendibles: ${items.length}`)
const pools: Record<BranchId, [Item, number][]> = {
  armenia: items.filter(i => i.weight.armenia > 0).map(i => [i, i.weight.armenia]),
  quimbaya: items.filter(i => i.weight.quimbaya > 0).map(i => [i, i.weight.quimbaya]),
}
// Faster weighted pick: cumulative arrays.
const cumul = Object.fromEntries(
  (['armenia', 'quimbaya'] as BranchId[]).map(b => {
    let acc = 0
    const sums = pools[b].map(([, w]) => (acc += w))
    return [b, { sums, total: acc }]
  }),
) as Record<BranchId, { sums: number[]; total: number }>
function pickItem(branch: BranchId): Item {
  const { sums, total } = cumul[branch]
  const r = rand() * total
  let lo = 0
  let hi = sums.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (sums[mid] < r) lo = mid + 1
    else hi = mid
  }
  return pools[branch][lo][0]
}

// ── 3. People and companies (invented) ─────────────────────────────────────
const firstNames = ['Laura', 'Camila', 'Valentina', 'Daniela', 'Paula', 'Natalia', 'Carolina', 'Juliana', 'Andrea', 'Mariana', 'Sofía', 'Luisa', 'Catalina', 'Diana', 'Paola', 'Lorena', 'Sandra', 'Marcela', 'Gloria', 'Yuliana', 'Jhoana', 'Leidy', 'Tatiana', 'Angélica', 'Ximena', 'Manuela', 'Isabel', 'Viviana', 'Liliana', 'Johana', 'Carlos', 'Andrés', 'Felipe', 'Jorge', 'Mauricio']
const lastNames = ['García', 'Rodríguez', 'Martínez', 'López', 'González', 'Hernández', 'Gómez', 'Ramírez', 'Restrepo', 'Ospina', 'Giraldo', 'Valencia', 'Cardona', 'Arango', 'Londoño', 'Zuluaga', 'Castaño', 'Quintero', 'Henao', 'Marín', 'Salazar', 'Duque', 'Montoya', 'Agudelo', 'Patiño']
const cities = ['Armenia', 'Armenia', 'Armenia', 'Quimbaya', 'Quimbaya', 'Calarcá', 'Montenegro', 'Circasia', 'La Tebaida', 'Pereira']
const usedDocs = new Set<string>()
const newDoc = () => {
  let d: string
  do d = String(int(1_000_000_000, 1_099_999_999))
  while (usedDocs.has(d))
  usedDocs.add(d)
  return d
}

const detalCustomers: Customer[] = []
const wholesaleCustomers: Customer[] = []
const fiadoCustomers: Customer[] = []
const wholesaleNames = ['Belleza Total Calarcá', 'Distribuciones Glam Quindío', 'Peluquería Divas', 'Salón de Belleza Yuli', 'Tienda La Esquina Rosa', 'Spa Manos de Seda', 'Cosméticos Montenegro', 'Miscelánea Andrea', 'Estética Luna', 'Variedades Caro']

async function createCustomers() {
  at(START, 9, 0)
  for (let i = 0; i < 58; i++) {
    const name = `${pick(firstNames)} ${pick(lastNames)} ${pick(lastNames)}`
    const c = (await run(DIANA, ctx =>
      ops.createCustomer(ctx, {
        name,
        docType: 'CC',
        docNumber: newDoc(),
        email: `${name.split(' ')[0].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')}${int(10, 99)}@gmail.com`,
        phone: `3${int(0, 2)}${int(0, 9)}${int(1_000_000, 9_999_999)}`,
        city: pick(cities),
        address: `Calle ${int(1, 50)} # ${int(1, 40)}-${int(1, 99)}`,
        kind: 'detal',
        reminderEveryDays: chance(0.4) ? 15 : 0,
      }),
    )) as Customer
    detalCustomers.push(c)
    if (i < 22) fiadoCustomers.push(c)
  }
  for (const name of wholesaleNames) {
    const c = (await run(DIANA, ctx =>
      ops.createCustomer(ctx, {
        name,
        docType: chance(0.5) ? 'NIT' : 'CC',
        docNumber: String(int(800_000_000, 901_999_999)),
        email: `${name.split(' ')[0].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')}@hotmail.com`,
        phone: `31${int(0, 9)}${int(1_000_000, 9_999_999)}`,
        city: pick(cities),
        address: `Carrera ${int(1, 30)} # ${int(1, 60)}-${int(1, 99)}`,
        kind: 'mayorista',
        reminderEveryDays: 30,
      }),
    )) as Customer
    wholesaleCustomers.push(c)
    fiadoCustomers.push(c)
  }
}

const suppliers: { id: string; name: string; creditDays: number }[] = []
async function createSuppliers() {
  at(START, 8, 30)
  const list = [
    ['Distribuidora Cosmética del Eje S.A.S.', 30, 'Pereira'],
    ['Magia Natural Colombia S.A.S.', 30, 'Medellín'],
    ['Laboratorios Anyeluz S.A.S.', 45, 'Cali'],
    ['Milagros Profesional S.A.S.', 30, 'Bogotá'],
    ['Comercializadora Belleza Express Ltda.', 15, 'Armenia'],
    ['Importadora Glow Beauty S.A.S.', 30, 'Bogotá'],
    ['Distribuciones Manizales Cosméticos', 0, 'Manizales'],
  ] as const
  for (const [name, creditDays, city] of list) {
    await run(DIANA, ctx =>
      ops.saveSupplier(ctx, {
        name,
        nit: String(int(900_100_000, 901_900_000)),
        phone: `60${int(1, 8)}${int(1_000_000, 9_999_999)}`,
        email: `ventas@${name.split(' ')[0].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')}.com.co`,
        city,
        bankInfo: `Bancolombia ahorros ${int(100, 999)}-${int(100000, 999999)}-${int(10, 99)}`,
        creditDays,
        notes: '',
        active: true,
      }),
    )
  }
  const rows = (await db.prepare('SELECT data FROM suppliers').all<{ data: string }>()).results.map(r => JSON.parse(r.data))
  for (const r of rows) suppliers.push({ id: r.id, name: r.name, creditDays: r.creditDays })
}

async function createEmployees() {
  at(START, 8, 0)
  const salary = 1_750_000
  const aid = 250_000
  const list: [string, string, BranchId, string][] = [
    ['Adriana Gómez Ospina', '1094887123', 'armenia', 'Vendedora'],
    ['Daniela Restrepo Marín', '1097401556', 'quimbaya', 'Vendedora'],
    ['Lina María Cardona', '1094912870', 'armenia', 'Vendedora'],
    ['Yeimy Patiño Henao', '1097422901', 'quimbaya', 'Vendedora y bodega'],
  ]
  for (const [name, doc, branch, position] of list)
    await run(DIANA, ctx => ops.saveEmployee(ctx, { id: '', name, docType: 'CC', docNumber: doc, position, branch, salary, transportAid: aid, startDate: '2025-02-01' }))
}

// ── 4. Opening balances of the accounts on July 1 ─────────────────────────
async function openingBalances() {
  at(START, 7, 0)
  await run(DIANA, ctx => ops.updateAccount(ctx, 'bancolombia', { openingBalance: 38_500_000 }))
  await run(DIANA, ctx => ops.updateAccount(ctx, 'nequi', { openingBalance: 1_850_000 }))
  await run(DIANA, ctx => ops.updateAccount(ctx, 'daviplata', { openingBalance: 640_000 }))
}

// ── 5. One sale ───────────────────────────────────────────────────────────
const SURCHARGE: Record<string, number> = { credito: 5, addi: 6.5, sistecredito: 3.5 }
const TRANSFER_METHODS = new Set(['nequi', 'daviplata', 'llave', 'transferencia'])
const ACCOUNT_OF: Record<string, string | null> = { efectivo: null, nequi: 'nequi', daviplata: 'daviplata', llave: 'bancolombia', transferencia: 'bancolombia', debito: 'bancolombia', credito: 'bancolombia', addi: 'bancolombia', sistecredito: 'bancolombia', sumaspay: 'bancolombia', fiado: null, saldo: null }

type MadeSale = { sale: Sale; day: string }
const sales: MadeSale[] = []
const openQuotes: { id: string; customerId: string | null; lines: SaleLine[]; priceList: 'detal' | 'distribuidor'; branch: BranchId; day: string }[] = []

function buildLines(branch: BranchId, wholesale: boolean): SaleLine[] {
  const count = wholesale ? int(4, 10) : weighted([[1, 38], [2, 32], [3, 18], [4, 8], [5, 4]])
  const lines = new Map<string, SaleLine>()
  for (let i = 0; i < count; i++) {
    const it = pickItem(branch)
    const qty = wholesale ? int(3, 12) : weighted([[1, 82], [2, 15], [3, 3]])
    const prev = lines.get(it.variantId)
    if (prev) {
      prev.qty += qty
      continue
    }
    const discountPct = !wholesale && chance(0.06) ? pick([5, 5, 10]) : 0
    const base = wholesale ? it.priceWholesale : it.priceRetail
    lines.set(it.variantId, {
      variantId: it.variantId,
      name: it.name,
      qty,
      unitPrice: round100(base * (1 - discountPct / 100)),
      taxRate: it.taxRate,
      unitCost: it.cost,
      ...(discountPct ? { discountPct } : {}),
    })
  }
  return [...lines.values()]
}

async function sell(day: string, branch: BranchId, opts: { wholesale?: boolean; lines?: SaleLine[]; customerId?: string | null; quoteId?: string; method?: string } = {}) {
  const wholesale = !!opts.wholesale
  const lines = opts.lines ?? buildLines(branch, wholesale)
  const subtotal = lines.reduce((a, l) => a + l.unitPrice * l.qty, 0)
  let customerId: string | null = opts.customerId !== undefined ? opts.customerId : null
  if (opts.customerId === undefined) {
    if (wholesale) customerId = pick(wholesaleCustomers).id
    else if (chance(0.3)) customerId = pick(detalCustomers).id
  }
  const isFiadoCustomer = !!customerId && fiadoCustomers.some(c => c.id === customerId)
  const method =
    opts.method ??
    (wholesale
      ? weighted([['transferencia', 40], ['efectivo', 15], ['fiado', 35], ['credito', 5], ['addi', 5]])
      : weighted([
          ['efectivo', 42], ['nequi', 15], ['daviplata', 4], ['llave', 6], ['transferencia', 5], ['debito', 10], ['credito', 6],
          ['addi', 5], ['sistecredito', 4], ['sumaspay', 1], ['fiado', isFiadoCustomer ? 14 : 0],
        ]))
  const surchargeOf = (m: string, amount: number) => (wholesale && SURCHARGE[m] ? Math.round((amount * SURCHARGE[m]) / 100) : 0)
  let payments
  if (!opts.method && method !== 'fiado' && chance(0.06) && subtotal > 60_000) {
    // Mixed payment: part cash, part another method.
    const cash = round100(subtotal * (0.3 + rand() * 0.4))
    const other = pick(['nequi', 'debito', 'transferencia'])
    payments = [
      { methodId: 'efectivo', accountId: null, amount: cash, surcharge: 0 },
      { methodId: other, accountId: ACCOUNT_OF[other], amount: subtotal - cash, surcharge: 0 },
    ]
  } else payments = [{ methodId: method, accountId: ACCOUNT_OF[method] ?? null, amount: subtotal, surcharge: surchargeOf(method, subtotal) }]
  const seller = chance(0.12) ? DIANA : sellerOf[branch]
  const sale = (await run(seller, ctx =>
    ops.createSale(ctx, {
      id: crypto.randomUUID(),
      docType: 'factura',
      priceList: wholesale ? 'distribuidor' : 'detal',
      branch,
      customerId,
      lines,
      payments,
      online: true,
      quoteId: opts.quoteId,
    }),
  )) as Sale
  sales.push({ sale, day })
  return sale
}

// ── 6. The calendar ───────────────────────────────────────────────────────
const days: string[] = []
for (let d = new RealDate(`${START}T12:00:00Z`); d.toISOString().slice(0, 10) <= END; d = new RealDate(d.getTime() + 864e5)) days.push(d.toISOString().slice(0, 10))
const weekday = (day: string) => new RealDate(`${day}T12:00:00Z`).getUTCDay() // 0 Sunday
const HOLIDAYS = new Set(['2026-07-20', '2026-08-07', '2026-08-17', '2026-10-12', '2026-11-02', '2026-11-16', '2026-12-08'])
const monthFactor: Record<string, number> = { '07': 0.88, '08': 0.92, '09': 0.95, '10': 1.0, '11': 1.08, '12': 1.38 }

/** About $100M a month between both branches: ~28 retail sales a day per branch, more in December. */
function salesToday(day: string, branch: BranchId) {
  const wd = weekday(day)
  let f = monthFactor[day.slice(5, 7)] ?? 1
  if (wd === 0) f *= 0.45
  if (wd === 6) f *= 1.25
  if (HOLIDAYS.has(day)) f *= 0.5
  if (day >= '2026-12-15') f *= 1.25
  const base = branch === 'armenia' ? 21 : 16
  return Math.max(3, Math.round(base * f * (0.85 + rand() * 0.3)))
}

const pendingTransferChecks: { sale: Sale; index: number; day: string }[] = []
const pendingTransfers: { id: string; day: string }[] = []

async function dailyCashExpenses(day: string, branch: BranchId) {
  if (!chance(0.35)) return
  const [desc, cat, min, max] = pick([
    ['Domicilio a cliente', 'Transporte', 6_000, 15_000],
    ['Aseo y cafetería', 'Insumos', 12_000, 45_000],
    ['Bolsas y papel de regalo', 'Insumos', 20_000, 80_000],
    ['Papelería', 'Insumos', 8_000, 35_000],
    ['Mensajería', 'Transporte', 8_000, 25_000],
    ['Arreglo menor del local', 'Mantenimiento', 30_000, 120_000],
  ] as const)
  at(day, int(11, 17), int(0, 59))
  await run(sellerOf[branch], ctx => ops.createExpense(ctx, { category: cat, description: desc, amount: round100(int(min, max)), tax: 0, branch, accountId: `caja-${branch}`, userId: sellerOf[branch] }))
}

async function closeDay(day: string) {
  const sessions = (await run(DIANA, ctx => ops.cashSessions(ctx))) as { id: string; branch: BranchId; closedAt: string | null }[]
  for (const branch of ['armenia', 'quimbaya'] as BranchId[]) {
    const s = sessions.find(x => x.branch === branch && !x.closedAt)
    if (!s) continue
    at(day, 20, int(0, 25))
    const summary = (await run(DIANA, ctx => ops.cashSummary(ctx, s.id))) as { expectedCash: number }
    const expected = summary.expectedCash
    // Most days the drawer is exact; sometimes a small difference.
    const diff = chance(0.86) ? 0 : pick([-20_000, -10_000, -5_000, -2_000, -1_000, 1_000, 2_000, 500, -500, 5_000])
    const counted = Math.max(0, expected + diff)
    const base = branch === 'armenia' ? 200_000 : 150_000
    const withdrawal = Math.max(0, counted - base)
    // The cash goes to the bank (consignment) most days; some days Diana takes it.
    const withdrawalTo = withdrawal > 0 ? (chance(0.8) ? 'bancolombia' : null) : null
    await run(sellerOf[branch], ctx => ops.closeCash(ctx, { sessionId: s.id, counted, withdrawal, withdrawalTo, nextOpening: null, approvedBy: DIANA, note: diff ? 'Revisado con la dueña' : '' }))
  }
}

async function verifyTransfers(day: string) {
  // The accountant checks the bank the next days: almost everything came in.
  const due = pendingTransferChecks.filter(p => p.day < day && chance(0.7))
  if (!due.length) return
  at(day, 9, int(0, 50))
  for (const p of due) {
    const ok = chance(0.995)
    await run(VALERIA, ctx =>
      ops.verifyTransfer(ctx, { kind: 'venta', id: p.sale.id, index: p.index, status: ok ? 'verificada' : 'no_recibida', note: ok ? undefined : 'No aparece en el extracto' }),
    ).catch(() => null)
    pendingTransferChecks.splice(pendingTransferChecks.indexOf(p), 1)
  }
}

async function weeklyTransfer(day: string) {
  at(day, 8, int(10, 50))
  const lines = new Map<string, { variantId: string; name: string; qty: number }>()
  for (let i = 0; i < int(5, 12); i++) {
    const it = pickItem('quimbaya')
    if (!lines.has(it.variantId)) lines.set(it.variantId, { variantId: it.variantId, name: it.name, qty: int(2, 8) })
  }
  const from: BranchId = chance(0.8) ? 'quimbaya' : 'armenia'
  const to: BranchId = from === 'quimbaya' ? 'armenia' : 'quimbaya'
  const number = (await run(from === 'quimbaya' ? DANIELA : ADRIANA, ctx => ops.createTransfer(ctx, { from, to, lines: [...lines.values()] }))) as string
  const t = (await db.prepare('SELECT id FROM transfers WHERE ref = ?').bind(number).first<{ id: string }>())!
  pendingTransfers.push({ id: t.id, day })
}

async function receiveTransfers(day: string) {
  for (const p of pendingTransfers.filter(x => x.day < day)) {
    at(day, 9, int(0, 40))
    const t = JSON.parse((await db.prepare('SELECT data FROM transfers WHERE id = ?').bind(p.id).first<{ data: string }>())!.data)
    const received: Record<string, number> = {}
    for (const l of t.lines) received[l.variantId] = chance(0.97) ? l.qtySent : Math.max(0, l.qtySent - 1)
    await run(t.to === 'armenia' ? ADRIANA : DANIELA, ctx => ops.receiveTransfer(ctx, { id: p.id, received }))
    pendingTransfers.splice(pendingTransfers.indexOf(p), 1)
  }
}

/**
 * Purchases restock what will keep selling. A variant can be bought up to its stock of today plus
 * part of what it is expected to sell from that day on, so the history rarely dips below zero.
 */
const purchased = new Map<string, number>()
const unitsPerDay = (it: Item, branch: BranchId) => (it.weight[branch] / cumul[branch].total) * (branch === 'armenia' ? 21 : 16) * 2.4
async function purchase(day: string) {
  const supplier = pick(suppliers)
  const branch: BranchId = chance(0.6) ? 'quimbaya' : 'armenia'
  const daysLeft = days.length - days.indexOf(day)
  const lines = new Map<string, { variantId: string; name: string; qty: number; unitCost: number; taxRate: number }>()
  for (let i = 0; i < int(18, 42); i++) {
    const it = pickItem(branch)
    const key = `${it.variantId}|${branch}`
    const room = Math.floor((target.get(key) ?? 0) + 0.55 * unitsPerDay(it, branch) * daysLeft - (purchased.get(key) ?? 0))
    const qty = Math.min(room, pick([6, 6, 12, 12, 12, 24, 36]))
    if (qty <= 0 || lines.has(it.variantId)) continue
    purchased.set(key, (purchased.get(key) ?? 0) + qty)
    lines.set(it.variantId, { variantId: it.variantId, name: it.name, qty, unitCost: it.cost, taxRate: it.taxRate })
  }
  if (!lines.size) return
  at(day, int(9, 16), int(0, 59))
  const freightAmount = chance(0.8) ? round100(int(18_000, 65_000)) : 0
  const freightPaidTo = chance(0.65) ? 'transportadora' : 'proveedor'
  const contado = supplier.creditDays === 0 || chance(0.2)
  await run(DIANA, ctx =>
    ops.createPurchase(ctx, {
      supplierId: supplier.id,
      invoiceNumber: `${supplier.name.slice(0, 3).toUpperCase()}-${int(10_000, 99_999)}`,
      branch,
      lines: [...lines.values()],
      source: chance(0.6) ? 'xml' : 'manual',
      freight: freightAmount
        ? freightPaidTo === 'transportadora'
          ? { amount: freightAmount, paidTo: 'transportadora', carrier: pick(['Servientrega', 'Envía', 'Coordinadora', 'TCC']), accountId: chance(0.5) ? `caja-${branch}` : 'bancolombia' }
          : { amount: freightAmount, paidTo: 'proveedor' }
        : undefined,
      payment: contado ? { type: 'contado', accountId: 'bancolombia' } : { type: 'credito', dueDays: supplier.creditDays },
    }),
  ).catch(e => console.warn('compra', (e as Error).message))
}

async function paySuppliers(day: string) {
  // Twice a month Diana pays what is due (and a bit before), leaving a few late invoices.
  at(day, 10, int(0, 59))
  for (const sup of suppliers) {
    const pending = (await db.prepare("SELECT data FROM purchases WHERE ref = ? AND status <> 'pagada'").bind(sup.id).all<{ data: string }>()).results.map(r => JSON.parse(r.data))
    const due = pending.filter(p => p.dueDate && p.dueDate.slice(0, 10) <= new RealDate(fakeNow + 5 * 864e5).toISOString().slice(0, 10))
    if (!due.length || (day > '2026-11-25' && chance(0.35))) continue
    const amount = due.reduce((a: number, p: { total: number; paid?: number }) => a + p.total - (p.paid ?? 0), 0)
    if (amount <= 0) continue
    await run(DIANA, ctx => ops.paySupplier(ctx, { supplierId: sup.id, amount, accountId: 'bancolombia', purchaseIds: due.map((p: { id: string }) => p.id), note: 'Pago facturas vencidas' })).catch(
      e => console.warn('pago proveedor', (e as Error).message),
    )
  }
}

async function monthlyExpenses(day: string) {
  const month = day.slice(0, 7)
  const fixed: [string, string, number, number, BranchId, string][] = [
    ['Arriendo', `Arriendo local Armenia ${month}`, 4_800_000, 0, 'armenia', 'bancolombia'],
    ['Arriendo', `Arriendo local Quimbaya ${month}`, 2_600_000, 0, 'quimbaya', 'bancolombia'],
    ['Servicios públicos', 'Energía EDEQ Armenia', round100(int(420_000, 560_000)), 0, 'armenia', 'bancolombia'],
    ['Servicios públicos', 'Energía EDEQ Quimbaya', round100(int(260_000, 340_000)), 0, 'quimbaya', 'bancolombia'],
    ['Servicios públicos', 'Agua Empresas Públicas', round100(int(95_000, 140_000)), 0, 'armenia', 'bancolombia'],
    ['Servicios públicos', 'Internet y teléfono Armenia', 149_900, 23_934, 'armenia', 'bancolombia'],
    ['Servicios públicos', 'Internet y teléfono Quimbaya', 119_900, 19_144, 'quimbaya', 'bancolombia'],
    ['Publicidad', 'Pauta Instagram y Facebook', round100(int(600_000, 1_100_000)), 0, 'armenia', 'bancolombia'],
    ['Otros', 'Honorarios contadora', 1_200_000, 191_597, 'armenia', 'bancolombia'],
    ['Otros', 'Software y dominio', 95_000, 15_168, 'armenia', 'bancolombia'],
    ['Comisiones', 'Cuota de manejo y comisiones Bancolombia', round100(int(38_000, 62_000)), 0, 'armenia', 'bancolombia'],
  ]
  for (const [category, description, amount, tax, branch, accountId] of fixed) {
    at(day, int(8, 12), int(0, 59))
    await run(DIANA, ctx => ops.createExpense(ctx, { category, description, amount, tax, branch, accountId, userId: DIANA }))
  }
}

async function collectionsToday(day: string, branch: BranchId) {
  if (!chance(0.35)) return
  at(day, int(10, 18), int(0, 59))
  await run(sellerOf[branch], ctx =>
    ops.createCollection(ctx, {
      entity: chance(0.6) ? 'Sistecrédito' : 'Addi',
      customerName: `${pick(firstNames)} ${pick(lastNames)}`,
      customerDoc: newDoc(),
      amount: round100(int(45_000, 260_000)),
      branch,
      userId: sellerOf[branch],
    } as never),
  ).catch(e => console.warn('recaudo', (e as Error).message))
}

async function settleEntities(day: string) {
  for (const methodId of ['addi', 'sistecredito', 'sumaspay']) {
    const rows = (await db.prepare("SELECT data FROM receivables WHERE status = 'pendiente' AND at <= ?").bind(new RealDate(fakeNow).toISOString()).all<{ data: string }>()).results
      .map(r => JSON.parse(r.data) as Receivable)
      .filter(r => r.methodId === methodId)
    const name = methodId === 'addi' ? 'Addi' : methodId === 'sistecredito' ? 'Sistecrédito' : 'SumasPay'
    const collections = (await db.prepare("SELECT data FROM collections WHERE status = 'pendiente'").all<{ data: string }>()).results.map(r => JSON.parse(r.data)).filter((c: { entity: string }) => c.entity === name)
    if (!rows.length && !collections.length) continue
    at(day, 9, int(10, 50))
    await run(VALERIA, ctx => ops.settle(ctx, { methodId, receivableIds: rows.map(r => r.id), collectionIds: collections.map((c: { id: string }) => c.id), accountId: 'bancolombia' })).catch(e =>
      console.warn('cruce', methodId, (e as Error).message),
    )
  }
}

async function abonos(day: string, branch: BranchId) {
  // Customers who owe pay something back a few times a week; some never come back (aging report).
  if (!chance(0.55)) return
  const c = pick(fiadoCustomers)
  if (c.docNumber.endsWith('7')) return // these ones never pay: they end up in "más de 90 días"
  const credit = (await run(DIANA, ctx => ops.customerCredit(ctx, c.id))) as { debt: number }
  if (credit.debt < 5_000) return
  const amount = chance(0.45) ? credit.debt : round100(credit.debt * (0.25 + rand() * 0.5))
  at(day, int(10, 19), int(0, 59))
  const methodId = weighted([['efectivo', 55], ['nequi', 25], ['transferencia', 20]])
  await run(sellerOf[branch], ctx => ops.addCreditPayment(ctx, { customerId: c.id, amount, methodId, branch, accountId: ACCOUNT_OF[methodId] ?? undefined })).catch(e =>
    console.warn('abono', (e as Error).message),
  )
}

async function returns(day: string) {
  // About 1 in 90 sales comes back: defective, wrong tone, exchange.
  const candidates = sales.filter(s => s.day < day && s.day >= days[Math.max(0, days.indexOf(day) - 20)] && s.sale.status === 'activa')
  if (!candidates.length || !chance(0.75)) return
  const { sale } = pick(candidates)
  const fresh = JSON.parse((await db.prepare('SELECT data FROM sales WHERE id = ?').bind(sale.id).first<{ data: string }>())!.data) as Sale
  if (fresh.status !== 'activa') return
  const full = chance(0.25)
  const lines = full ? fresh.lines.map(l => ({ variantId: l.variantId, qty: l.qty })) : [{ variantId: fresh.lines[0].variantId, qty: 1 }]
  const amount = lines.reduce((a, l) => a + fresh.lines.find(x => x.variantId === l.variantId)!.unitPrice * l.qty, 0) + (full ? fresh.surchargeTotal : 0)
  const m = fresh.payments[0].methodId
  const method = m === 'fiado' ? 'fiado' : ['addi', 'sistecredito', 'sumaspay'].includes(m) ? 'entidad' : fresh.customerId && chance(0.5) ? 'saldo' : TRANSFER_METHODS.has(m) ? 'cuenta' : 'efectivo'
  at(day, int(10, 18), int(0, 59))
  await run(DIANA, ctx =>
    ops.returnSale(ctx, {
      saleId: fresh.id,
      lines,
      reason: pick(['Producto defectuoso', 'Cambio de tono', 'Cliente no quedó satisfecha', 'Error en la venta', 'Alergia al producto', 'Cambio por otro producto']),
      approvedBy: DIANA,
      branch: fresh.branch,
      refund: [{ method: method as never, amount, accountId: method === 'cuenta' ? 'bancolombia' : undefined }],
      customerId: fresh.customerId,
      online: true,
    }),
  ).catch(e => console.warn('devolución', (e as Error).message))
}

async function quotes(day: string) {
  if (!chance(0.45)) return
  const branch: BranchId = chance(0.6) ? 'armenia' : 'quimbaya'
  const wholesale = chance(0.6)
  const c = wholesale ? pick(wholesaleCustomers) : pick(detalCustomers)
  const lines = buildLines(branch, wholesale)
  at(day, int(10, 17), int(0, 59))
  const q = (await run(sellerOf[branch], ctx =>
    ops.createQuote(ctx, { customerId: c.id, customerName: c.name, priceList: wholesale ? 'distribuidor' : 'detal', lines, validDays: pick([3, 8, 15]) }),
  )) as { id: string }
  if (chance(0.45)) openQuotes.push({ id: q.id, customerId: c.id, lines, priceList: wholesale ? 'distribuidor' : 'detal', branch, day })
}

async function convertQuotes(day: string) {
  for (const q of openQuotes.filter(x => x.day < day && chance(0.4))) {
    at(day, int(10, 17), int(0, 59))
    await sell(day, q.branch, { wholesale: q.priceList === 'distribuidor', lines: q.lines, customerId: q.customerId, quoteId: q.id }).catch(e => console.warn('cotización→venta', (e as Error).message))
    openQuotes.splice(openQuotes.indexOf(q), 1)
  }
}

async function bankMoves(day: string) {
  const d = +day.slice(8, 10)
  at(day, 11, int(0, 50))
  if (weekday(day) === 1) await run(DIANA, ctx => ops.moveMoney(ctx, { kind: 'traslado', from: 'nequi', to: 'bancolombia', amount: round100(int(1_500_000, 3_500_000)), note: 'Pasar saldo de Nequi al banco' })).catch(() => null)
  if (weekday(day) === 4) await run(DIANA, ctx => ops.moveMoney(ctx, { kind: 'traslado', from: 'daviplata', to: 'bancolombia', amount: round100(int(300_000, 700_000)), note: 'Pasar saldo de Daviplata al banco' })).catch(() => null)
  if (d === 5 || d === 20) await run(DIANA, ctx => ops.moveMoney(ctx, { kind: 'retiro', from: 'bancolombia', to: null, amount: d === 5 ? 3_000_000 : 2_000_000, note: 'Retiro de la dueña' })).catch(() => null)
}

// ── 7. Run it ─────────────────────────────────────────────────────────────
await createCustomers()
await createSuppliers()
await createEmployees()
await openingBalances()
at(START, 7, 30)
await run(DIANA, ctx => ops.cashSessions(ctx))

let lastMonth = ''
for (const day of days) {
  const month = day.slice(0, 7)
  if (month !== lastMonth) {
    if (lastMonth) {
      at(day, 8, 5)
      await run(DIANA, ctx => ops.runPayroll(ctx, lastMonth, DIANA, 'bancolombia')).catch(e => console.warn('nómina', (e as Error).message))
    }
    await monthlyExpenses(day)
    lastMonth = month
  }
  await receiveTransfers(day)
  await verifyTransfers(day)
  if (weekday(day) === 2) await weeklyTransfer(day)
  if (weekday(day) === 3 || weekday(day) === 5) await purchase(day)
  if (weekday(day) === 1) await purchase(day)
  if (weekday(day) === 2 && chance(0.5)) await purchase(day)
  if (day.endsWith('-14') || day.endsWith('-28')) await paySuppliers(day)
  if (weekday(day) === 1 || weekday(day) === 4) await settleEntities(day)
  await bankMoves(day)
  await quotes(day)
  await convertQuotes(day)

  for (const branch of ['armenia', 'quimbaya'] as BranchId[]) {
    const n = salesToday(day, branch)
    const minutes = Array.from({ length: n }, () => int(9 * 60, 19 * 60 + 40)).sort((a, b) => a - b)
    for (const m of minutes) {
      at(day, Math.floor(m / 60), m % 60)
      const wholesale = chance(branch === 'quimbaya' ? 0.06 : 0.04)
      const sale = await sell(day, branch, { wholesale }).catch(e => {
        console.warn('venta', (e as Error).message)
        return null
      })
      if (sale) sale.payments.forEach((p, index) => TRANSFER_METHODS.has(p.methodId) && pendingTransferChecks.push({ sale, index, day }))
    }
    await collectionsToday(day, branch)
    await abonos(day, branch)
    await dailyCashExpenses(day, branch)
    if (chance(0.04)) {
      at(day, int(10, 18), int(0, 59))
      await run(sellerOf[branch], ctx => ops.openDrawer(ctx, { branch, reason: pick(['Cambio de billete', 'Cambio de moneda para otro local', 'Revisar billete falso']) }))
    }
  }
  await returns(day)
  await closeDay(day)
  if (day.endsWith('-01') || day.endsWith('-15')) console.log(day, `ventas: ${sales.length}`)
}
// The last month's payroll is not paid yet (it is still December).

// A December bank statement for the accountant to reconcile.
{
  at(END, 21, 0)
  const moves = (await db.prepare("SELECT data FROM money_moves WHERE at >= '2026-12-01' AND (json_extract(data,'$.to') = 'bancolombia' OR json_extract(data,'$.from') = 'bancolombia')").all<{ data: string }>()).results.map(r => JSON.parse(r.data))
  const lines = moves.slice(0, 60).map((m: { at: string; amount: number; to: string; note: string }) => ({
    accountId: 'bancolombia',
    date: m.at.slice(0, 10),
    description: m.to === 'bancolombia' ? `CONSIGNACION ${m.note || 'EFECTIVO'}`.toUpperCase() : `RETIRO ${m.note || ''}`.toUpperCase(),
    amount: m.to === 'bancolombia' ? m.amount : -m.amount,
  }))
  lines.push({ accountId: 'bancolombia', date: '2026-12-05', description: 'CUOTA MANEJO TARJETA DEBITO', amount: -14_900 })
  lines.push({ accountId: 'bancolombia', date: '2026-12-10', description: 'IMPTO GOBIERNO 4X1000', amount: -87_340 })
  lines.push({ accountId: 'bancolombia', date: '2026-12-15', description: 'ABONO INTERESES AHORROS', amount: 3_215 })
  await run(VALERIA, ctx => ops.importBankLines(ctx, lines))
}

// ── 8. Opening inventory so every variant ends where it is today ──────────
const finals = (await db.prepare('SELECT variant_id, branch, qty FROM stock').all<{ variant_id: string; branch: BranchId; qty: number }>()).results
let fixed = 0
const stmts: D1PreparedStatement[] = []
for (const f of finals) {
  const key = `${f.variant_id}|${f.branch}`
  const want = target.get(key) ?? 0
  const delta = want - f.qty
  if (!delta) continue
  fixed++
  const opening = await db.prepare("SELECT id, data FROM kardex WHERE ref = ? AND branch = ? AND json_extract(data,'$.type') = 'inicial'").bind(f.variant_id, f.branch).first<{ id: string; data: string }>()
  if (opening) {
    const d = JSON.parse(opening.data)
    d.qty += delta
    d.balance += delta
    stmts.push(db.prepare('UPDATE kardex SET data = ? WHERE id = ?').bind(JSON.stringify(d), opening.id))
  } else {
    const id = crypto.randomUUID()
    const d = { id, variantId: f.variant_id, branch: f.branch, type: 'inicial', qty: delta, balance: delta, ref: 'Inventario inicial (Alegra)', userId: DIANA, at: '2026-06-30T13:00:00.000Z' }
    stmts.push(db.prepare("INSERT INTO kardex (id, at, branch, status, ref, data) VALUES (?, ?, ?, 'inicial', ?, ?)").bind(id, d.at, f.branch, f.variant_id, JSON.stringify(d)))
  }
  // Every later balance moves by the same amount.
  stmts.push(
    db
      .prepare("UPDATE kardex SET data = json_set(data, '$.balance', json_extract(data,'$.balance') + ?) WHERE ref = ? AND branch = ? AND json_extract(data,'$.type') <> 'inicial'")
      .bind(delta, f.variant_id, f.branch),
  )
  stmts.push(db.prepare('UPDATE stock SET qty = ? WHERE variant_id = ? AND branch = ?').bind(want, f.variant_id, f.branch))
}
for (let i = 0; i < stmts.length; i += 200) await db.batch(stmts.slice(i, i + 200))
// The opening inventory is dated before the history.
await db.prepare("UPDATE kardex SET at = '2026-06-30T13:00:00.000Z', data = json_set(data, '$.at', '2026-06-30T13:00:00.000Z') WHERE json_extract(data,'$.type') = 'inicial'").run()
// Transfers into a branch can still dip a balance below zero mid-history: those variants start
// with a little more opening stock in that branch (a few hundred units in total).
const dips = (
  await db
    .prepare("SELECT ref v, branch b, -min(json_extract(data,'$.balance')) d FROM kardex GROUP BY 1, 2 HAVING min(json_extract(data,'$.balance')) < 0")
    .all<{ v: string; b: string; d: number }>()
).results
const dipStmts = dips.flatMap(({ v, b, d }) => [
  db.prepare("UPDATE kardex SET data = json_set(data, '$.balance', json_extract(data,'$.balance') + ?) WHERE ref = ? AND branch = ?").bind(d, v, b),
  db.prepare("UPDATE kardex SET data = json_set(data, '$.qty', json_extract(data,'$.qty') + ?) WHERE ref = ? AND branch = ? AND json_extract(data,'$.type') = 'inicial'").bind(d, v, b),
  db.prepare('UPDATE stock SET qty = qty + ? WHERE variant_id = ? AND branch = ?').bind(d, v, b),
])
for (let i = 0; i < dipStmts.length; i += 150) await db.batch(dipStmts.slice(i, i + 150))
console.log(`Saldos bajo cero corregidos: ${dips.length} productos, ${dips.reduce((a, x) => a + x.d, 0)} unidades`)
const negative = await db.prepare("SELECT count(*) n FROM kardex WHERE json_extract(data,'$.balance') < 0").first<{ n: number }>()
const endStock = (await db.prepare('SELECT sum(qty) n FROM stock').first<{ n: number }>())!.n
console.log(`Inventario inicial ajustado en ${fixed} filas. Stock final ${endStock} (objetivo ${initialStock}). Saldos negativos en kardex: ${negative!.n}`)

const totals = await db.prepare("SELECT substr(at,1,7) m, count(*) n, sum(json_extract(data,'$.total')) t FROM sales GROUP BY 1 ORDER BY 1").all()
console.table(totals.results)
await dispose()
