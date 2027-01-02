/**
 * Demo backend. Everything lives in memory and is saved to localStorage, so the
 * demo works with no server. In the real system these functions become
 * Supabase calls; the screens and TanStack Query hooks stay the same.
 */
import * as seed from './seed'
import { needsCheck } from '@/lib/transfers'
import type {
  TransferCheck,
  Account,
  BankLine,
  Branch,
  Employee,
  InventoryCount,
  InvoicingSettings,
  PaymentMethod,
  PayrollRun,
  User,
  WebOrder,
  AuditEvent,
  AuditSeverity,
  BranchId,
  CashSession,
  CreditMovement,
  Customer,
  DocType,
  DrawerOpening,
  Expense,
  KardexEntry,
  KardexType,
  Payment,
  PriceList,
  Product,
  Purchase,
  PurchaseLine,
  Quote,
  Receivable,
  Sale,
  SaleLine,
  ThirdPartyCollection,
  Transfer,
  MoneyMove,
  RefundMethod,
  Settlement,
  Supplier,
  SupplierPayment,
} from '../types'
import { randomCufe, taxOf, uid } from '../format'
import { cashAccountOf, cashSummaryOf } from '../ledger'
import { DEFAULT_QUOTE_MESSAGE } from '../quoteMessage'

type DB = {
  products: Product[]
  customers: Customer[]
  sales: Sale[]
  quotes: Quote[]
  transfers: Transfer[]
  purchases: Purchase[]
  expenses: Expense[]
  receivables: Receivable[]
  creditMovements: CreditMovement[]
  kardex: KardexEntry[]
  cashSessions: CashSession[]
  collections: ThirdPartyCollection[]
  audit: AuditEvent[]
  drawerOpenings: DrawerOpening[]
  users: User[]
  accounts: Account[]
  paymentMethods: PaymentMethod[]
  branches: Branch[]
  invoicing: InvoicingSettings
  webOrders: WebOrder[]
  counts: InventoryCount[]
  bankLines: BankLine[]
  employees: Employee[]
  payrollRuns: PayrollRun[]
  suppliers: Supplier[]
  supplierPayments: SupplierPayment[]
  moneyMoves: MoneyMove[]
  settlements: Settlement[]
  seq: { pos: number; fe: number; nc: number; quote: number; transfer: number; count: number; int: number; ce: number; move: number; settlement: number; dev: number; rc: number }
}

const KEY = 'lila-gestion-demo-v2'

const fresh = (): DB =>
  structuredClone({
    products: seed.products,
    customers: seed.customers,
    sales: seed.sales,
    quotes: seed.quotes,
    transfers: seed.transfers,
    purchases: seed.purchases,
    expenses: seed.expenses,
    receivables: seed.receivables,
    creditMovements: seed.creditMovements,
    kardex: seed.kardex,
    cashSessions: seed.cashSessions,
    collections: seed.collections,
    audit: seed.audit,
    drawerOpenings: seed.drawerOpenings,
    users: seed.users,
    accounts: seed.accounts,
    paymentMethods: [
      ...seed.paymentMethods,
      { id: 'wompi', name: 'Wompi (web)', kind: 'inmediato', surchargeWholesalePct: 0, commissionPct: 0, commissionPlusTax: false, payoutDays: 0, accountId: 'bancolombia', opensDrawer: false },
    ],
    branches: seed.branches,
    invoicing: { ...seed.invoicing, quoteMessage: DEFAULT_QUOTE_MESSAGE },
    webOrders: seed.webOrders,
    counts: seed.counts,
    bankLines: seed.bankLines,
    employees: seed.employees,
    payrollRuns: seed.payrollRuns,
    suppliers: seed.suppliers,
    supplierPayments: seed.supplierPayments,
    moneyMoves: [],
    settlements: [],
    seq: {
      pos: 6400,
      fe: 1010,
      nc: 41,
      quote: 41,
      transfer: 118,
      count: 7,
      int: seed.sales.filter(s => s.docType === 'interna').length,
      ce: seed.supplierPayments.length,
      move: 0,
      settlement: 0,
      dev: 0,
      rc: 0,
    },
  })

function load(): DB {
  try {
    const raw = localStorage.getItem(KEY)
    // Data saved by an older demo version keeps working: missing parts come from the seed.
    if (raw) {
      const base = fresh()
      const saved = JSON.parse(raw) as Partial<DB>
      return { ...base, ...saved, seq: { ...base.seq, ...saved.seq }, invoicing: { ...base.invoicing, ...saved.invoicing } }
    }
  } catch {
    /* storage unavailable: start fresh */
  }
  return fresh()
}

let db = load()

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db))
  } catch {
    /* ignore quota / private mode */
  }
}

/** Simulated network latency so loading states and skeletons are visible. */
const wait = (ms = 350) => new Promise(r => setTimeout(r, ms))
const now = () => new Date().toISOString()

/** Settings the owner can edit (read synchronously by the screens). */
export const staticData = {
  get users() {
    return db.users
  },
  get accounts() {
    return db.accounts
  },
  get paymentMethods() {
    return db.paymentMethods
  },
  get branches() {
    return db.branches
  },
  get invoicing() {
    return db.invoicing
  },
}

export const findVariant = (variantId: string) => {
  for (const p of db.products) {
    const v = p.variants.find(x => x.id === variantId)
    if (v) return { product: p, variant: v }
  }
  return null
}

/** Screens subscribe here to push alerts (Telegram preview and the real bot). */
type AlertListener = (event: AuditEvent) => void
const alertListeners = new Set<AlertListener>()
export const subscribeAlerts = (fn: AlertListener) => {
  alertListeners.add(fn)
  return () => alertListeners.delete(fn)
}
/** Everything yellow or red, plus clean cash closings (the owner wants to know those too). */
const NOTIFY_INFO = new Set(['Cierre de caja cuadrado'])

function log(userId: string, branch: BranchId | null, action: string, detail: string, severity: AuditSeverity = 'info') {
  const event: AuditEvent = { id: uid(), at: now(), userId, branch, action, detail, severity }
  db.audit.unshift(event)
  if (severity !== 'info' || NOTIFY_INFO.has(action)) alertListeners.forEach(fn => fn(event))
}

function moveStock(variantId: string, branch: BranchId, qty: number, type: KardexType, ref: string, userId: string) {
  const found = findVariant(variantId)
  if (!found || found.product.isService) return
  found.variant.stock[branch] += qty
  db.kardex.unshift({ id: uid(), variantId, branch, type, qty, balance: found.variant.stock[branch], ref, userId, at: now() })
}

export const api = {
  async reset() {
    db = fresh()
    save()
  },

  // ── Catalog ────────────────────────────────────────────────
  async products() {
    await wait()
    return db.products
  },
  /** Barcode or free text. Barcodes match exactly; text matches name, brand or variant. */
  async findByCode(code: string) {
    const c = code.trim()
    for (const p of db.products) for (const v of p.variants) if (v.barcodes.includes(c)) return { product: p, variant: v }
    return null
  },
  async deleteProduct(input: { productId: string; reason: string; userId?: string }) {
    await wait(400)
    const p = db.products.find(x => x.id === input.productId)
    if (!p) throw new Error('Producto no encontrado')
    let units = 0
    for (const v of p.variants)
      for (const b of ['armenia', 'quimbaya'] as BranchId[])
        if (v.stock[b]) {
          units += v.stock[b]
          moveStock(v.id, b, -v.stock[b], 'ajuste', `Eliminado · ${input.reason}`, input.userId ?? 'u-diana')
        }
    db.products = db.products.filter(x => x.id !== p.id)
    log(input.userId ?? 'u-diana', null, 'Producto eliminado', p.name)
    save()
    return { units }
  },
  async deleteProducts(input: { productIds: string[]; reason: string; userId?: string }) {
    let units = 0
    for (const productId of input.productIds) units += (await api.deleteProduct({ productId, reason: input.reason, userId: input.userId })).units
    return { products: input.productIds.length, units }
  },
  async addBarcode(variantId: string, code: string, userId: string) {
    await wait(250)
    const found = findVariant(variantId)
    if (!found) throw new Error('Producto no encontrado')
    const taken = await api.findByCode(code)
    if (taken) throw new Error(`Ese código ya pertenece a ${taken.product.name} · ${taken.variant.name}`)
    found.variant.barcodes.push(code)
    log(userId, null, 'Código de barras agregado', `${found.product.name} · ${found.variant.name}: ${code}`)
    save()
  },
  async saveProduct(product: Product, userId: string) {
    await wait(400)
    const i = db.products.findIndex(p => p.id === product.id)
    if (i >= 0) {
      // Stock only changes through sales, purchases and counts.
      const before = db.products[i]
      product.variants.forEach(v => (v.stock = before.variants.find(x => x.id === v.id)?.stock ?? v.stock))
      db.products[i] = product
    } else db.products.push(product)
    log(userId, null, i >= 0 ? 'Producto modificado' : 'Producto creado', product.name)
    save()
  },
  async loadStock(lines: { variantId: string; branch: BranchId; qty: number; cost?: number }[]) {
    await wait(300)
    let moved = 0
    for (const l of lines) {
      const found = findVariant(l.variantId)
      if (!found) continue
      const qty = Math.max(0, Math.round(l.qty))
      const delta = qty - found.variant.stock[l.branch]
      if (delta) {
        moveStock(l.variantId, l.branch, delta, 'inicial', 'Inventario inicial (Alegra)', 'u-diana')
        moved++
      }
      if (l.cost) found.variant.cost = Math.round(l.cost)
    }
    save()
    return { moved, costs: 0 }
  },
  async importCatalog(products: Product[]) {
    await wait(300)
    for (const p of products) {
      const i = db.products.findIndex(x => x.id === p.id)
      if (i >= 0) db.products[i] = p
      else db.products.push(p)
    }
    save()
    return { products: products.length, newVariants: 0 }
  },
  async kardex(variantId: string) {
    await wait(250)
    return db.kardex.filter(k => k.variantId === variantId)
  },

  // ── Sales ──────────────────────────────────────────────────
  async sales() {
    await wait()
    return db.sales.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  },

  /**
   * Local-first: the sale, the stock movement and the cash entry are saved
   * immediately. The DIAN document is sent only when there is internet; if not,
   * it stays "pendiente" and syncPending() sends it later.
   */
  async createSale(input: {
    id: string
    docType: DocType
    priceList: PriceList
    branch: BranchId
    sellerId: string
    customerId: string | null
    lines: SaleLine[]
    payments: Payment[]
    online: boolean
    quoteId?: string
  }) {
    if (db.sales.some(s => s.id === input.id)) return db.sales.find(s => s.id === input.id)!
    const subtotal = input.lines.reduce((a, l) => a + l.unitPrice * l.qty, 0)
    const surchargeTotal = input.payments.reduce((a, p) => a + p.surcharge, 0)
    const number = input.docType === 'pos' ? `POSE${++db.seq.pos}` : input.docType === 'interna' ? `INT-${++db.seq.int}` : `LILA${++db.seq.fe}`
    const sale: Sale = {
      id: input.id,
      number,
      docType: input.docType,
      dianStatus: input.docType === 'interna' ? 'no_aplica' : 'pendiente',
      cufe: null,
      priceList: input.priceList,
      branch: input.branch,
      sellerId: input.sellerId,
      customerId: input.customerId,
      lines: input.lines,
      payments: input.payments,
      subtotal,
      surchargeTotal,
      total: subtotal + surchargeTotal,
      tax: input.lines.reduce((a, l) => a + taxOf(l.unitPrice * l.qty, l.taxRate), 0),
      cost: input.lines.reduce((a, l) => a + l.unitCost * l.qty, 0),
      createdAt: now(),
      status: 'activa',
      creditNotes: [],
      quoteId: input.quoteId,
    }
    db.sales.push(sale)
    input.lines.forEach(l => moveStock(l.variantId, input.branch, -l.qty, 'venta', number, input.sellerId))

    for (const p of input.payments) {
      const m = staticData.paymentMethods.find(x => x.id === p.methodId)!
      if (m.kind === 'entidad' && m.commissionPct > 0) {
        const gross = p.amount + p.surcharge
        const commission = Math.round((gross * m.commissionPct) / 100)
        const commissionTax = m.commissionPlusTax ? Math.round(commission * 0.19) : 0
        const due = new Date()
        due.setDate(due.getDate() + m.payoutDays)
        db.receivables.push({
          id: uid(),
          saleId: sale.id,
          saleNumber: number,
          methodId: m.id,
          gross,
          commission,
          commissionTax,
          net: gross - commission - commissionTax,
          dueDate: due.toISOString(),
          status: 'pendiente',
          receivedAt: null,
        })
      }
      if (m.kind === 'fiado' && input.customerId) {
        db.creditMovements.push({
          id: uid(),
          customerId: input.customerId,
          type: 'cargo',
          amount: p.amount + p.surcharge,
          ref: number,
          methodId: m.id,
          branch: input.branch,
          userId: input.sellerId,
          at: now(),
        })
      }
      if (m.id === 'proveedor' && p.supplierId) {
        const customer = db.customers.find(c => c.id === input.customerId)
        await api.paySupplier(
          { supplierId: p.supplierId, amount: p.amount + p.surcharge, accountId: null, fromCustomer: { customerId: input.customerId, name: customer?.name ?? 'Consumidor final', ref: number } },
          input.sellerId,
        )
      }
    }
    if (input.quoteId) {
      const q = db.quotes.find(x => x.id === input.quoteId)
      if (q) {
        q.status = 'convertida'
        q.saleId = sale.id
      }
    }
    save()

    if (input.online && input.docType !== 'interna') {
      await wait(1100) // provider + DIAN validation
      sale.dianStatus = 'aceptada'
      sale.cufe = randomCufe()
      save()
    }
    return sale
  },

  /** Sends every document that was created without internet. */
  async syncPending() {
    const pending = db.sales.filter(s => s.dianStatus === 'pendiente')
    for (const s of pending) {
      await wait(500)
      s.dianStatus = 'aceptada'
      s.cufe = randomCufe()
    }
    save()
    return pending.length
  },

  async findSale(code: string) {
    await wait(300)
    const c = code.trim().toUpperCase()
    return db.sales.find(x => x.number.toUpperCase() === c || x.cufe === code.trim().toLowerCase()) ?? null
  },
  /** Total or partial return. Always through a credit note: an electronic invoice is never deleted. */
  async returnSale(input: {
    saleId: string
    lines: { variantId: string; qty: number }[]
    reason: string
    approvedBy: string
    userId: string
    branch?: BranchId
    refund?: { method: RefundMethod; accountId?: string; amount: number }[]
    customerId?: string | null
  }) {
    await wait(900)
    const sale = db.sales.find(s => s.id === input.saleId)
    if (!sale) throw new Error('Venta no encontrada')
    const amount = input.lines.reduce((a, l) => {
      const line = sale.lines.find(x => x.variantId === l.variantId)!
      return a + line.unitPrice * l.qty
    }, 0)
    const branch = input.branch ?? sale.branch
    const refund = input.refund?.length ? input.refund : [{ method: 'efectivo' as RefundMethod, amount }]
    const returnedBefore = sale.creditNotes.reduce((a, c) => a + c.amount, 0)
    const number = sale.docType === 'interna' ? `DEV${++db.seq.dev}` : `NC${++db.seq.nc}`
    for (const r of refund) {
      if (r.method === 'efectivo' || r.method === 'cuenta')
        db.moneyMoves.push({
          id: uid(),
          number: `MV-${String(++db.seq.move).padStart(4, '0')}`,
          kind: 'devolucion',
          from: r.method === 'efectivo' ? cashAccountOf(branch) : (r.accountId ?? 'bancolombia'),
          to: null,
          amount: r.amount,
          note: `Devolución ${number} de ${sale.number}`,
          branch,
          userId: input.userId,
          at: now(),
        })
      const customerId = input.customerId ?? sale.customerId
      if ((r.method === 'saldo' || r.method === 'fiado') && customerId)
        db.creditMovements.push({
          id: uid(),
          customerId,
          type: 'abono',
          amount: r.amount,
          ref: number,
          methodId: 'nota_credito',
          allocations: r.method === 'fiado' ? [{ ref: sale.number, amount: r.amount }] : [],
          branch,
          userId: input.userId,
          at: now(),
        })
    }
    sale.creditNotes.push({
      id: uid(),
      number,
      reason: input.reason,
      amount,
      lines: input.lines,
      createdAt: now(),
      approvedBy: input.approvedBy,
      refund,
      dianStatus: sale.docType === 'interna' ? 'no_aplica' : 'aceptada',
      cude: sale.docType === 'interna' ? null : randomCufe(),
      userId: input.userId,
      branch,
    })
    sale.status = returnedBefore + amount >= sale.subtotal ? 'anulada' : 'devolucion_parcial'
    input.lines.forEach(l => moveStock(l.variantId, branch, l.qty, 'devolucion', number, input.userId))
    if (refund.some(r => r.method === 'entidad')) db.receivables.filter(r => r.saleId === sale.id && r.status === 'pendiente').forEach(r => (r.status = 'anulada'))
    log(
      input.userId,
      branch,
      sale.status === 'anulada' ? 'Venta anulada' : 'Devolución parcial',
      `${sale.number} → ${number} por ${Math.round(amount).toLocaleString('es-CO')}. Motivo: ${input.reason}`,
      'warning',
    )
    save()
    return number
  },
  async resendCreditNote(saleId: string, creditNoteId: string) {
    await wait(600)
    const cn = db.sales.find(x => x.id === saleId)?.creditNotes.find(c => c.id === creditNoteId)
    if (cn) Object.assign(cn, { dianStatus: 'aceptada', cude: randomCufe() })
    save()
    return cn
  },

  // ── Quotes ─────────────────────────────────────────────────
  async quotes() {
    await wait()
    return db.quotes.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  },
  async quote(id: string) {
    await wait(250)
    return db.quotes.find(q => q.id === id) ?? null
  },
  async createQuote(input: { customerId: string | null; customerName: string; priceList: PriceList; lines: SaleLine[]; validDays: number; userId: string }) {
    await wait(500)
    const valid = new Date()
    valid.setDate(valid.getDate() + input.validDays)
    const q: Quote = {
      id: uid(),
      number: `COT-${String(++db.seq.quote).padStart(4, '0')}`,
      customerId: input.customerId,
      customerName: input.customerName || 'Cliente',
      priceList: input.priceList,
      lines: input.lines,
      total: input.lines.reduce((a, l) => a + l.unitPrice * l.qty, 0),
      validUntil: valid.toISOString(),
      status: 'abierta',
      createdAt: now(),
    }
    db.quotes.push(q)
    log(input.userId, null, 'Cotización creada', `${q.number} para ${q.customerName}`)
    save()
    return q
  },
  async updateQuote(input: { id: string; customerId: string | null; customerName: string; priceList: PriceList; lines: SaleLine[]; validDays: number; userId: string }) {
    await wait(500)
    const old = db.quotes.find(q => q.id === input.id)
    if (!old) throw new Error('Cotización no encontrada')
    if (old.status === 'convertida') throw new Error(`${old.number} ya se pasó a venta y no se puede editar`)
    if (!input.lines.length) throw new Error('La cotización debe tener al menos un producto')
    const valid = new Date()
    valid.setDate(valid.getDate() + input.validDays)
    Object.assign(old, {
      customerId: input.customerId,
      customerName: input.customerName || old.customerName,
      priceList: input.priceList,
      lines: input.lines,
      total: input.lines.reduce((a, l) => a + l.unitPrice * l.qty, 0),
      validUntil: valid.toISOString(),
      status: 'abierta',
      updatedAt: now(),
    })
    log(input.userId, null, 'Cotización editada', `${old.number} para ${old.customerName}`)
    save()
    return old
  },

  // ── Transfers ──────────────────────────────────────────────
  async transfers() {
    await wait()
    return db.transfers.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  },
  async createTransfer(input: { from: BranchId; to: BranchId; lines: { variantId: string; name: string; qty: number }[]; userId: string }) {
    await wait(600)
    const number = `TR-${String(++db.seq.transfer).padStart(4, '0')}`
    db.transfers.push({
      id: uid(),
      number,
      from: input.from,
      to: input.to,
      lines: input.lines.map(l => ({ variantId: l.variantId, name: l.name, qtySent: l.qty, qtyReceived: null })),
      status: 'en_camino',
      sentBy: input.userId,
      receivedBy: null,
      createdAt: now(),
      receivedAt: null,
    })
    input.lines.forEach(l => moveStock(l.variantId, input.from, -l.qty, 'traslado_salida', number, input.userId))
    log(input.userId, input.from, 'Traslado enviado', `${number} · ${input.lines.reduce((a, l) => a + l.qty, 0)} unidades`)
    save()
    return number
  },
  async receiveTransfer(input: { id: string; received: Record<string, number>; userId: string }) {
    await wait(600)
    const t = db.transfers.find(x => x.id === input.id)
    if (!t) throw new Error('Traslado no encontrado')
    let missing = 0
    t.lines.forEach(l => {
      l.qtyReceived = input.received[l.variantId] ?? 0
      missing += l.qtySent - l.qtyReceived
      moveStock(l.variantId, t.to, l.qtyReceived, 'traslado_entrada', t.number, input.userId)
    })
    t.status = missing === 0 ? 'recibido' : 'con_diferencias'
    t.receivedBy = input.userId
    t.receivedAt = now()
    log(
      input.userId,
      t.to,
      missing === 0 ? 'Traslado recibido' : 'Traslado recibido con diferencias',
      missing === 0 ? t.number : `${t.number} · faltan ${missing} unidades`,
      missing === 0 ? 'info' : 'critical',
    )
    save()
    return missing
  },

  // ── Purchases ──────────────────────────────────────────────
  async purchases() {
    await wait()
    return db.purchases.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  },
  async suppliers() {
    await wait()
    return db.suppliers.slice().sort((a, b) => a.name.localeCompare(b.name, 'es'))
  },
  async saveSupplier(input: Omit<Supplier, 'id'> & { id?: string }, userId?: string) {
    await wait(400)
    if (!input.name?.trim()) throw new Error('Escribe el nombre del proveedor')
    const supplier: Supplier = { ...input, id: input.id || uid(), active: input.active ?? true }
    const i = db.suppliers.findIndex(x => x.id === supplier.id)
    if (i >= 0) db.suppliers[i] = supplier
    else db.suppliers.push(supplier)
    log(userId ?? 'u-diana', null, i >= 0 ? 'Proveedor modificado' : 'Proveedor creado', supplier.name)
    save()
    return supplier
  },
  async createPurchase(input: {
    supplierId: string
    invoiceNumber: string
    branch: BranchId
    lines: PurchaseLine[]
    source: 'xml' | 'manual'
    freight?: { amount: number; paidTo: 'proveedor' | 'transportadora'; carrier?: string; accountId?: string }
    payment: { type: 'contado' | 'credito'; accountId?: string | null; dueDays?: number }
    userId: string
  }) {
    await wait(800)
    const sup = db.suppliers.find(x => x.id === input.supplierId)
    if (!sup) throw new Error('Elige el proveedor')
    const units = input.lines.reduce((a, l) => a + l.qty, 0)
    const freightUnit = input.freight?.amount ? input.freight.amount / units : 0
    const lines = input.lines.map(l => ({ ...l, freightUnit }))
    const subtotal = lines.reduce((a, l) => a + l.unitCost * l.qty, 0)
    const tax = Math.round(lines.reduce((a, l) => a + (l.unitCost * l.qty * l.taxRate) / 100, 0))
    const total = subtotal + tax + (input.freight?.paidTo === 'proveedor' ? input.freight.amount : 0)
    const credit = input.payment.type === 'credito'
    const pu: Purchase = {
      id: uid(),
      supplierId: sup.id,
      supplier: sup.name,
      supplierNit: sup.nit,
      invoiceNumber: input.invoiceNumber,
      branch: input.branch,
      lines,
      subtotal,
      tax,
      total,
      source: input.source,
      createdAt: now(),
      userId: input.userId,
      freight: input.freight?.amount ? input.freight : undefined,
      dueDate: new Date(Date.now() + (credit ? (input.payment.dueDays ?? sup.creditDays) : 0) * 864e5).toISOString(),
      paid: credit ? 0 : total,
      status: credit ? 'pendiente' : 'pagada',
    }
    db.purchases.push(pu)
    lines.forEach(l => {
      const found = findVariant(l.variantId)
      if (found) {
        const totalQty = Math.max(found.variant.stock.armenia + found.variant.stock.quimbaya, 0)
        found.variant.cost = Math.round((found.variant.cost * totalQty + (l.unitCost + freightUnit) * l.qty) / (totalQty + l.qty))
        if (l.priceRetail) found.variant.priceRetail = l.priceRetail
        if (l.priceWholesale) found.variant.priceWholesale = l.priceWholesale
      }
      moveStock(l.variantId, input.branch, l.qty, 'compra', input.invoiceNumber, input.userId)
    })
    if (!credit)
      db.supplierPayments.push({
        id: uid(),
        number: `CE-${String(++db.seq.ce).padStart(4, '0')}`,
        supplierId: sup.id,
        amount: total,
        accountId: input.payment.accountId ?? 'bancolombia',
        allocations: [{ purchaseId: pu.id, invoiceNumber: pu.invoiceNumber, amount: total }],
        note: `Pago de contado factura ${pu.invoiceNumber}`,
        userId: input.userId,
        at: now(),
      })
    log(input.userId, input.branch, 'Compra ingresada', `${sup.name} · ${input.invoiceNumber} · IVA descontable ${tax.toLocaleString('es-CO')}`)
    save()
    return pu
  },
  async updatePurchase(input: {
    id: string
    invoiceNumber: string
    lines: PurchaseLine[]
    freight?: { amount: number; paidTo: 'proveedor' | 'transportadora'; carrier?: string; accountId?: string }
    dueDate?: string
    reason: string
    userId?: string
  }) {
    await wait(600)
    const p = db.purchases.find(x => x.id === input.id)
    if (!p) throw new Error('Compra no encontrada')
    if (!input.reason?.trim()) throw new Error('Escribe qué se corrigió')
    const units = input.lines.reduce((a, l) => a + l.qty, 0)
    const freightUnit = input.freight?.amount ? input.freight.amount / units : 0
    const lines = input.lines.map(l => ({ ...l, freightUnit }))
    const subtotal = lines.reduce((a, l) => a + l.unitCost * l.qty, 0)
    const tax = Math.round(lines.reduce((a, l) => a + (l.unitCost * l.qty * l.taxRate) / 100, 0))
    const total = subtotal + tax + (input.freight?.paidTo === 'proveedor' ? input.freight.amount : 0)
    const paid = p.paid ?? 0
    if (paid > total + 1) throw new Error('El total corregido no puede quedar por debajo de lo ya pagado')
    const delta = new Map<string, number>()
    p.lines.forEach(l => delta.set(l.variantId, (delta.get(l.variantId) ?? 0) - l.qty))
    lines.forEach(l => delta.set(l.variantId, (delta.get(l.variantId) ?? 0) + l.qty))
    delta.forEach((qty, variantId) => qty && moveStock(variantId, p.branch, qty, 'compra', `${input.invoiceNumber} (corrección)`, input.userId ?? 'u-diana'))
    p.edits = [...(p.edits ?? []), { at: now(), userId: input.userId ?? 'u-diana', reason: input.reason, before: { invoiceNumber: p.invoiceNumber, subtotal: p.subtotal, tax: p.tax, total: p.total } }]
    Object.assign(p, { invoiceNumber: input.invoiceNumber, lines, subtotal, tax, total, freight: input.freight, dueDate: input.dueDate ?? p.dueDate, status: paid >= total ? 'pagada' : paid > 0 ? 'parcial' : 'pendiente' })
    log(input.userId ?? 'u-diana', p.branch, 'Compra corregida', `${p.supplier} · ${p.invoiceNumber} · ${input.reason}`)
    save()
    return p
  },
  async supplierPayments() {
    await wait()
    return db.supplierPayments.slice().sort((a, b) => b.at.localeCompare(a.at))
  },
  async paySupplier(input: { supplierId: string; amount: number; accountId: string | null; purchaseIds?: string[]; note?: string; fromCustomer?: SupplierPayment['fromCustomer'] }, userId?: string) {
    await wait(600)
    const pending = db.purchases.filter(p => p.supplierId === input.supplierId && p.status !== 'pagada').sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    let left = input.amount
    const allocations: SupplierPayment['allocations'] = []
    for (const p of pending) {
      const take = Math.min(left, p.total - (p.paid ?? 0))
      if (take <= 0) continue
      left -= take
      p.paid = (p.paid ?? 0) + take
      p.status = p.paid >= p.total ? 'pagada' : 'parcial'
      allocations.push({ purchaseId: p.id, invoiceNumber: p.invoiceNumber, amount: take })
    }
    const payment: SupplierPayment = {
      id: uid(),
      number: `CE-${String(++db.seq.ce).padStart(4, '0')}`,
      supplierId: input.supplierId,
      amount: input.amount,
      accountId: input.accountId,
      fromCustomer: input.fromCustomer,
      allocations,
      note: input.note ?? '',
      userId: userId ?? 'u-diana',
      at: now(),
    }
    db.supplierPayments.push(payment)
    log(payment.userId, null, 'Pago a proveedor', `${payment.number} · ${input.amount.toLocaleString('es-CO')}`)
    save()
    return payment
  },
  async moneyMoves() {
    await wait()
    return db.moneyMoves.slice().sort((a, b) => b.at.localeCompare(a.at))
  },
  async moveMoney(input: { kind: MoneyMove['kind']; from: string | null; to: string | null; amount: number; note: string; approvedBy?: string | null }, userId?: string) {
    await wait(500)
    const branch = input.from?.startsWith('caja-a') || input.to?.startsWith('caja-a') ? 'armenia' : input.from?.startsWith('caja-q') || input.to?.startsWith('caja-q') ? 'quimbaya' : null
    const move: MoneyMove = {
      id: uid(),
      number: `MV-${String(++db.seq.move).padStart(4, '0')}`,
      kind: input.kind,
      from: input.from,
      to: input.to,
      amount: input.amount,
      note: input.note,
      branch,
      userId: userId ?? 'u-diana',
      at: now(),
    }
    db.moneyMoves.push(move)
    log(move.userId, branch, 'Movimiento de dinero', `${move.number} · ${input.amount.toLocaleString('es-CO')}`, input.kind === 'retiro' ? 'warning' : 'info')
    save()
    return move
  },
  async updateAccount(id: string, patch: { name?: string; openingBalance?: number }) {
    await wait(300)
    const a = db.accounts.find(x => x.id === id)
    if (a) Object.assign(a, patch)
    save()
  },

  // ── Customers & credit ─────────────────────────────────────
  async customers() {
    await wait()
    return db.customers
  },
  async createCustomer(c: Omit<Customer, 'id'>) {
    await wait(400)
    const customer = { ...c, id: uid() }
    db.customers.push(customer)
    save()
    return customer
  },
  async creditMovements() {
    await wait()
    return db.creditMovements.slice().sort((a, b) => b.at.localeCompare(a.at))
  },
  async customerCredit(customerId: string) {
    await wait(250)
    return customerInvoices(customerId)
  },
  async addCreditPayment(input: { customerId: string; amount: number; methodId: string; branch: BranchId; userId: string; refs?: string[]; accountId?: string; supplierId?: string }) {
    await wait(500)
    const { invoices, debt } = customerInvoices(input.customerId)
    if (input.amount > debt + 1) throw new Error(`El abono es mayor que la deuda (${debt.toLocaleString('es-CO')})`)
    const order = [...invoices].sort((a, b) => Number(input.refs?.includes(b.ref) ?? 0) - Number(input.refs?.includes(a.ref) ?? 0))
    let left = input.amount
    const allocations: { ref: string; amount: number }[] = []
    for (const inv of order) {
      const take = Math.min(left, inv.balance)
      if (take > 0) allocations.push({ ref: inv.ref, amount: take })
      left -= take
    }
    const id = uid()
    const number = `RC${++db.seq.rc}`
    db.creditMovements.push({
      id,
      customerId: input.customerId,
      type: 'abono',
      amount: input.amount,
      ref: allocations.length === 1 ? allocations[0].ref : 'Abono',
      number,
      methodId: input.methodId,
      accountId: input.accountId,
      supplierId: input.supplierId,
      allocations,
      branch: input.branch,
      userId: input.userId,
      at: now(),
    })
    const c = db.customers.find(x => x.id === input.customerId)
    log(input.userId, input.branch, 'Abono a fiado', `${number} · ${c?.name}: ${input.amount.toLocaleString('es-CO')}`)
    save()
    return { id, number, allocations }
  },

  // ── Entity receivables (Addi, Sistecrédito) ────────────────
  async receivables() {
    await wait()
    return db.receivables.slice().sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  },
  async markReceived(ids: string[], userId: string) {
    const first = db.receivables.find(r => ids.includes(r.id))
    if (!first) return
    return api.settle({ methodId: first.methodId, receivableIds: ids, collectionIds: [], accountId: 'bancolombia' }, userId)
  },
  async settlements() {
    await wait()
    return db.settlements.slice().sort((a, b) => b.at.localeCompare(a.at))
  },
  async settle(input: { methodId: string; receivableIds: string[]; collectionIds: string[]; accountId: string }, userId?: string) {
    await wait(600)
    const m = db.paymentMethods.find(x => x.id === input.methodId)!
    const recs = db.receivables.filter(r => input.receivableIds.includes(r.id) && r.status === 'pendiente')
    const cols = db.collections.filter(c => input.collectionIds.includes(c.id) && !c.verified)
    const receivablesNet = recs.reduce((a, r) => a + r.net, 0)
    const st: Settlement = {
      id: uid(),
      number: `CR-${String(++db.seq.settlement).padStart(4, '0')}`,
      methodId: m.id,
      receivableIds: recs.map(r => r.id),
      collectionIds: cols.map(c => c.id),
      receivablesNet,
      commissions: recs.reduce((a, r) => a + r.commission + r.commissionTax, 0),
      collectionsTotal: cols.reduce((a, c) => a + c.amount, 0),
      net: receivablesNet - cols.reduce((a, c) => a + c.amount, 0),
      accountId: input.accountId,
      userId: userId ?? 'u-diana',
      at: now(),
    }
    db.settlements.push(st)
    recs.forEach(r => Object.assign(r, { status: 'recibido', receivedAt: st.at, settlementId: st.id }))
    cols.forEach(c => Object.assign(c, { verified: true, settlementId: st.id }))
    log(st.userId, null, 'Cruce con entidad', `${st.number} · ${m.name}`)
    save()
    return st
  },

  // ── Expenses ───────────────────────────────────────────────
  async expenses() {
    await wait()
    return db.expenses.slice().sort((a, b) => b.at.localeCompare(a.at))
  },
  async createExpense(e: Omit<Expense, 'id' | 'at'>) {
    await wait(500)
    db.expenses.push({ ...e, id: uid(), at: now() })
    log(e.userId, e.branch, 'Gasto registrado', `${e.category}: ${e.description} · ${e.amount.toLocaleString('es-CO')}`)
    save()
  },

  // ── Cash ───────────────────────────────────────────────────
  async cashSessions() {
    await wait()
    return db.cashSessions.slice().sort((a, b) => b.openedAt.localeCompare(a.openedAt))
  },
  async collections() {
    await wait()
    return db.collections.slice().sort((a, b) => b.at.localeCompare(a.at))
  },
  async createCollection(c: Omit<ThirdPartyCollection, 'id' | 'at' | 'verified'>) {
    await wait(400)
    db.collections.push({ ...c, id: uid(), at: now(), verified: false })
    log(c.userId, c.branch, 'Recaudo registrado', `${c.entity} · ${c.customerName} · ${c.amount.toLocaleString('es-CO')}`)
    save()
  },
  async verifyCollections(ids: string[], userId: string) {
    await wait(400)
    db.collections.filter(c => ids.includes(c.id)).forEach(c => (c.verified = true))
    log(userId, null, 'Recaudos entregados', `${ids.length} recaudos cruzados con el reporte de la entidad y entregados`)
    save()
  },
  async openDrawer(input: { branch: BranchId; userId: string; reason: string }) {
    await wait(300)
    db.drawerOpenings.push({ id: uid(), at: now(), userId: input.userId, branch: input.branch, reason: input.reason, saleId: null })
    log(input.userId, input.branch, 'Cajón abierto sin venta', `Motivo: ${input.reason}`, 'warning')
    save()
  },
  /** Blind count, then the owner's withdrawal and the base for the next day. */
  async setOpeningCash(input: { sessionId: string; amount: number; reason: string; userId?: string }) {
    await wait(400)
    const s = db.cashSessions.find(x => x.id === input.sessionId)
    if (!s || s.closedAt) throw new Error('Caja no encontrada')
    s.openingEdits = [...(s.openingEdits ?? []), { at: now(), userId: input.userId ?? 'u-diana', from: s.openingCash, to: Math.round(input.amount), reason: input.reason || 'Conteo al abrir la caja' }]
    s.openingCash = Math.round(input.amount)
    log(input.userId ?? 'u-diana', s.branch, 'Base de caja corregida', input.reason)
    save()
  },
  async closeCash(input: {
    sessionId: string
    counted: number
    userId: string
    withdrawal?: number
    withdrawalTo?: string | null
    nextOpening?: number | null
    note?: string
    approvedBy?: string | null
  }) {
    await wait(900)
    const session = db.cashSessions.find(s => s.id === input.sessionId)
    if (!session) throw new Error('Caja no encontrada')
    const summary = cashSummary(session)
    const withdrawal = input.withdrawal ?? 0
    const left = input.counted - withdrawal
    const next = input.nextOpening ?? left
    const acc = cashAccountOf(session.branch)
    const at = now()
    const mv = (kind: MoneyMove['kind'], from: string | null, to: string | null, amount: number, note: string) =>
      amount &&
      db.moneyMoves.push({
        id: uid(),
        number: `MV-${String(++db.seq.move).padStart(4, '0')}`,
        kind,
        from,
        to,
        amount,
        note,
        branch: session.branch,
        userId: input.userId,
        at,
        sessionId: session.id,
        atClose: true,
      })
    const diff = input.counted - summary.expectedCash
    mv('ajuste', diff < 0 ? acc : null, diff > 0 ? acc : null, Math.abs(diff), diff > 0 ? 'Sobrante en el cierre' : 'Faltante en el cierre')
    mv(input.withdrawalTo ? 'traslado' : 'retiro', acc, input.withdrawalTo ?? null, withdrawal, 'Dinero del cierre de caja')
    if (next !== left) mv(next > left ? 'aporte' : 'retiro', next > left ? null : acc, next > left ? acc : null, Math.abs(next - left), 'Ajuste de la base para el siguiente turno')
    const { session: _s, abonos: _a, collections: _c, cashExpenses: _e, moves: _m, supplierPayments: _p, returns: _r, drawer: _d, ...totals } = summary
    Object.assign(session, {
      closedAt: at,
      closedBy: input.userId,
      countedCash: input.counted,
      expectedCash: summary.expectedCash,
      difference: diff,
      closingWithdrawal: withdrawal,
      withdrawalTo: input.withdrawalTo ?? null,
      leftInDrawer: next,
      note: input.note,
      summary: totals,
    })
    log(
      input.userId,
      session.branch,
      diff === 0 ? 'Cierre de caja cuadrado' : 'Cierre de caja con diferencia',
      diff === 0 ? 'Sin diferencias' : `${diff > 0 ? 'Sobrante' : 'Faltante'} de ${Math.abs(diff).toLocaleString('es-CO')}`,
      diff === 0 ? 'info' : 'critical',
    )
    db.cashSessions.push({
      id: uid(),
      branch: session.branch,
      openedBy: input.userId,
      openedAt: at,
      openingCash: next,
      closedBy: null,
      closedAt: null,
      countedCash: null,
      expectedCash: null,
      difference: null,
    })
    save()
    return session
  },
  async cashSummary(sessionId: string) {
    await wait(400)
    const session = db.cashSessions.find(s => s.id === sessionId)
    if (!session) throw new Error('Caja no encontrada')
    return cashSummary(session)
  },

  async logDiscount(input: { userId: string; branch: BranchId; product: string; pct: number; approvedBy: string | null }) {
    log(input.userId, input.branch, input.approvedBy ? 'Descuento autorizado con PIN' : 'Descuento aplicado', `${input.product}: ${input.pct}%`, input.approvedBy ? 'warning' : 'info')
    save()
  },

  // ── Settings ───────────────────────────────────────────────
  async updatePaymentMethod(id: string, patch: Partial<PaymentMethod>, userId: string) {
    await wait(400)
    const m = db.paymentMethods.find(x => x.id === id)
    if (!m) throw new Error('Medio de pago no encontrado')
    Object.assign(m, patch)
    log(
      userId,
      null,
      'Medio de pago modificado',
      `${m.name}: recargo mayorista ${m.surchargeWholesalePct}%, comisión ${m.commissionPct}%${m.commissionPlusTax ? ' + IVA' : ''}, paga a ${m.payoutDays} días`,
    )
    save()
  },
  async addAccount(name: string, type: Account['type'], userId: string) {
    await wait(300)
    db.accounts.push({ id: uid(), name, type })
    log(userId, null, 'Cuenta creada', name)
    save()
  },
  async updateUser(id: string, patch: Partial<User>, userId: string) {
    await wait(400)
    const u = db.users.find(x => x.id === id)
    if (!u) throw new Error('Usuario no encontrado')
    Object.assign(u, patch)
    log(userId, u.branch, patch.pin ? 'PIN cambiado' : 'Usuario modificado', u.name, patch.pin ? 'warning' : 'info')
    save()
  },
  async createUser(input: Omit<User, 'id' | 'active'> & { password?: string }, userId: string) {
    await wait(400)
    db.users.push({ ...input, id: uid(), active: true })
    log(userId, input.branch, 'Usuario creado', `${input.name} (${input.role === 'owner' ? 'dueña' : 'vendedora'})`, 'warning')
    save()
  },
  /** The demo never talks to Factus: documents are simulated. */
  async factusStatus() {
    return { mode: 'simulated' as 'simulated' | 'live', configured: false, environment: null as 'pruebas' | 'produccion' | null }
  },
  async factusPayrollRanges(): Promise<unknown[]> {
    throw new Error('En el demo no hay conexión con Factus')
  },
  async createFactusPayrollRange(_prefix: string): Promise<unknown> {
    throw new Error('En el demo no hay conexión con Factus')
  },
  async factusRanges(): Promise<unknown[]> {
    throw new Error('En el demo no hay conexión con Factus')
  },
  async saleDianPdf(_saleId: string): Promise<{ fileName: string; base64: string }> {
    throw new Error('En el demo no hay conexión con Factus')
  },
  async updateInvoicing(patch: Partial<InvoicingSettings>, userId: string) {
    await wait(300)
    Object.assign(db.invoicing, patch)
    const parts = [
      patch.posEnabled !== undefined && `tiquete POS ${patch.posEnabled ? 'activado' : 'desactivado'}`,
      patch.internalEnabled !== undefined && `ventas sin documento electrónico ${patch.internalEnabled ? 'activadas' : 'desactivadas'}`,
    ].filter(Boolean)
    log(userId, null, 'Configuración de facturación', parts.join(', '), patch.internalEnabled ? 'warning' : 'info')
    save()
  },
  async updateBranch(id: string, patch: Partial<Branch>, userId: string) {
    await wait(300)
    const b = db.branches.find(x => x.id === id)
    if (b) Object.assign(b, patch)
    log(userId, b?.id ?? null, 'Sede modificada', b?.name ?? '')
    save()
  },

  // ── Web orders (lilastore.com.co) ──────────────────────────
  async webOrders() {
    await wait()
    return db.webOrders.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  },
  async confirmWebPayment(id: string, userId: string) {
    await wait(400)
    const o = db.webOrders.find(x => x.id === id)
    if (o) o.paid = true
    log(userId, null, 'Pago de pedido web confirmado', `Pedido #${o?.number}`)
    save()
  },
  /** Bills a paid web order and takes the stock out of the branch that ships it. */
  async invoiceWebOrder(input: { id: string; branch: BranchId; userId: string; online: boolean }) {
    const o = db.webOrders.find(x => x.id === input.id)
    if (!o) throw new Error('Pedido no encontrado')
    if (!o.paid) throw new Error('El pedido no está pago')
    const lines = [...o.lines]
    if (o.shipping) lines.push({ variantId: 'p-fletes-v1', name: 'Fletes y domicilios', qty: 1, unitPrice: o.shipping, taxRate: 0, unitCost: 0, note: `Envío a ${o.city}` })
    let customerId: string | null = null
    if (o.wantsInvoice) {
      let c = db.customers.find(x => x.docNumber === o.customerDoc)
      if (!c) {
        c = {
          id: uid(),
          name: o.customerName,
          docType: o.customerDoc.length === 9 ? 'NIT' : 'CC',
          docNumber: o.customerDoc,
          email: '',
          phone: o.phone,
          city: o.city,
          address: '',
          kind: o.priceList === 'distribuidor' ? 'mayorista' : 'detal',
          reminderEveryDays: 0,
        }
        db.customers.push(c)
      }
      customerId = c.id
    }
    const total = lines.reduce((a, l) => a + l.unitPrice * l.qty, 0)
    const sale = await api.createSale({
      id: uid(),
      docType: o.wantsInvoice || !db.invoicing.posEnabled ? 'factura' : 'pos',
      priceList: o.priceList,
      branch: input.branch,
      sellerId: input.userId,
      customerId,
      lines,
      payments: [{ methodId: o.paymentMethod.startsWith('Wompi') ? 'wompi' : 'transferencia', accountId: 'bancolombia', amount: total, surcharge: 0 }],
      online: input.online,
    })
    o.saleId = sale.id
    o.branch = input.branch
    o.status = 'preparando'
    log(input.userId, input.branch, 'Pedido web facturado', `Pedido #${o.number} → ${sale.number}`)
    save()
    return sale
  },
  async linkWebOrderLine(input: { id: string; index: number; variantId: string; saveSku?: boolean }, userId: string) {
    await wait(300)
    const o = db.webOrders.find(x => x.id === input.id)
    const found = findVariant(input.variantId)
    if (!o || !found || !o.lines[input.index]) throw new Error('Pedido o producto no encontrado')
    const v = found.variant
    o.lines[input.index] = {
      ...o.lines[input.index],
      variantId: v.id,
      name: `${found.product.name}${v.name !== 'Única' ? ` · ${v.name}` : ''}`,
      taxRate: found.product.taxRate,
      unitCost: v.cost,
      note: undefined,
    }
    log(userId, null, 'Producto de pedido web enlazado', `Pedido #${o.number}`)
    save()
    return o
  },
  async setWebOrderStatus(id: string, status: WebOrder['status'], userId: string) {
    await wait(300)
    const o = db.webOrders.find(x => x.id === id)
    if (o) o.status = status
    log(userId, o?.branch ?? null, 'Pedido web actualizado', `Pedido #${o?.number}: ${status}`)
    save()
  },
  /** Demo button: simulates a new order arriving from the website. */
  async simulateWebOrder() {
    await wait(300)
    const pool = db.products.filter(p => !p.isService).flatMap(p => p.variants.map(v => ({ p, v })))
    const pickOne = () => pool[Math.floor(Math.random() * pool.length)]
    const items = [pickOne(), pickOne()]
    const lines = items.map(({ p, v }) => ({ variantId: v.id, name: `${p.name} · ${v.name}`, qty: 1, unitPrice: v.priceRetail, taxRate: p.taxRate, unitCost: v.cost }))
    const n = Math.max(...db.webOrders.map(o => o.number)) + 1
    db.webOrders.push({
      id: uid(),
      number: n,
      customerName: 'Sara Morales',
      customerDoc: '1094555666',
      phone: '3001234567',
      city: 'Armenia',
      priceList: 'detal',
      lines,
      shipping: 8000,
      total: lines.reduce((a, l) => a + l.unitPrice, 0) + 8000,
      paymentMethod: 'Wompi (Nequi)',
      paid: true,
      wantsInvoice: false,
      status: 'nuevo',
      branch: null,
      saleId: null,
      createdAt: now(),
    })
    log('web', null, 'Nuevo pedido web', `Pedido #${n} · Sara Morales · pagado con Wompi`, 'warning')
    save()
  },

  // ── Inventory counts and promotions ───────────────────────
  async counts() {
    await wait()
    return db.counts.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  },
  async createCount(input: { branch: BranchId; category: string; userId: string }) {
    await wait(400)
    const lines = db.products
      .filter(p => !p.isService && (input.category === 'Todo' || p.category === input.category))
      .flatMap(p => p.variants.map(v => ({ variantId: v.id, name: v.name === 'Única' ? p.name : `${p.name} · ${v.name}`, expected: v.stock[input.branch], counted: null })))
    const c: InventoryCount = {
      id: uid(),
      number: `CONT-${String(++db.seq.count).padStart(4, '0')}`,
      branch: input.branch,
      scope: input.category,
      lines,
      status: 'en_conteo',
      countedBy: null,
      approvedBy: null,
      createdAt: now(),
      closedAt: null,
    }
    db.counts.push(c)
    log(input.userId, input.branch, 'Conteo de inventario iniciado', `${c.number} · ${input.category}`)
    save()
    return c
  },
  async submitCount(input: { id: string; counted: Record<string, number>; userId: string }) {
    await wait(500)
    const c = db.counts.find(x => x.id === input.id)
    if (!c) throw new Error('Conteo no encontrado')
    c.lines.forEach(l => (l.counted = input.counted[l.variantId] ?? 0))
    c.status = 'por_aprobar'
    c.countedBy = input.userId
    const diff = c.lines.reduce((a, l) => a + Math.abs((l.counted ?? 0) - l.expected), 0)
    log(input.userId, c.branch, diff ? 'Conteo con diferencias' : 'Conteo cuadrado', `${c.number} · ${diff} unidades de diferencia`, diff ? 'critical' : 'info')
    save()
  },
  async adjustStock(input: { branch: BranchId; reason: string; lines: { variantId: string; qty: number }[]; userId?: string }) {
    await wait(600)
    if (!input.reason?.trim()) throw new Error('Escribe el motivo del ajuste')
    if (!input.lines.length) throw new Error('No cambiaste ninguna cantidad')
    const number = `AJ-${String(++db.seq.count).padStart(4, '0')}`
    const lines = input.lines.map(l => {
      const p = db.products.find(x => x.variants.some(v => v.id === l.variantId))!
      const v = p.variants.find(x => x.id === l.variantId)!
      return { variantId: v.id, name: v.name === 'Única' ? p.name : `${p.name} · ${v.name}`, expected: v.stock[input.branch], counted: l.qty }
    })
    lines.forEach(l => l.counted !== l.expected && moveStock(l.variantId, input.branch, l.counted - l.expected, 'ajuste', `${number} · ${input.reason}`, input.userId ?? 'u-diana'))
    const at = now()
    db.counts.push({ id: uid(), number, branch: input.branch, scope: `Ajuste: ${input.reason}`, lines, status: 'aplicado', countedBy: input.userId ?? 'u-diana', approvedBy: input.userId ?? 'u-diana', createdAt: at, closedAt: at })
    const units = lines.reduce((a, l) => a + Math.abs(l.counted - l.expected), 0)
    log(input.userId ?? 'u-diana', input.branch, 'Ajuste de inventario', `${number} · ${lines.length} productos · ${input.reason}`, 'warning')
    save()
    return { number, products: lines.length, units }
  },
  async approveCount(input: { id: string; ownerId: string }) {
    await wait(600)
    const c = db.counts.find(x => x.id === input.id)
    if (!c) throw new Error('Conteo no encontrado')
    c.lines.forEach(l => {
      const delta = (l.counted ?? 0) - l.expected
      if (delta) moveStock(l.variantId, c.branch, delta, 'ajuste', c.number, input.ownerId)
    })
    c.status = 'aplicado'
    c.approvedBy = input.ownerId
    c.closedAt = now()
    log(input.ownerId, c.branch, 'Ajuste de inventario aprobado', c.number, 'warning')
    save()
  },
  async setPromotion(input: { variantIds: string[]; pct: number; days: number; userId: string }) {
    await wait(500)
    const until = new Date(Date.now() + input.days * 864e5).toISOString()
    input.variantIds.forEach(id => {
      const f = findVariant(id)
      if (f) {
        f.variant.promoPct = input.pct
        f.variant.promoUntil = until
      }
    })
    log(input.userId, null, 'Promoción activada', `${input.variantIds.length} productos con ${input.pct}% por ${input.days} días (tienda y web)`)
    save()
  },

  // ── Bank reconciliation ───────────────────────────────────
  async bankLines() {
    await wait()
    return db.bankLines.slice().sort((a, b) => b.date.localeCompare(a.date))
  },
  async importBankLines(lines: Omit<BankLine, 'id' | 'matchedWith'>[], userId: string) {
    await wait(300)
    lines.forEach(l => db.bankLines.push({ ...l, id: uid(), matchedWith: null } as BankLine))
    log(userId, null, 'Extracto bancario cargado', `${lines.length} movimientos`)
    save()
  },
  async matchBankLine(id: string, ref: string, userId: string) {
    await wait(300)
    const l = db.bankLines.find(x => x.id === id)
    if (l) l.matchedWith = ref
    const sale = db.sales.find(x => x.number === ref.trim().toUpperCase())
    sale?.payments.forEach(p => {
      if (!p.check && needsCheck(db.paymentMethods.find(m => m.id === p.methodId)))
        p.check = { status: 'verificada', by: userId, at: now(), note: `Conciliada con el extracto: ${l?.description ?? ''}` }
    })
    log(userId, null, 'Movimiento bancario conciliado', `${l?.description} ↔ ${ref}`)
    save()
  },

  async verifyTransfer(input: { kind: 'venta' | 'abono'; id: string; index: number; status: TransferCheck['status']; note?: string }, userId: string) {
    await wait(300)
    if (input.status === 'no_recibida' && !input.note?.trim()) throw new Error('Escribe qué pasó (por ejemplo: no aparece en Nequi)')
    const check: TransferCheck = { status: input.status, by: userId, at: now(), note: input.note?.trim() || undefined }
    let label = ''
    let amount = 0
    let branch: BranchId | null = null
    if (input.kind === 'venta') {
      const sale = db.sales.find(x => x.id === input.id)
      const p = sale?.payments[input.index]
      if (!sale || !p) throw new Error('Pago no encontrado')
      p.check = check
      label = sale.number
      amount = p.amount + p.surcharge
      branch = sale.branch
    } else {
      const m = db.creditMovements.find(x => x.id === input.id)
      if (!m) throw new Error('Abono no encontrado')
      m.check = check
      label = m.number ?? 'Abono'
      amount = m.amount
      branch = m.branch
    }
    if (input.status === 'verificada') log(userId, branch, 'Transferencia verificada', `${label} · ${amount.toLocaleString('es-CO')}`)
    else log(userId, branch, 'Transferencia NO recibida', `${label} · ${amount.toLocaleString('es-CO')} · ${check.note}`, 'critical')
    save()
  },

  // ── Payroll (electronic) ──────────────────────────────────
  async payroll() {
    await wait()
    return { employees: db.employees, runs: db.payrollRuns.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)) }
  },
  async saveEmployee(e: Employee, userId: string) {
    await wait(300)
    const i = db.employees.findIndex(x => x.id === e.id)
    if (i >= 0) db.employees[i] = e
    else db.employees.push({ ...e, id: e.id || uid() })
    log(userId, e.branch, 'Empleado guardado', e.name)
    save()
  },
  async runPayroll(period: string, userId: string, accountId = 'bancolombia') {
    await wait(1200)
    for (const e of db.employees) {
      if (db.payrollRuns.some(r => r.period === period && r.employeeId === e.id)) continue
      const health = Math.round(e.salary * 0.04)
      const pension = Math.round(e.salary * 0.04)
      const devengado = e.salary + e.transportAid
      db.payrollRuns.push({
        id: uid(),
        period,
        employeeId: e.id,
        devengado,
        deducciones: health + pension,
        neto: devengado - health - pension,
        cune: randomCufe(),
        status: 'aceptada',
        accountId,
        detail: { salary: e.salary, transportAid: e.transportAid, health, pension },
        createdAt: now(),
      })
      db.expenses.push({ id: uid(), category: 'Nómina', description: `Nómina ${period} · ${e.name}`, amount: devengado - health - pension, tax: 0, branch: e.branch, accountId, userId, at: now() })
    }
    log(userId, null, 'Nómina electrónica enviada', `${period} · ${db.employees.length} empleados aceptados por la DIAN`)
    save()
    return db.employees.length
  },
  async sendPayroll(period: string) {
    await wait(800)
    db.payrollRuns.filter(r => r.period === period && r.status !== 'aceptada').forEach(r => Object.assign(r, { status: 'aceptada', cune: randomCufe() }))
    save()
    return 0
  },

  /** Text of the end-of-day summary the owner receives on Telegram. */
  async dailySummary() {
    await wait(400)
    const day = (iso: string) => new Date(iso).toLocaleDateString('en-CA') // local YYYY-MM-DD
    const today = day(new Date().toISOString())
    const sales = db.sales.filter(s => day(s.createdAt) === today && s.status !== 'anulada')
    const branchTotal = (b: BranchId) => sales.filter(s => s.branch === b).reduce((a, s) => a + s.total, 0)
    const byMethod = new Map<string, number>()
    sales.forEach(s => s.payments.forEach(p => byMethod.set(p.methodId, (byMethod.get(p.methodId) ?? 0) + p.amount + p.surcharge)))
    const gross = sales.reduce((a, s) => a + s.subtotal - s.tax - s.cost, 0)
    const abonos = db.creditMovements.filter(m => m.type === 'abono' && day(m.at) === today).reduce((a, m) => a + m.amount, 0)
    const expenses = db.expenses.filter(e => day(e.at) === today).reduce((a, e) => a + e.amount, 0)
    const returns = db.sales.flatMap(s => s.creditNotes).filter(c => day(c.createdAt) === today)
    const soon = db.receivables.filter(r => r.status === 'pendiente' && r.dueDate.slice(0, 10) <= new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10)).reduce((a, r) => a + r.net, 0)
    const cop = (n: number) => '$' + Math.round(n).toLocaleString('es-CO')
    const methods = [...byMethod.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([id, v]) => `  • ${staticData.paymentMethods.find(m => m.id === id)?.name}: ${cop(v)}`)
      .join('\n')
    return [
      `📊 <b>Resumen del día · Lila Store</b>`,
      ``,
      `Armenia: <b>${cop(branchTotal('armenia'))}</b>`,
      `Quimbaya: <b>${cop(branchTotal('quimbaya'))}</b>`,
      `Total: <b>${cop(branchTotal('armenia') + branchTotal('quimbaya'))}</b> en ${sales.length} ventas`,
      `Ganancia bruta estimada: ${cop(gross)}`,
      ``,
      `<b>Por medio de pago</b>`,
      methods || '  • Sin ventas',
      ``,
      `Abonos de fiados: ${cop(abonos)}`,
      `Gastos: ${cop(expenses)}`,
      `Devoluciones: ${returns.length ? `${returns.length} por ${cop(returns.reduce((a, c) => a + c.amount, 0))}` : 'ninguna'}`,
      `Addi y Sistecrédito consignan en 3 días: ${cop(soon)}`,
    ].join('\n')
  },

  // ── Audit ──────────────────────────────────────────────────
  async audit() {
    await wait()
    return db.audit
  },
}

/** Customer invoices on credit with what each still owes. */
function customerInvoices(customerId: string) {
  const moves = db.creditMovements.filter(m => m.customerId === customerId).sort((a, b) => a.at.localeCompare(b.at))
  const open = new Map<string, { ref: string; at: string; amount: number; paid: number }>()
  for (const m of moves.filter(x => x.type === 'cargo')) {
    const cur = open.get(m.ref) ?? { ref: m.ref, at: m.at, amount: 0, paid: 0 }
    cur.amount += m.amount
    open.set(m.ref, cur)
  }
  let unallocated = 0
  for (const m of moves.filter(x => x.type === 'abono')) {
    // Older demo payments have no allocations: they go to the oldest invoices.
    let allocs = m.allocations
    if (!allocs) {
      allocs = []
      let left = m.amount
      for (const inv of open.values()) {
        const take = Math.min(left, inv.amount - inv.paid)
        if (take > 0) allocs.push({ ref: inv.ref, amount: take })
        left -= Math.max(take, 0)
      }
    }
    allocs.forEach(a => {
      const inv = open.get(a.ref)
      if (inv) inv.paid += a.amount
    })
    unallocated += m.amount - allocs.reduce((a, x) => a + x.amount, 0)
  }
  const invoices = [...open.values()].map(i => ({ ...i, balance: i.amount - i.paid })).filter(i => i.balance > 0)
  const debt = invoices.reduce((a, i) => a + i.balance, 0)
  return { invoices, unallocated, debt, balance: debt - unallocated }
}

/** Everything that went through one cash session, per payment method. */
function cashSummary(session: CashSession) {
  const from = session.openedAt
  const to = session.closedAt ?? '9999'
  const inRange = (iso: string) => iso >= from && iso <= to
  const acc = cashAccountOf(session.branch)
  const totals = cashSummaryOf(session, {
    paymentMethods: db.paymentMethods,
    sales: db.sales,
    creditMovements: db.creditMovements,
    collections: db.collections,
    expenses: db.expenses,
    purchases: db.purchases,
    supplierPayments: db.supplierPayments,
    moneyMoves: db.moneyMoves,
    settlements: db.settlements,
  })
  const drawer = db.drawerOpenings.filter(d => d.branch === session.branch && inRange(d.at))
  return {
    session,
    ...totals,
    drawerOpenings: drawer.length,
    abonos: db.creditMovements
      .filter(m => m.type === 'abono' && m.methodId !== 'nota_credito' && m.branch === session.branch && inRange(m.at))
      .map(a => ({ ...a, customer: db.customers.find(c => c.id === a.customerId)?.name ?? '' })),
    collections: db.collections.filter(c => c.branch === session.branch && inRange(c.at)),
    cashExpenses: db.expenses.filter(e => e.accountId === acc && inRange(e.at)),
    moves: db.moneyMoves.filter(m => (m.from === acc || m.to === acc) && inRange(m.at) && !m.atClose),
    supplierPayments: db.supplierPayments.filter(p => p.accountId === acc && inRange(p.at)),
    returns: db.sales.flatMap(x => x.creditNotes.filter(c => (c.branch ?? x.branch) === session.branch && inRange(c.createdAt)).map(c => ({ ...c, saleNumber: x.number }))),
    drawer,
  }
}

export type CashSummary = ReturnType<typeof cashSummary>
