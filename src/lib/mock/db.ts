/**
 * Demo backend. Everything lives in memory and is saved to localStorage, so the
 * demo works with no server. In the real system these functions become
 * Supabase calls; the screens and TanStack Query hooks stay the same.
 */
import * as seed from './seed'
import type {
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
} from '../types'
import { randomCufe, taxOf, uid } from '../format'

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
  seq: { pos: number; fe: number; nc: number; quote: number; transfer: number; count: number; int: number }
}

const KEY = 'lila-gestion-demo-v1'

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
    paymentMethods: [...seed.paymentMethods, { id: 'wompi', name: 'Wompi (web)', kind: 'inmediato', surchargeWholesalePct: 0, commissionPct: 0, commissionPlusTax: false, payoutDays: 0, accountId: 'bancolombia', opensDrawer: false }],
    branches: seed.branches,
    invoicing: seed.invoicing,
    webOrders: seed.webOrders,
    counts: seed.counts,
    bankLines: seed.bankLines,
    employees: seed.employees,
    payrollRuns: seed.payrollRuns,
    seq: { pos: 6400, fe: 1010, nc: 41, quote: 41, transfer: 118, count: 7, int: seed.sales.filter(s => s.docType === 'interna').length },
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
        db.receivables.push({ id: uid(), saleId: sale.id, saleNumber: number, methodId: m.id, gross, commission, commissionTax, net: gross - commission - commissionTax, dueDate: due.toISOString(), status: 'pendiente', receivedAt: null })
      }
      if (m.kind === 'fiado' && input.customerId) {
        db.creditMovements.push({ id: uid(), customerId: input.customerId, type: 'cargo', amount: p.amount + p.surcharge, ref: number, branch: input.branch, userId: input.sellerId, at: now() })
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

  /** Total or partial return. Always through a credit note: an electronic invoice is never deleted. */
  async returnSale(input: { saleId: string; lines: { variantId: string; qty: number }[]; reason: string; approvedBy: string; userId: string }) {
    await wait(900)
    const sale = db.sales.find(s => s.id === input.saleId)
    if (!sale) throw new Error('Venta no encontrada')
    const amount = input.lines.reduce((a, l) => {
      const line = sale.lines.find(x => x.variantId === l.variantId)!
      return a + line.unitPrice * l.qty
    }, 0)
    const returnedBefore = sale.creditNotes.reduce((a, c) => a + c.amount, 0)
    const number = `NC${++db.seq.nc}`
    sale.creditNotes.push({ id: uid(), number, reason: input.reason, amount, lines: input.lines, createdAt: now(), approvedBy: input.approvedBy })
    sale.status = returnedBefore + amount >= sale.subtotal ? 'anulada' : 'devolucion_parcial'
    input.lines.forEach(l => moveStock(l.variantId, sale.branch, l.qty, 'devolucion', number, input.userId))
    db.receivables.filter(r => r.saleId === sale.id && r.status === 'pendiente').forEach(r => {
      if (sale.status === 'anulada') r.status = 'recibido'
    })
    log(input.userId, sale.branch, sale.status === 'anulada' ? 'Venta anulada' : 'Devolución parcial', `${sale.number} → ${number} por ${Math.round(amount).toLocaleString('es-CO')}. Motivo: ${input.reason}`, 'warning')
    save()
    return number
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

  // ── Transfers ──────────────────────────────────────────────
  async transfers() {
    await wait()
    return db.transfers.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  },
  async createTransfer(input: { from: BranchId; to: BranchId; lines: { variantId: string; name: string; qty: number }[]; userId: string }) {
    await wait(600)
    const number = `TR-${String(++db.seq.transfer).padStart(4, '0')}`
    db.transfers.push({ id: uid(), number, from: input.from, to: input.to, lines: input.lines.map(l => ({ variantId: l.variantId, name: l.name, qtySent: l.qty, qtyReceived: null })), status: 'en_camino', sentBy: input.userId, receivedBy: null, createdAt: now(), receivedAt: null })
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
    log(input.userId, t.to, missing === 0 ? 'Traslado recibido' : 'Traslado recibido con diferencias', missing === 0 ? t.number : `${t.number} · faltan ${missing} unidades`, missing === 0 ? 'info' : 'critical')
    save()
    return missing
  },

  // ── Purchases ──────────────────────────────────────────────
  async purchases() {
    await wait()
    return db.purchases.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  },
  async createPurchase(input: { supplier: string; supplierNit: string; invoiceNumber: string; branch: BranchId; lines: PurchaseLine[]; source: 'xml' | 'manual'; userId: string }) {
    await wait(800)
    const subtotal = input.lines.reduce((a, l) => a + l.unitCost * l.qty, 0)
    const tax = Math.round(input.lines.reduce((a, l) => a + (l.unitCost * l.qty * l.taxRate) / 100, 0))
    const pu: Purchase = { id: uid(), ...input, subtotal, tax, total: subtotal + tax, createdAt: now() }
    db.purchases.push(pu)
    input.lines.forEach(l => {
      const found = findVariant(l.variantId)
      if (found) {
        // Weighted average cost.
        const totalQty = found.variant.stock.armenia + found.variant.stock.quimbaya
        found.variant.cost = Math.round((found.variant.cost * Math.max(totalQty, 0) + l.unitCost * l.qty) / (Math.max(totalQty, 0) + l.qty))
      }
      moveStock(l.variantId, input.branch, l.qty, 'compra', input.invoiceNumber, input.userId)
    })
    log(input.userId, input.branch, 'Compra ingresada', `${input.supplier} · ${input.invoiceNumber} · IVA descontable ${tax.toLocaleString('es-CO')}`)
    save()
    return pu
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
  async addCreditPayment(input: { customerId: string; amount: number; methodId: string; branch: BranchId; userId: string }) {
    await wait(500)
    db.creditMovements.push({ id: uid(), customerId: input.customerId, type: 'abono', amount: input.amount, ref: 'Abono', methodId: input.methodId, branch: input.branch, userId: input.userId, at: now() })
    const c = db.customers.find(x => x.id === input.customerId)
    log(input.userId, input.branch, 'Abono a fiado', `${c?.name}: ${input.amount.toLocaleString('es-CO')}`)
    save()
  },

  // ── Entity receivables (Addi, Sistecrédito) ────────────────
  async receivables() {
    await wait()
    return db.receivables.slice().sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  },
  async markReceived(ids: string[], userId: string) {
    await wait(500)
    let total = 0
    db.receivables.filter(r => ids.includes(r.id)).forEach(r => {
      r.status = 'recibido'
      r.receivedAt = now()
      total += r.net
      const m = staticData.paymentMethods.find(x => x.id === r.methodId)!
      db.expenses.push({ id: uid(), category: 'Comisiones', description: `Comisión ${m.name} · ${r.saleNumber}`, amount: r.commission + r.commissionTax, tax: r.commissionTax, branch: 'armenia', accountId: 'bancolombia', userId, at: now() })
    })
    log(userId, null, 'Consignación conciliada', `${ids.length} pagos · neto ${total.toLocaleString('es-CO')}; comisiones registradas como gasto`)
    save()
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
  /** Blind count: the seller types what she counted; the expected value is computed here. */
  async closeCash(input: { sessionId: string; counted: number; userId: string }) {
    await wait(900)
    const session = db.cashSessions.find(s => s.id === input.sessionId)
    if (!session) throw new Error('Caja no encontrada')
    const summary = cashSummary(session)
    session.closedAt = now()
    session.closedBy = input.userId
    session.countedCash = input.counted
    session.expectedCash = summary.expectedCash
    session.difference = input.counted - summary.expectedCash
    log(input.userId, session.branch, session.difference === 0 ? 'Cierre de caja cuadrado' : 'Cierre de caja con diferencia', session.difference === 0 ? 'Sin diferencias' : `${session.difference > 0 ? 'Sobrante' : 'Faltante'} de ${Math.abs(session.difference).toLocaleString('es-CO')}`, session.difference === 0 ? 'info' : 'critical')
    db.cashSessions.push({ id: uid(), branch: session.branch, openedBy: input.userId, openedAt: now(), openingCash: 200000, closedBy: null, closedAt: null, countedCash: null, expectedCash: null, difference: null })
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
    log(userId, null, 'Medio de pago modificado', `${m.name}: recargo mayorista ${m.surchargeWholesalePct}%, comisión ${m.commissionPct}%${m.commissionPlusTax ? ' + IVA' : ''}, paga a ${m.payoutDays} días`)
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
  async createUser(input: Omit<User, 'id' | 'active'>, userId: string) {
    await wait(400)
    db.users.push({ ...input, id: uid(), active: true })
    log(userId, input.branch, 'Usuario creado', `${input.name} (${input.role === 'owner' ? 'dueña' : 'vendedora'})`, 'warning')
    save()
  },
  async updateInvoicing(patch: Partial<InvoicingSettings>, userId: string) {
    await wait(300)
    Object.assign(db.invoicing, patch)
    const parts = [patch.posEnabled !== undefined && `tiquete POS ${patch.posEnabled ? 'activado' : 'desactivado'}`, patch.internalEnabled !== undefined && `ventas sin documento electrónico ${patch.internalEnabled ? 'activadas' : 'desactivadas'}`].filter(Boolean)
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
        c = { id: uid(), name: o.customerName, docType: o.customerDoc.length === 9 ? 'NIT' : 'CC', docNumber: o.customerDoc, email: '', phone: o.phone, city: o.city, address: '', kind: o.priceList === 'distribuidor' ? 'mayorista' : 'detal', reminderEveryDays: 0 }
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
    db.webOrders.push({ id: uid(), number: n, customerName: 'Sara Morales', customerDoc: '1094555666', phone: '3001234567', city: 'Armenia', priceList: 'detal', lines, shipping: 8000, total: lines.reduce((a, l) => a + l.unitPrice, 0) + 8000, paymentMethod: 'Wompi (Nequi)', paid: true, wantsInvoice: false, status: 'nuevo', branch: null, saleId: null, createdAt: now() })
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
    const c: InventoryCount = { id: uid(), number: `CONT-${String(++db.seq.count).padStart(4, '0')}`, branch: input.branch, scope: input.category, lines, status: 'en_conteo', countedBy: null, approvedBy: null, createdAt: now(), closedAt: null }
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
    log(userId, null, 'Movimiento bancario conciliado', `${l?.description} ↔ ${ref}`)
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
  async runPayroll(period: string, userId: string) {
    await wait(1200)
    for (const e of db.employees) {
      if (db.payrollRuns.some(r => r.period === period && r.employeeId === e.id)) continue
      const devengado = e.salary + e.transportAid
      const deducciones = Math.round(e.salary * 0.08)
      db.payrollRuns.push({ id: uid(), period, employeeId: e.id, devengado, deducciones, neto: devengado - deducciones, cune: randomCufe(), status: 'aceptada', createdAt: now() })
      db.expenses.push({ id: uid(), category: 'Nómina', description: `Nómina ${period} · ${e.name}`, amount: devengado, tax: 0, branch: e.branch, accountId: 'bancolombia', userId, at: now() })
    }
    log(userId, null, 'Nómina electrónica enviada', `${period} · ${db.employees.length} empleados aceptados por la DIAN`)
    save()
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
    const methods = [...byMethod.entries()].sort((a, b) => b[1] - a[1]).map(([id, v]) => `  • ${staticData.paymentMethods.find(m => m.id === id)?.name}: ${cop(v)}`).join('\n')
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

/** Everything that went through one cash session, per payment method. */
function cashSummary(session: CashSession) {
  const from = session.openedAt
  const to = session.closedAt ?? '9999'
  const inRange = (iso: string) => iso >= from && iso <= to
  const sales = db.sales.filter(s => s.branch === session.branch && inRange(s.createdAt))
  const byMethod = new Map<string, number>()
  for (const s of sales) {
    if (s.status === 'anulada') continue
    for (const p of s.payments) byMethod.set(p.methodId, (byMethod.get(p.methodId) ?? 0) + p.amount + p.surcharge)
  }
  const abonos = db.creditMovements.filter(m => m.type === 'abono' && m.branch === session.branch && inRange(m.at))
  const cashAbonos = abonos.filter(a => a.methodId === 'efectivo').reduce((a, m) => a + m.amount, 0)
  const collections = db.collections.filter(c => c.branch === session.branch && inRange(c.at))
  const collectionsTotal = collections.reduce((a, c) => a + c.amount, 0)
  const cashExpenses = db.expenses.filter(e => e.branch === session.branch && e.accountId === `caja-${session.branch}` && inRange(e.at))
  const cashExpensesTotal = cashExpenses.reduce((a, e) => a + e.amount, 0)
  const returns = sales.flatMap(s => s.creditNotes).reduce((a, c) => a + c.amount, 0)
  const cashSales = byMethod.get('efectivo') ?? 0
  const expectedCash = session.openingCash + cashSales + cashAbonos + collectionsTotal - cashExpensesTotal
  return {
    session,
    salesCount: sales.length,
    salesTotal: sales.reduce((a, s) => a + s.total, 0),
    byMethod: [...byMethod.entries()].map(([methodId, total]) => ({ methodId, total })).sort((a, b) => b.total - a.total),
    abonos: abonos.map(a => ({ ...a, customer: db.customers.find(c => c.id === a.customerId)?.name ?? '' })),
    collections,
    collectionsTotal,
    cashExpenses,
    cashExpensesTotal,
    returns,
    expectedCash,
    drawerOpenings: db.drawerOpenings.filter(d => d.branch === session.branch && inRange(d.at)),
  }
}

export type CashSummary = ReturnType<typeof cashSummary>
