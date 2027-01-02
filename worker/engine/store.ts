import type { AuditEvent, AuditSeverity, BranchId, KardexType, Product } from '../../src/lib/types'

/**
 * Collections of business records. Each one is a D1 table with the same columns:
 * id, at, branch, status, ref (copies used to filter and sort) and data (the full JSON).
 */
type Columns = { at?: (o: any) => string; branch?: (o: any) => string | null; status?: (o: any) => string | null; ref?: (o: any) => string | null }

export const COLLECTIONS = {
  products: { ref: o => o.category, status: o => (o.archived ? 'archivado' : null) },
  customers: { ref: o => o.docNumber },
  sales: { at: o => o.createdAt, branch: o => o.branch, status: o => o.dianStatus, ref: o => o.number },
  quotes: { at: o => o.createdAt, status: o => o.status, ref: o => o.number },
  transfers: { at: o => o.createdAt, status: o => o.status, ref: o => o.number },
  purchases: { at: o => o.createdAt, branch: o => o.branch, status: o => o.status ?? 'pagada', ref: o => o.supplierId ?? o.invoiceNumber },
  expenses: { at: o => o.at, branch: o => o.branch, ref: o => o.category },
  receivables: { at: o => o.dueDate, status: o => o.status, ref: o => o.saleId },
  credit_movements: { at: o => o.at, branch: o => o.branch, status: o => o.type, ref: o => o.customerId },
  kardex: { at: o => o.at, branch: o => o.branch, status: o => o.type, ref: o => o.variantId },
  cash_sessions: { at: o => o.openedAt, branch: o => o.branch, status: o => (o.closedAt ? 'cerrada' : 'abierta') },
  collections: { at: o => o.at, branch: o => o.branch, status: o => (o.verified ? 'entregado' : 'pendiente') },
  audit: { at: o => o.at, branch: o => o.branch, status: o => o.severity },
  drawer_openings: { at: o => o.at, branch: o => o.branch },
  web_orders: { at: o => o.createdAt, status: o => o.status, ref: o => String(o.number) },
  counts: { at: o => o.createdAt, branch: o => o.branch, status: o => o.status, ref: o => o.number },
  bank_lines: { at: o => o.date, ref: o => o.matchedWith ?? null },
  employees: { branch: o => o.branch },
  payroll_runs: { at: o => o.createdAt, ref: o => o.period },
  suppliers: { status: o => (o.active ? 'activo' : 'inactivo'), ref: o => o.nit },
  supplier_payments: { at: o => o.at, ref: o => o.supplierId },
  money_moves: { at: o => o.at, branch: o => o.branch, status: o => o.kind },
  settlements: { at: o => o.at, ref: o => o.methodId },
} satisfies Record<string, Columns>

export type Collection = keyof typeof COLLECTIONS

export type Where = { branch?: string; from?: string; to?: string; status?: string; ref?: string; order?: 'asc' | 'desc'; limit?: number }

/**
 * A list already in JSON, sent to the browser as it is stored: the Worker never parses
 * and re-serializes the rows, which is most of the CPU time of a big list.
 */
export class RawJson {
  constructor(readonly json: string) {}
}

const collator = new Intl.Collator('es')

export const now = () => new Date().toISOString()
export const uid = () => crypto.randomUUID()

/**
 * Unit of work over D1. Reads go to the database right away; every write is queued
 * and sent in one batch by commit(), which D1 runs as a single transaction.
 */
export class Store {
  private writes: D1PreparedStatement[] = []
  private products: Product[] | null = null
  /** Products read one by one in this request (same object every time, so edits add up). */
  private loaded = new Map<string, Product>()
  readonly alerts: AuditEvent[] = []

  constructor(readonly db: D1Database) {}

  async all<T>(coll: Collection, where: Where = {}): Promise<T[]> {
    const { results } = await this.select(coll, where)
    return results.map(r => JSON.parse(r.data) as T)
  }

  /** Same rows as all(), but as one JSON array string for the browser (no parsing on the Worker). */
  async allRaw(coll: Collection, where: Where = {}): Promise<RawJson> {
    const { results } = await this.select(coll, where)
    return new RawJson(`[${results.map(r => r.data).join(',')}]`)
  }

  private select(coll: Collection, where: Where) {
    const clauses: string[] = []
    const params: unknown[] = []
    if (where.branch) (clauses.push('branch = ?'), params.push(where.branch))
    if (where.from) (clauses.push('at >= ?'), params.push(where.from))
    if (where.to) (clauses.push('at <= ?'), params.push(where.to))
    if (where.status) (clauses.push('status = ?'), params.push(where.status))
    if (where.ref) (clauses.push('ref = ?'), params.push(where.ref))
    const sql = `SELECT data FROM ${coll}${clauses.length ? ` WHERE ${clauses.join(' AND ')}` : ''} ORDER BY at ${where.order === 'asc' ? 'ASC' : 'DESC'}${where.limit ? ` LIMIT ${Math.floor(where.limit)}` : ''}`
    return this.db
      .prepare(sql)
      .bind(...params)
      .all<{ data: string }>()
  }

  async get<T>(coll: Collection, id: string): Promise<T | null> {
    const row = await this.db.prepare(`SELECT data FROM ${coll} WHERE id = ?`).bind(id).first<{ data: string }>()
    return row ? (JSON.parse(row.data) as T) : null
  }

  /** Insert or replace a record (queued until commit). */
  put<T extends { id: string }>(coll: Collection, obj: T) {
    const cols = COLLECTIONS[coll] as Columns
    let data: unknown = obj
    if (coll === 'products') {
      // Stock is kept in its own table; the product row never stores it.
      const p = obj as unknown as Product
      data = { ...p, variants: p.variants.map(v => ({ ...v, stock: { armenia: 0, quimbaya: 0 } })) }
    }
    this.writes.push(
      this.db
        .prepare(
          `INSERT INTO ${coll} (id, at, branch, status, ref, data) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET at = excluded.at, branch = excluded.branch, status = excluded.status, ref = excluded.ref, data = excluded.data`,
        )
        .bind(obj.id, cols.at?.(obj) ?? '', cols.branch?.(obj) ?? null, cols.status?.(obj) ?? null, cols.ref?.(obj) ?? null, JSON.stringify(data)),
    )
  }

  /** Every product with its live stock per branch. Cached for the request. */
  async allProducts(): Promise<Product[]> {
    if (this.products) return this.products
    const [products, stock] = await Promise.all([
      this.all<Product>('products', { order: 'asc' }),
      this.db.prepare('SELECT variant_id, branch, qty FROM stock').all<{ variant_id: string; branch: BranchId; qty: number }>(),
    ])
    const byVariant = new Map<string, Record<BranchId, number>>()
    for (const s of stock.results) {
      const cur = byVariant.get(s.variant_id) ?? { armenia: 0, quimbaya: 0 }
      cur[s.branch] = s.qty
      byVariant.set(s.variant_id, cur)
    }
    const live = products.filter(p => !p.archived)
    for (const p of live) for (const v of p.variants) v.stock = byVariant.get(v.id) ?? { armenia: 0, quimbaya: 0 }
    live.sort((a, b) => collator.compare(a.name, b.name))
    this.products = live
    return live
  }

  /**
   * The catalog for the browser: the product rows as stored plus the stock rows, joined
   * and sorted there. Nothing is parsed on the Worker.
   */
  async catalogRaw(): Promise<RawJson> {
    const [products, stock] = await Promise.all([
      this.db.prepare("SELECT data FROM products WHERE status IS NULL OR status <> 'archivado'").all<{ data: string }>(),
      this.db.prepare('SELECT variant_id, branch, qty FROM stock WHERE qty <> 0').all<{ variant_id: string; branch: BranchId; qty: number }>(),
    ])
    const stockJson = stock.results.map(s => `["${s.variant_id}","${s.branch}",${s.qty}]`).join(',')
    return new RawJson(`{"products":[${products.results.map(r => r.data).join(',')}],"stock":[${stockJson}]}`)
  }

  /**
   * One variant with its product and live stock. Reads only that product, not the whole
   * catalog: a sale with 3 lines reads 3 products instead of 1,700.
   */
  /**
   * Loads the products of many variants with a few scans instead of one per variant (a bulk
   * stock load sends hundreds of variants per request). Afterwards findVariant reads them from memory.
   */
  async preloadVariants(variantIds: string[]) {
    const known = new Set<string>()
    for (const p of this.loaded.values()) for (const v of p.variants) known.add(v.id)
    const missing = [...new Set(variantIds)].filter(id => !known.has(id))
    const fresh: Product[] = []
    for (let i = 0; i < missing.length; i += 40) {
      const part = missing.slice(i, i + 40)
      const { results } = await this.db
        .prepare(`SELECT data FROM products WHERE ${part.map(() => 'instr(data, ?) > 0').join(' OR ')}`)
        .bind(...part.map(id => `"id":"${id}"`))
        .all<{ data: string }>()
      for (const r of results) {
        const p = JSON.parse(r.data) as Product
        if (!this.loaded.has(p.id)) {
          this.loaded.set(p.id, p)
          fresh.push(p)
        }
      }
    }
    const ids = fresh.flatMap(p => p.variants.map(v => v.id))
    const stock = new Map<string, Record<BranchId, number>>()
    for (let i = 0; i < ids.length; i += 90) {
      const part = ids.slice(i, i + 90)
      const { results } = await this.db
        .prepare(`SELECT variant_id, branch, qty FROM stock WHERE variant_id IN (${part.map(() => '?').join(',')})`)
        .bind(...part)
        .all<{ variant_id: string; branch: BranchId; qty: number }>()
      for (const s of results) stock.set(s.variant_id, { ...(stock.get(s.variant_id) ?? { armenia: 0, quimbaya: 0 }), [s.branch]: s.qty })
    }
    for (const p of fresh) for (const v of p.variants) v.stock = stock.get(v.id) ?? { armenia: 0, quimbaya: 0 }
  }

  async findVariant(variantId: string) {
    const pick = (p: Product) => {
      const v = p.variants.find(x => x.id === variantId)
      return v ? { product: p, variant: v } : null
    }
    if (this.products) {
      for (const p of this.products) if (pick(p)) return pick(p)
      return null
    }
    for (const p of this.loaded.values()) if (pick(p)) return pick(p)
    const row = await this.db.prepare('SELECT data FROM products WHERE instr(data, ?) > 0 LIMIT 1').bind(`"id":"${variantId}"`).first<{ data: string }>()
    if (!row) return null
    const product = JSON.parse(row.data) as Product
    const ids = product.variants.map(v => v.id)
    const { results } = await this.db
      .prepare(`SELECT variant_id, branch, qty FROM stock WHERE variant_id IN (${ids.map(() => '?').join(',')})`)
      .bind(...ids)
      .all<{ variant_id: string; branch: BranchId; qty: number }>()
    for (const v of product.variants) {
      v.stock = { armenia: 0, quimbaya: 0 }
      for (const s of results) if (s.variant_id === v.id) v.stock[s.branch] = s.qty
    }
    this.loaded.set(product.id, product)
    return pick(product)
  }

  /**
   * Moves stock and writes the kardex line with the balance after the move.
   * Services (fletes) have no stock row, so nothing is written for them.
   */
  moveStock(variantId: string, branch: BranchId, qty: number, type: KardexType, ref: string, userId: string) {
    const at = now()
    const id = uid()
    this.writes.push(this.db.prepare('UPDATE stock SET qty = qty + ? WHERE variant_id = ? AND branch = ?').bind(qty, variantId, branch))
    this.writes.push(
      this.db
        .prepare(
          `INSERT INTO kardex (id, at, branch, status, ref, data)
           SELECT ?, ?, ?, ?, ?, json_object('id', ?, 'variantId', ?, 'branch', ?, 'type', ?, 'qty', ?, 'balance', qty, 'ref', ?, 'userId', ?, 'at', ?)
           FROM stock WHERE variant_id = ? AND branch = ?`,
        )
        .bind(id, at, branch, type, variantId, id, variantId, branch, type, qty, ref, userId, at, variantId, branch),
    )
  }

  /** Creates the stock rows of a new variant (so later moves have a row to change). */
  initStock(variantId: string, stock: Partial<Record<BranchId, number>> = {}) {
    for (const branch of ['armenia', 'quimbaya'] as BranchId[]) {
      this.writes.push(this.db.prepare('INSERT INTO stock (variant_id, branch, qty) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').bind(variantId, branch, Math.round(stock[branch] ?? 0)))
    }
  }

  log(userId: string, branch: BranchId | null, action: string, detail: string, severity: AuditSeverity = 'info') {
    const event: AuditEvent = { id: uid(), at: now(), userId, branch, action, detail, severity }
    this.put('audit', event)
    if (severity !== 'info' || action === 'Cierre de caja cuadrado') this.alerts.push(event)
  }

  /** Next document number. Runs right away (atomic in SQLite) so two cashiers never get the same one. */
  async next(name: string, start = 1): Promise<number> {
    const row = await this.db.prepare('INSERT INTO counters (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = value + 1 RETURNING value').bind(name, start).first<{ value: number }>()
    return row!.value
  }

  async setting<T>(key: string): Promise<T | null> {
    const row = await this.db.prepare('SELECT data FROM settings WHERE key = ?').bind(key).first<{ data: string }>()
    return row ? (JSON.parse(row.data) as T) : null
  }

  putSetting(key: string, value: unknown) {
    this.writes.push(this.db.prepare('INSERT INTO settings (key, data) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET data = excluded.data').bind(key, JSON.stringify(value)))
  }

  raw(stmt: D1PreparedStatement) {
    this.writes.push(stmt)
  }

  async commit() {
    if (!this.writes.length) return
    const batch = this.writes
    this.writes = []
    this.products = null
    this.loaded.clear()
    await this.db.batch(batch)
  }
}
