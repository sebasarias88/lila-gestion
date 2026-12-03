import type {
  Account,
  BankLine,
  Branch,
  BranchId,
  CashSession,
  CreditMovement,
  Customer,
  DocType,
  DrawerOpening,
  Employee,
  Expense,
  InventoryCount,
  InvoicingSettings,
  KardexEntry,
  Payment,
  PaymentMethod,
  PayrollRun,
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
  User,
  WebOrder,
} from '../../src/lib/types'
import { sendToDian } from '../dian/provider'
import type { Env } from '../env'
import { now, uid, type Store } from './store'

export type Ctx = {
  store: Store
  env: Env
  /** The person using the system right now (chosen with their PIN on this device). */
  user: User
  /** Owner who typed her PIN on this device in the last minutes, if any. */
  approvedBy: string | null
  /** Set when an operation used that authorization: it is then spent (one PIN, one action). */
  approvalUsed?: boolean
}

export class OpError extends Error {}
const fail = (message: string): never => {
  throw new OpError(message)
}
const ownerOnly = (ctx: Ctx) => {
  if (ctx.user.role !== 'owner') fail('Solo la dueña puede hacer esto')
}
/** A sensitive action done by a seller needs the owner's PIN typed on the same device. */
const checkApproval = (ctx: Ctx, approvedBy: string | null | undefined) => {
  if (!approvedBy || approvedBy === ctx.user.id) return
  if (ctx.approvedBy !== approvedBy) fail('Falta la autorización de la dueña con su PIN')
  ctx.approvalUsed = true
}
const cop = (n: number) => Math.round(n).toLocaleString('es-CO')
const taxOf = (gross: number, rate: number) => (rate ? gross - gross / (1 + rate / 100) : 0)

async function settings(s: Store) {
  const [accounts, paymentMethods, branches, invoicing] = await Promise.all([
    s.setting<Account[]>('accounts'),
    s.setting<PaymentMethod[]>('paymentMethods'),
    s.setting<Branch[]>('branches'),
    s.setting<InvoicingSettings>('invoicing'),
  ])
  return { accounts: accounts ?? [], paymentMethods: paymentMethods ?? [], branches: branches ?? [], invoicing: invoicing! }
}

export async function listUsers(s: Store): Promise<User[]> {
  const { results } = await s.db.prepare("SELECT data, active, email FROM users ORDER BY role, json_extract(data, '$.name')").all<{ data: string; active: number; email: string | null }>()
  return results.map(r => ({ ...(JSON.parse(r.data) as User), active: !!r.active, email: r.email ?? undefined }) as User)
}

/** Builds and saves a sale (shared by the POS and web orders). */
async function saveSale(
  ctx: Ctx,
  input: {
    id: string
    docType: DocType
    priceList: PriceList
    branch: BranchId
    sellerId: string
    customerId: string | null
    lines: SaleLine[]
    payments: Payment[]
    quoteId?: string
    createdAt?: string
  },
) {
  const s = ctx.store
  const existing = await s.get<Sale>('sales', input.id)
  if (existing) return existing // the same sale sent twice (offline retry): keep the first one
  if (!input.lines.length) fail('La venta no tiene productos')
  const { paymentMethods, invoicing } = await settings(s)
  if (input.docType === 'interna' && !invoicing.internalEnabled) fail('Las ventas sin documento electrónico están desactivadas')
  if (input.docType === 'pos' && !invoicing.posEnabled) fail('El tiquete POS está desactivado')
  const subtotal = input.lines.reduce((a, l) => a + l.unitPrice * l.qty, 0)
  const surchargeTotal = input.payments.reduce((a, p) => a + p.surcharge, 0)
  const paid = input.payments.reduce((a, p) => a + p.amount + p.surcharge, 0)
  if (Math.abs(paid - (subtotal + surchargeTotal)) > 1) fail('Los pagos no suman el total de la venta')
  const seq = input.docType === 'pos' ? 'pos' : input.docType === 'interna' ? 'int' : 'fe'
  const n = await s.next(seq, input.docType === 'factura' ? invoicing.rangeFrom : 1)
  const number = input.docType === 'pos' ? `${invoicing.posPrefix}${n}` : input.docType === 'interna' ? `INT-${n}` : `${invoicing.fePrefix}${n}`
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
    // A sale made offline keeps the time it happened at the counter.
    createdAt: input.createdAt && input.createdAt < now() ? input.createdAt : now(),
    status: 'activa',
    creditNotes: [],
    quoteId: input.quoteId,
  }
  s.put('sales', sale)
  input.lines.forEach(l => s.moveStock(l.variantId, input.branch, -l.qty, 'venta', number, input.sellerId))
  for (const p of input.payments) {
    const m = paymentMethods.find(x => x.id === p.methodId) ?? fail(`Medio de pago desconocido: ${p.methodId}`)
    if (m.kind === 'entidad' && m.commissionPct > 0) {
      const gross = p.amount + p.surcharge
      const commission = Math.round((gross * m.commissionPct) / 100)
      const commissionTax = m.commissionPlusTax ? Math.round(commission * 0.19) : 0
      const due = new Date(Date.now() + m.payoutDays * 864e5)
      s.put('receivables', {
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
      } satisfies Receivable)
    }
    if (m.kind === 'fiado') {
      if (!input.customerId) fail('Para fiar hay que elegir el cliente')
      s.put('credit_movements', {
        id: uid(),
        customerId: input.customerId!,
        type: 'cargo',
        amount: p.amount + p.surcharge,
        ref: number,
        branch: input.branch,
        userId: input.sellerId,
        at: now(),
      } satisfies CreditMovement)
    }
  }
  if (input.quoteId) {
    const q = await s.get<Quote>('quotes', input.quoteId)
    if (q) s.put('quotes', { ...q, status: 'convertida', saleId: sale.id })
  }
  await s.commit()
  return sale
}

/** Sends one document to the DIAN through the provider and saves the answer. */
async function validate(ctx: Ctx, sale: Sale) {
  if (sale.dianStatus !== 'pendiente' && sale.dianStatus !== 'rechazada') return sale
  const s = ctx.store
  const { invoicing } = await settings(s)
  const customer = sale.customerId ? await s.get<Customer>('customers', sale.customerId) : null
  const answer = await sendToDian(ctx.env, invoicing, sale, customer)
  const updated: Sale = { ...sale, dianStatus: answer.status, cufe: answer.cufe ?? sale.cufe, dianMessage: answer.message } as Sale
  s.put('sales', updated)
  if (answer.status === 'rechazada') s.log(sale.sellerId, sale.branch, 'Documento rechazado por la DIAN', `${sale.number}: ${answer.message ?? 'sin detalle'}`, 'critical')
  await s.commit()
  return updated
}

function cashSummaryOf(
  session: CashSession,
  data: { sales: Sale[]; credit: CreditMovement[]; collections: ThirdPartyCollection[]; expenses: Expense[]; drawer: DrawerOpening[]; customers: Customer[] },
) {
  const sales = data.sales
  const byMethod = new Map<string, number>()
  for (const s of sales) {
    if (s.status === 'anulada') continue
    for (const p of s.payments) byMethod.set(p.methodId, (byMethod.get(p.methodId) ?? 0) + p.amount + p.surcharge)
  }
  const abonos = data.credit.filter(m => m.type === 'abono')
  const cashAbonos = abonos.filter(a => a.methodId === 'efectivo').reduce((a, m) => a + m.amount, 0)
  const collectionsTotal = data.collections.reduce((a, c) => a + c.amount, 0)
  const cashExpenses = data.expenses.filter(e => e.accountId === `caja-${session.branch}`)
  const cashExpensesTotal = cashExpenses.reduce((a, e) => a + e.amount, 0)
  const returns = sales.flatMap(s => s.creditNotes).reduce((a, c) => a + c.amount, 0)
  const cashSales = byMethod.get('efectivo') ?? 0
  const expectedCash = session.openingCash + cashSales + cashAbonos + collectionsTotal - cashExpensesTotal
  return {
    session,
    salesCount: sales.length,
    salesTotal: sales.reduce((a, s) => a + s.total, 0),
    byMethod: [...byMethod.entries()].map(([methodId, total]) => ({ methodId, total })).sort((a, b) => b.total - a.total),
    abonos: abonos.map(a => ({ ...a, customer: data.customers.find(c => c.id === a.customerId)?.name ?? '' })),
    collections: data.collections,
    collectionsTotal,
    cashExpenses,
    cashExpensesTotal,
    returns,
    expectedCash,
    drawerOpenings: data.drawer,
  }
}

async function cashSummary(s: Store, session: CashSession) {
  const where = { branch: session.branch, from: session.openedAt, to: session.closedAt ?? '9999' }
  const [sales, credit, collections, expenses, drawer, customers] = await Promise.all([
    s.all<Sale>('sales', where),
    s.all<CreditMovement>('credit_movements', where),
    s.all<ThirdPartyCollection>('collections', where),
    s.all<Expense>('expenses', where),
    s.all<DrawerOpening>('drawer_openings', where),
    s.all<Customer>('customers'),
  ])
  return cashSummaryOf(session, { sales, credit, collections, expenses, drawer, customers })
}

export async function openSession(s: Store, branch: BranchId, userId: string) {
  const { branches } = await settings(s)
  const session: CashSession = {
    id: uid(),
    branch,
    openedBy: userId,
    openedAt: now(),
    openingCash: branches.find(b => b.id === branch)?.cashBase ?? 0,
    closedBy: null,
    closedAt: null,
    countedCash: null,
    expectedCash: null,
    difference: null,
  }
  s.put('cash_sessions', session)
  return session
}

/**
 * Every operation the screens can call. The first argument is always the context;
 * the rest are the same arguments the demo backend takes. A `userId` sent by the
 * browser is never trusted: the server uses the person signed in on the device.
 */
export const ops = {
  async bootstrap(ctx: Ctx) {
    const [st, users] = await Promise.all([settings(ctx.store), listUsers(ctx.store)])
    return { ...st, users, me: ctx.user, dianMode: ctx.env.DIAN_MODE === 'live' ? 'live' : 'simulated' }
  },

  // ── Catalog ────────────────────────────────────────────────
  products: (ctx: Ctx) => ctx.store.allProducts(),
  async findByCode(ctx: Ctx, code: string) {
    const row = await ctx.store.db.prepare('SELECT variant_id FROM barcodes WHERE code = ?').bind(code.trim()).first<{ variant_id: string }>()
    return row ? ctx.store.findVariant(row.variant_id) : null
  },
  async addBarcode(ctx: Ctx, variantId: string, code: string) {
    const s = ctx.store
    const found = (await s.findVariant(variantId)) ?? fail('Producto no encontrado')
    const taken = await ops.findByCode(ctx, code)
    if (taken) fail(`Ese código ya pertenece a ${taken.product.name} · ${taken.variant.name}`)
    found.variant.barcodes.push(code.trim())
    s.put('products', found.product)
    s.raw(s.db.prepare('INSERT INTO barcodes (code, variant_id) VALUES (?, ?)').bind(code.trim(), variantId))
    s.log(ctx.user.id, null, 'Código de barras agregado', `${found.product.name} · ${found.variant.name}: ${code}`)
    await s.commit()
  },
  /** Creates or edits a product with its variants (owner). New variants start with the stock given. */
  async saveProduct(ctx: Ctx, product: Product) {
    ownerOnly(ctx)
    const s = ctx.store
    const before = await s.get<Product>('products', product.id)
    for (const v of product.variants) {
      for (const code of v.barcodes) {
        const owner = await s.db.prepare('SELECT variant_id FROM barcodes WHERE code = ?').bind(code).first<{ variant_id: string }>()
        if (owner && owner.variant_id !== v.id) fail(`El código ${code} ya está en otro producto`)
      }
      const old = before?.variants.find(x => x.id === v.id)
      if (!old) s.initStock(v.id, v.stock)
      s.raw(s.db.prepare('DELETE FROM barcodes WHERE variant_id = ?').bind(v.id))
      for (const code of v.barcodes) s.raw(s.db.prepare('INSERT INTO barcodes (code, variant_id) VALUES (?, ?)').bind(code, v.id))
    }
    s.put('products', product)
    s.log(ctx.user.id, null, before ? 'Producto modificado' : 'Producto creado', product.name)
    await s.commit()
  },
  /**
   * Bulk catalog load (migration from Alegra). Sent in chunks of up to 150 products.
   * Existing products keep their stock; new variants start with the stock in the file.
   */
  async importCatalog(ctx: Ctx, products: Product[]) {
    ownerOnly(ctx)
    if (!Array.isArray(products) || products.length > 150) fail('Envía máximo 150 productos por vez')
    const s = ctx.store
    const existing = new Set((await s.db.prepare('SELECT DISTINCT variant_id FROM stock').all<{ variant_id: string }>()).results.map(r => r.variant_id))
    let created = 0
    for (const p of products) {
      for (const v of p.variants) {
        if (!existing.has(v.id)) {
          s.initStock(v.id, v.stock)
          created++
        }
        s.raw(s.db.prepare('DELETE FROM barcodes WHERE variant_id = ?').bind(v.id))
        for (const code of new Set(v.barcodes)) s.raw(s.db.prepare('INSERT INTO barcodes (code, variant_id) VALUES (?, ?) ON CONFLICT(code) DO NOTHING').bind(code, v.id))
      }
      s.put('products', p)
    }
    s.log(ctx.user.id, null, 'Catálogo importado', `${products.length} productos, ${created} variantes nuevas`)
    await s.commit()
    return { products: products.length, newVariants: created }
  },
  kardex: (ctx: Ctx, variantId: string) => ctx.store.all<KardexEntry>('kardex', { ref: variantId }),

  // ── Sales ──────────────────────────────────────────────────
  sales: (ctx: Ctx) => ctx.store.all<Sale>('sales'),
  async createSale(
    ctx: Ctx,
    input: {
      id: string
      docType: DocType
      priceList: PriceList
      branch: BranchId
      customerId: string | null
      lines: SaleLine[]
      payments: Payment[]
      online: boolean
      quoteId?: string
      createdAt?: string
    },
  ) {
    if (ctx.user.role !== 'owner' && ctx.user.branch !== input.branch) fail('Solo puedes vender en tu sede')
    const sale = await saveSale(ctx, { ...input, sellerId: ctx.user.id })
    return input.online ? validate(ctx, sale) : sale
  },
  /** Sends every document that is still waiting (made without internet or rejected). */
  async syncPending(ctx: Ctx) {
    const pending = (await ctx.store.all<Sale>('sales', { status: 'pendiente', order: 'asc' })).slice(0, 40)
    let sent = 0
    for (const sale of pending) if ((await validate(ctx, sale)).dianStatus === 'aceptada') sent++
    return sent
  },
  async returnSale(ctx: Ctx, input: { saleId: string; lines: { variantId: string; qty: number }[]; reason: string; approvedBy: string }) {
    checkApproval(ctx, input.approvedBy)
    const s = ctx.store
    const sale = (await s.get<Sale>('sales', input.saleId)) ?? fail('Venta no encontrada')
    const amount = input.lines.reduce((a, l) => {
      const line = sale.lines.find(x => x.variantId === l.variantId) ?? fail('Ese producto no está en la venta')
      const returned = sale.creditNotes
        .flatMap(c => c.lines)
        .filter(x => x.variantId === l.variantId)
        .reduce((n, x) => n + x.qty, 0)
      if (l.qty <= 0 || returned + l.qty > line.qty) fail(`No se pueden devolver más unidades de las vendidas (${line.name})`)
      return a + line.unitPrice * l.qty
    }, 0)
    const returnedBefore = sale.creditNotes.reduce((a, c) => a + c.amount, 0)
    const number = `NC${await s.next('nc')}`
    sale.creditNotes.push({ id: uid(), number, reason: input.reason, amount, lines: input.lines, createdAt: now(), approvedBy: input.approvedBy })
    sale.status = returnedBefore + amount >= sale.subtotal ? 'anulada' : 'devolucion_parcial'
    s.put('sales', sale)
    input.lines.forEach(l => s.moveStock(l.variantId, sale.branch, l.qty, 'devolucion', number, ctx.user.id))
    if (sale.status === 'anulada') for (const r of await s.all<Receivable>('receivables', { ref: sale.id, status: 'pendiente' })) s.put('receivables', { ...r, status: 'recibido' })
    s.log(ctx.user.id, sale.branch, sale.status === 'anulada' ? 'Venta anulada' : 'Devolución parcial', `${sale.number} → ${number} por ${cop(amount)}. Motivo: ${input.reason}`, 'warning')
    await s.commit()
    return number
  },

  // ── Quotes ─────────────────────────────────────────────────
  quotes: (ctx: Ctx) => ctx.store.all<Quote>('quotes'),
  quote: (ctx: Ctx, id: string) => ctx.store.get<Quote>('quotes', id),
  async createQuote(ctx: Ctx, input: { customerId: string | null; customerName: string; priceList: PriceList; lines: SaleLine[]; validDays: number }) {
    const s = ctx.store
    const q: Quote = {
      id: uid(),
      number: `COT-${String(await s.next('quote')).padStart(4, '0')}`,
      customerId: input.customerId,
      customerName: input.customerName || 'Cliente',
      priceList: input.priceList,
      lines: input.lines,
      total: input.lines.reduce((a, l) => a + l.unitPrice * l.qty, 0),
      validUntil: new Date(Date.now() + input.validDays * 864e5).toISOString(),
      status: 'abierta',
      createdAt: now(),
    }
    s.put('quotes', q)
    s.log(ctx.user.id, null, 'Cotización creada', `${q.number} para ${q.customerName}`)
    await s.commit()
    return q
  },

  // ── Transfers ──────────────────────────────────────────────
  transfers: (ctx: Ctx) => ctx.store.all<Transfer>('transfers'),
  async createTransfer(ctx: Ctx, input: { from: BranchId; to: BranchId; lines: { variantId: string; name: string; qty: number }[] }) {
    const s = ctx.store
    if (input.from === input.to) fail('La sede de origen y la de destino son la misma')
    const number = `TR-${String(await s.next('transfer')).padStart(4, '0')}`
    s.put('transfers', {
      id: uid(),
      number,
      from: input.from,
      to: input.to,
      lines: input.lines.map(l => ({ variantId: l.variantId, name: l.name, qtySent: l.qty, qtyReceived: null })),
      status: 'en_camino',
      sentBy: ctx.user.id,
      receivedBy: null,
      createdAt: now(),
      receivedAt: null,
    } satisfies Transfer)
    input.lines.forEach(l => s.moveStock(l.variantId, input.from, -l.qty, 'traslado_salida', number, ctx.user.id))
    s.log(ctx.user.id, input.from, 'Traslado enviado', `${number} · ${input.lines.reduce((a, l) => a + l.qty, 0)} unidades`)
    await s.commit()
    return number
  },
  async receiveTransfer(ctx: Ctx, input: { id: string; received: Record<string, number> }) {
    const s = ctx.store
    const t = (await s.get<Transfer>('transfers', input.id)) ?? fail('Traslado no encontrado')
    if (t.status !== 'en_camino') fail('Este traslado ya se recibió')
    let missing = 0
    t.lines.forEach(l => {
      l.qtyReceived = Math.max(0, input.received[l.variantId] ?? 0)
      missing += l.qtySent - l.qtyReceived
      s.moveStock(l.variantId, t.to, l.qtyReceived, 'traslado_entrada', t.number, ctx.user.id)
    })
    t.status = missing === 0 ? 'recibido' : 'con_diferencias'
    t.receivedBy = ctx.user.id
    t.receivedAt = now()
    s.put('transfers', t)
    s.log(
      ctx.user.id,
      t.to,
      missing === 0 ? 'Traslado recibido' : 'Traslado recibido con diferencias',
      missing === 0 ? t.number : `${t.number} · faltan ${missing} unidades`,
      missing === 0 ? 'info' : 'critical',
    )
    await s.commit()
    return missing
  },

  // ── Purchases ──────────────────────────────────────────────
  purchases: (ctx: Ctx) => ctx.store.all<Purchase>('purchases'),
  async createPurchase(ctx: Ctx, input: { supplier: string; supplierNit: string; invoiceNumber: string; branch: BranchId; lines: PurchaseLine[]; source: 'xml' | 'manual' }) {
    const s = ctx.store
    const subtotal = input.lines.reduce((a, l) => a + l.unitCost * l.qty, 0)
    const tax = Math.round(input.lines.reduce((a, l) => a + (l.unitCost * l.qty * l.taxRate) / 100, 0))
    const pu: Purchase = { id: uid(), ...input, userId: ctx.user.id, subtotal, tax, total: subtotal + tax, createdAt: now() } as Purchase
    s.put('purchases', pu)
    const touched = new Map<string, Product>()
    for (const l of input.lines) {
      const found = await s.findVariant(l.variantId)
      if (found) {
        // Weighted average cost.
        const totalQty = Math.max(found.variant.stock.armenia + found.variant.stock.quimbaya, 0)
        found.variant.cost = Math.round((found.variant.cost * totalQty + l.unitCost * l.qty) / (totalQty + l.qty))
        touched.set(found.product.id, found.product)
      }
      s.moveStock(l.variantId, input.branch, l.qty, 'compra', input.invoiceNumber, ctx.user.id)
    }
    touched.forEach(p => s.put('products', p))
    s.log(ctx.user.id, input.branch, 'Compra ingresada', `${input.supplier} · ${input.invoiceNumber} · IVA descontable ${cop(tax)}`)
    await s.commit()
    return pu
  },

  // ── Customers & credit ─────────────────────────────────────
  customers: async (ctx: Ctx) => (await ctx.store.all<Customer>('customers')).sort((a, b) => a.name.localeCompare(b.name, 'es')),
  async createCustomer(ctx: Ctx, c: Omit<Customer, 'id'>) {
    const s = ctx.store
    if (c.docNumber && (await s.all<Customer>('customers', { ref: c.docNumber })).length) fail('Ya existe un cliente con ese documento')
    const customer = { ...c, id: uid() }
    s.put('customers', customer)
    await s.commit()
    return customer
  },
  creditMovements: (ctx: Ctx) => ctx.store.all<CreditMovement>('credit_movements'),
  async addCreditPayment(ctx: Ctx, input: { customerId: string; amount: number; methodId: string; branch: BranchId }) {
    const s = ctx.store
    if (!(input.amount > 0)) fail('El abono debe ser mayor a cero')
    s.put('credit_movements', {
      id: uid(),
      customerId: input.customerId,
      type: 'abono',
      amount: input.amount,
      ref: 'Abono',
      methodId: input.methodId,
      branch: input.branch,
      userId: ctx.user.id,
      at: now(),
    } satisfies CreditMovement)
    const c = await s.get<Customer>('customers', input.customerId)
    s.log(ctx.user.id, input.branch, 'Abono a fiado', `${c?.name}: ${cop(input.amount)}`)
    await s.commit()
  },

  // ── Entity receivables (Addi, Sistecrédito) ────────────────
  receivables: (ctx: Ctx) => ctx.store.all<Receivable>('receivables', { order: 'asc' }),
  async markReceived(ctx: Ctx, ids: string[]) {
    ownerOnly(ctx)
    const s = ctx.store
    const { paymentMethods } = await settings(s)
    let total = 0
    for (const id of ids) {
      const r = await s.get<Receivable>('receivables', id)
      if (!r || r.status === 'recibido') continue
      s.put('receivables', { ...r, status: 'recibido', receivedAt: now() })
      total += r.net
      const m = paymentMethods.find(x => x.id === r.methodId)
      s.put('expenses', {
        id: uid(),
        category: 'Comisiones',
        description: `Comisión ${m?.name ?? r.methodId} · ${r.saleNumber}`,
        amount: r.commission + r.commissionTax,
        tax: r.commissionTax,
        branch: 'armenia',
        accountId: m?.accountId ?? 'bancolombia',
        userId: ctx.user.id,
        at: now(),
      } satisfies Expense)
    }
    s.log(ctx.user.id, null, 'Consignación conciliada', `${ids.length} pagos · neto ${cop(total)}; comisiones registradas como gasto`)
    await s.commit()
  },

  // ── Expenses ───────────────────────────────────────────────
  expenses: (ctx: Ctx) => ctx.store.all<Expense>('expenses'),
  async createExpense(ctx: Ctx, e: Omit<Expense, 'id' | 'at'>) {
    const s = ctx.store
    if (!(e.amount > 0)) fail('El valor debe ser mayor a cero')
    s.put('expenses', { ...e, userId: ctx.user.id, id: uid(), at: now() })
    s.log(ctx.user.id, e.branch, 'Gasto registrado', `${e.category}: ${e.description} · ${cop(e.amount)}`)
    await s.commit()
  },

  // ── Cash ───────────────────────────────────────────────────
  async cashSessions(ctx: Ctx) {
    const s = ctx.store
    const sessions = await s.all<CashSession>('cash_sessions')
    // Each branch always has one open session; the first time it is created here.
    let created = false
    for (const b of ['armenia', 'quimbaya'] as BranchId[]) {
      if (!sessions.some(x => x.branch === b && !x.closedAt)) {
        sessions.unshift(await openSession(s, b, ctx.user.id))
        created = true
      }
    }
    if (created) await s.commit()
    return sessions
  },
  collections: (ctx: Ctx) => ctx.store.all<ThirdPartyCollection>('collections'),
  async createCollection(ctx: Ctx, c: Omit<ThirdPartyCollection, 'id' | 'at' | 'verified'>) {
    const s = ctx.store
    s.put('collections', { ...c, userId: ctx.user.id, id: uid(), at: now(), verified: false })
    s.log(ctx.user.id, c.branch, 'Recaudo registrado', `${c.entity} · ${c.customerName} · ${cop(c.amount)}`)
    await s.commit()
  },
  async verifyCollections(ctx: Ctx, ids: string[]) {
    ownerOnly(ctx)
    const s = ctx.store
    for (const id of ids) {
      const c = await s.get<ThirdPartyCollection>('collections', id)
      if (c) s.put('collections', { ...c, verified: true })
    }
    s.log(ctx.user.id, null, 'Recaudos entregados', `${ids.length} recaudos cruzados con el reporte de la entidad y entregados`)
    await s.commit()
  },
  async openDrawer(ctx: Ctx, input: { branch: BranchId; reason: string }) {
    const s = ctx.store
    s.put('drawer_openings', { id: uid(), at: now(), userId: ctx.user.id, branch: input.branch, reason: input.reason, saleId: null } satisfies DrawerOpening)
    s.log(ctx.user.id, input.branch, 'Cajón abierto sin venta', `Motivo: ${input.reason}`, 'warning')
    await s.commit()
  },
  /** Blind count: the seller types what she counted; the expected value is computed here. */
  async closeCash(ctx: Ctx, input: { sessionId: string; counted: number }) {
    const s = ctx.store
    const session = (await s.get<CashSession>('cash_sessions', input.sessionId)) ?? fail('Caja no encontrada')
    if (session.closedAt) fail('Esta caja ya se cerró')
    const summary = await cashSummary(s, session)
    const closed: CashSession = { ...session, closedAt: now(), closedBy: ctx.user.id, countedCash: input.counted, expectedCash: summary.expectedCash, difference: input.counted - summary.expectedCash }
    s.put('cash_sessions', closed)
    const diff = closed.difference!
    s.log(
      ctx.user.id,
      session.branch,
      diff === 0 ? 'Cierre de caja cuadrado' : 'Cierre de caja con diferencia',
      diff === 0 ? 'Sin diferencias' : `${diff > 0 ? 'Sobrante' : 'Faltante'} de ${cop(Math.abs(diff))}`,
      diff === 0 ? 'info' : 'critical',
    )
    await openSession(s, session.branch, ctx.user.id)
    await s.commit()
    return closed
  },
  async cashSummary(ctx: Ctx, sessionId: string) {
    const session = (await ctx.store.get<CashSession>('cash_sessions', sessionId)) ?? fail('Caja no encontrada')
    return cashSummary(ctx.store, session)
  },
  async logDiscount(ctx: Ctx, input: { branch: BranchId; product: string; pct: number; approvedBy: string | null }) {
    checkApproval(ctx, input.approvedBy)
    ctx.store.log(
      ctx.user.id,
      input.branch,
      input.approvedBy && input.approvedBy !== ctx.user.id ? 'Descuento autorizado con PIN' : 'Descuento aplicado',
      `${input.product}: ${input.pct}%`,
      input.approvedBy && input.approvedBy !== ctx.user.id ? 'warning' : 'info',
    )
    await ctx.store.commit()
  },

  // ── Settings (owner) ───────────────────────────────────────
  async updatePaymentMethod(ctx: Ctx, id: string, patch: Partial<PaymentMethod>) {
    ownerOnly(ctx)
    const s = ctx.store
    const { paymentMethods } = await settings(s)
    const m = paymentMethods.find(x => x.id === id) ?? fail('Medio de pago no encontrado')
    Object.assign(m, patch, { id })
    s.putSetting('paymentMethods', paymentMethods)
    s.log(
      ctx.user.id,
      null,
      'Medio de pago modificado',
      `${m.name}: recargo mayorista ${m.surchargeWholesalePct}%, comisión ${m.commissionPct}%${m.commissionPlusTax ? ' + IVA' : ''}, paga a ${m.payoutDays} días`,
    )
    await s.commit()
  },
  async addAccount(ctx: Ctx, name: string, type: Account['type']) {
    ownerOnly(ctx)
    const s = ctx.store
    const { accounts } = await settings(s)
    accounts.push({ id: uid(), name, type })
    s.putSetting('accounts', accounts)
    s.log(ctx.user.id, null, 'Cuenta creada', name)
    await s.commit()
  },
  async updateInvoicing(ctx: Ctx, patch: Partial<InvoicingSettings>) {
    ownerOnly(ctx)
    const s = ctx.store
    const { invoicing } = await settings(s)
    s.putSetting('invoicing', { ...invoicing, ...patch })
    const parts = [
      patch.posEnabled !== undefined && `tiquete POS ${patch.posEnabled ? 'activado' : 'desactivado'}`,
      patch.internalEnabled !== undefined && `ventas sin documento electrónico ${patch.internalEnabled ? 'activadas' : 'desactivadas'}`,
    ].filter(Boolean)
    s.log(ctx.user.id, null, 'Configuración de facturación', parts.join(', ') || 'Datos de la resolución', patch.internalEnabled ? 'warning' : 'info')
    await s.commit()
  },
  async updateBranch(ctx: Ctx, id: string, patch: Partial<Branch>) {
    ownerOnly(ctx)
    const s = ctx.store
    const { branches } = await settings(s)
    const b = branches.find(x => x.id === id) ?? fail('Sede no encontrada')
    Object.assign(b, patch, { id })
    s.putSetting('branches', branches)
    s.log(ctx.user.id, b.id, 'Sede modificada', b.name)
    await s.commit()
  },

  // ── Web orders (lilastore.com.co) ──────────────────────────
  webOrders: (ctx: Ctx) => ctx.store.all<WebOrder>('web_orders'),
  async confirmWebPayment(ctx: Ctx, id: string) {
    const s = ctx.store
    const o = (await s.get<WebOrder>('web_orders', id)) ?? fail('Pedido no encontrado')
    s.put('web_orders', { ...o, paid: true })
    s.log(ctx.user.id, null, 'Pago de pedido web confirmado', `Pedido #${o.number}`)
    await s.commit()
  },
  async invoiceWebOrder(ctx: Ctx, input: { id: string; branch: BranchId; online: boolean }) {
    const s = ctx.store
    const o = (await s.get<WebOrder>('web_orders', input.id)) ?? fail('Pedido no encontrado')
    if (!o.paid) fail('El pedido no está pago')
    if (o.saleId) fail('Este pedido ya se facturó')
    const lines = [...o.lines]
    if (o.shipping) lines.push({ variantId: 'p-fletes-v1', name: 'Fletes y domicilios', qty: 1, unitPrice: o.shipping, taxRate: 0, unitCost: 0, note: `Envío a ${o.city}` })
    let customerId: string | null = null
    if (o.wantsInvoice) {
      let c = (await s.all<Customer>('customers', { ref: o.customerDoc }))[0]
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
        s.put('customers', c)
      }
      customerId = c.id
    }
    const { invoicing } = await settings(s)
    const total = lines.reduce((a, l) => a + l.unitPrice * l.qty, 0)
    const sale = await saveSale(ctx, {
      id: uid(),
      docType: o.wantsInvoice || !invoicing.posEnabled ? 'factura' : 'pos',
      priceList: o.priceList,
      branch: input.branch,
      sellerId: ctx.user.id,
      customerId,
      lines,
      payments: [{ methodId: o.paymentMethod.startsWith('Wompi') ? 'wompi' : 'transferencia', accountId: 'bancolombia', amount: total, surcharge: 0 }],
    })
    s.put('web_orders', { ...o, saleId: sale.id, branch: input.branch, status: 'preparando' })
    s.log(ctx.user.id, input.branch, 'Pedido web facturado', `Pedido #${o.number} → ${sale.number}`)
    await s.commit()
    return input.online ? validate(ctx, sale) : sale
  },
  async setWebOrderStatus(ctx: Ctx, id: string, status: WebOrder['status']) {
    const s = ctx.store
    const o = (await s.get<WebOrder>('web_orders', id)) ?? fail('Pedido no encontrado')
    s.put('web_orders', { ...o, status })
    s.log(ctx.user.id, o.branch, 'Pedido web actualizado', `Pedido #${o.number}: ${status}`)
    await s.commit()
  },

  // ── Inventory counts and promotions ───────────────────────
  counts: (ctx: Ctx) => ctx.store.all<InventoryCount>('counts'),
  async createCount(ctx: Ctx, input: { branch: BranchId; category: string }) {
    const s = ctx.store
    const lines = (await s.allProducts())
      .filter(p => !p.isService && (input.category === 'Todo' || p.category === input.category))
      .flatMap(p => p.variants.map(v => ({ variantId: v.id, name: v.name === 'Única' ? p.name : `${p.name} · ${v.name}`, expected: v.stock[input.branch], counted: null })))
    const c: InventoryCount = {
      id: uid(),
      number: `CONT-${String(await s.next('count')).padStart(4, '0')}`,
      branch: input.branch,
      scope: input.category,
      lines,
      status: 'en_conteo',
      countedBy: null,
      approvedBy: null,
      createdAt: now(),
      closedAt: null,
    }
    s.put('counts', c)
    s.log(ctx.user.id, input.branch, 'Conteo de inventario iniciado', `${c.number} · ${input.category}`)
    await s.commit()
    return c
  },
  async submitCount(ctx: Ctx, input: { id: string; counted: Record<string, number> }) {
    const s = ctx.store
    const c = (await s.get<InventoryCount>('counts', input.id)) ?? fail('Conteo no encontrado')
    c.lines.forEach(l => (l.counted = input.counted[l.variantId] ?? 0))
    c.status = 'por_aprobar'
    c.countedBy = ctx.user.id
    s.put('counts', c)
    const diff = c.lines.reduce((a, l) => a + Math.abs((l.counted ?? 0) - l.expected), 0)
    s.log(ctx.user.id, c.branch, diff ? 'Conteo con diferencias' : 'Conteo cuadrado', `${c.number} · ${diff} unidades de diferencia`, diff ? 'critical' : 'info')
    await s.commit()
  },
  async approveCount(ctx: Ctx, input: { id: string }) {
    ownerOnly(ctx)
    const s = ctx.store
    const c = (await s.get<InventoryCount>('counts', input.id)) ?? fail('Conteo no encontrado')
    if (c.status !== 'por_aprobar') fail('Este conteo no está por aprobar')
    // The difference is applied against the stock at the moment of counting.
    c.lines.forEach(l => {
      const delta = (l.counted ?? 0) - l.expected
      if (delta) s.moveStock(l.variantId, c.branch, delta, 'ajuste', c.number, ctx.user.id)
    })
    s.put('counts', { ...c, status: 'aplicado', approvedBy: ctx.user.id, closedAt: now() })
    s.log(ctx.user.id, c.branch, 'Ajuste de inventario aprobado', c.number, 'warning')
    await s.commit()
  },
  async setPromotion(ctx: Ctx, input: { variantIds: string[]; pct: number; days: number }) {
    ownerOnly(ctx)
    const s = ctx.store
    const until = new Date(Date.now() + input.days * 864e5).toISOString()
    const touched = new Map<string, Product>()
    for (const id of input.variantIds) {
      const f = await s.findVariant(id)
      if (f) {
        f.variant.promoPct = input.pct
        f.variant.promoUntil = until
        touched.set(f.product.id, f.product)
      }
    }
    touched.forEach(p => s.put('products', p))
    s.log(ctx.user.id, null, 'Promoción activada', `${input.variantIds.length} productos con ${input.pct}% por ${input.days} días (tienda y web)`)
    await s.commit()
  },

  // ── Bank reconciliation ───────────────────────────────────
  bankLines: (ctx: Ctx) => ctx.store.all<BankLine>('bank_lines'),
  async matchBankLine(ctx: Ctx, id: string, ref: string) {
    ownerOnly(ctx)
    const s = ctx.store
    const l = (await s.get<BankLine>('bank_lines', id)) ?? fail('Movimiento no encontrado')
    s.put('bank_lines', { ...l, matchedWith: ref })
    s.log(ctx.user.id, null, 'Movimiento bancario conciliado', `${l.description} ↔ ${ref}`)
    await s.commit()
  },
  /** Bank statement lines pasted or uploaded by the owner (CSV from the bank). */
  async importBankLines(ctx: Ctx, lines: Omit<BankLine, 'id' | 'matchedWith'>[]) {
    ownerOnly(ctx)
    const s = ctx.store
    lines.forEach(l => s.put('bank_lines', { ...l, id: uid(), matchedWith: null } as BankLine))
    s.log(ctx.user.id, null, 'Extracto bancario cargado', `${lines.length} movimientos`)
    await s.commit()
  },

  // ── Payroll (electronic) ──────────────────────────────────
  async payroll(ctx: Ctx) {
    ownerOnly(ctx)
    const [employees, runs] = await Promise.all([ctx.store.all<Employee>('employees'), ctx.store.all<PayrollRun>('payroll_runs')])
    return { employees, runs }
  },
  async saveEmployee(ctx: Ctx, e: Employee) {
    ownerOnly(ctx)
    ctx.store.put('employees', { ...e, id: e.id || uid() })
    ctx.store.log(ctx.user.id, e.branch, 'Empleado guardado', e.name)
    await ctx.store.commit()
  },
  async runPayroll(ctx: Ctx, period: string) {
    ownerOnly(ctx)
    const s = ctx.store
    const [employees, runs] = await Promise.all([s.all<Employee>('employees'), s.all<PayrollRun>('payroll_runs', { ref: period })])
    for (const e of employees) {
      if (runs.some(r => r.employeeId === e.id)) continue
      const devengado = e.salary + e.transportAid
      const deducciones = Math.round(e.salary * 0.08)
      // Electronic payroll is sent once the provider is connected; until then it stays pending.
      s.put('payroll_runs', { id: uid(), period, employeeId: e.id, devengado, deducciones, neto: devengado - deducciones, cune: '', status: 'pendiente', createdAt: now() } as unknown as PayrollRun)
      s.put('expenses', {
        id: uid(),
        category: 'Nómina',
        description: `Nómina ${period} · ${e.name}`,
        amount: devengado,
        tax: 0,
        branch: e.branch,
        accountId: 'bancolombia',
        userId: ctx.user.id,
        at: now(),
      } satisfies Expense)
    }
    s.log(ctx.user.id, null, 'Nómina liquidada', `${period} · ${employees.length} empleados`)
    await s.commit()
  },

  /** Text of the end-of-day summary the owner receives on Telegram. */
  async dailySummary(ctx: Ctx) {
    const s = ctx.store
    // Colombia is UTC-5 all year.
    const day = (iso: string) => new Date(new Date(iso).getTime() - 5 * 36e5).toISOString().slice(0, 10)
    const today = day(now())
    const from = new Date(Date.now() - 2 * 864e5).toISOString()
    const [allSales, credit, expensesAll, receivables, { paymentMethods }] = await Promise.all([
      s.all<Sale>('sales', { from }),
      s.all<CreditMovement>('credit_movements', { from }),
      s.all<Expense>('expenses', { from }),
      s.all<Receivable>('receivables', { status: 'pendiente' }),
      settings(s),
    ])
    const sales = allSales.filter(x => day(x.createdAt) === today && x.status !== 'anulada')
    const branchTotal = (b: BranchId) => sales.filter(x => x.branch === b).reduce((a, x) => a + x.total, 0)
    const byMethod = new Map<string, number>()
    sales.forEach(x => x.payments.forEach(p => byMethod.set(p.methodId, (byMethod.get(p.methodId) ?? 0) + p.amount + p.surcharge)))
    const gross = sales.reduce((a, x) => a + x.subtotal - x.tax - x.cost, 0)
    const abonos = credit.filter(m => m.type === 'abono' && day(m.at) === today).reduce((a, m) => a + m.amount, 0)
    const expenses = expensesAll.filter(e => day(e.at) === today).reduce((a, e) => a + e.amount, 0)
    const returns = allSales.flatMap(x => x.creditNotes).filter(c => day(c.createdAt) === today)
    const soon = receivables.filter(r => r.dueDate.slice(0, 10) <= new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10)).reduce((a, r) => a + r.net, 0)
    const money = (n: number) => '$' + cop(n)
    const methods = [...byMethod.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([id, v]) => `  • ${paymentMethods.find(m => m.id === id)?.name ?? id}: ${money(v)}`)
      .join('\n')
    return [
      `📊 <b>Resumen del día · Lila Store</b>`,
      ``,
      `Armenia: <b>${money(branchTotal('armenia'))}</b>`,
      `Quimbaya: <b>${money(branchTotal('quimbaya'))}</b>`,
      `Total: <b>${money(branchTotal('armenia') + branchTotal('quimbaya'))}</b> en ${sales.length} ventas`,
      `Ganancia bruta estimada: ${money(gross)}`,
      ``,
      `<b>Por medio de pago</b>`,
      methods || '  • Sin ventas',
      ``,
      `Abonos de fiados: ${money(abonos)}`,
      `Gastos: ${money(expenses)}`,
      `Devoluciones: ${returns.length ? `${returns.length} por ${money(returns.reduce((a, c) => a + c.amount, 0))}` : 'ninguna'}`,
      `Addi y Sistecrédito consignan en 3 días: ${money(soon)}`,
    ].join('\n')
  },

  // ── Audit ──────────────────────────────────────────────────
  async audit(ctx: Ctx) {
    ownerOnly(ctx)
    return ctx.store.all('audit', { limit: 1500 })
  },
  /** Alerts after a moment, for the owner's bell (polled by the app). */
  async alertsSince(ctx: Ctx, since: string) {
    if (ctx.user.role !== 'owner') return []
    const events = await ctx.store.all<{ severity: string; action: string }>('audit', { from: since, limit: 50 })
    return events.filter(e => e.severity !== 'info' || e.action === 'Cierre de caja cuadrado')
  },

  // ── Users (owner) ──────────────────────────────────────────
  // Creating users and changing PINs live in auth.ts (they need hashing).
} satisfies Record<string, (ctx: Ctx, ...args: any[]) => unknown>

export type Ops = typeof ops
