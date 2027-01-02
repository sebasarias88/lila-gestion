import type {
  TransferCheck,
  Account,
  BankLine,
  Branch,
  BranchId,
  CashSession,
  CreditMovement,
  CreditNote,
  Customer,
  DocType,
  DrawerOpening,
  Employee,
  Expense,
  InventoryCount,
  MoneyMove,
  InvoicingSettings,
  Payment,
  PaymentMethod,
  PayrollRun,
  PriceList,
  Product,
  Purchase,
  PurchaseLine,
  Quote,
  Receivable,
  RefundMethod,
  Sale,
  SaleLine,
  Settlement,
  Supplier,
  SupplierPayment,
  ThirdPartyCollection,
  Transfer,
  User,
  WebOrder,
} from '../../src/lib/types'
import { cashAccountOf, cashSummaryOf } from '../../src/lib/ledger'
import { needsCheck } from '../../src/lib/transfers'
import { billPdf, createPayrollRange, factusConfigured, numberingRanges, payrollRanges } from '../dian/factus'
import { linkedLine } from '../webOrders'
import { sendCreditNoteToDian, sendPayrollToDian, sendToDian } from '../dian/provider'
import { defaultAccounts, defaultPaymentMethods } from './defaults'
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
/** The owner and the accountant (books, suppliers, money between accounts). */
const staffOnly = (ctx: Ctx) => {
  if (ctx.user.role !== 'owner' && ctx.user.role !== 'accountant') fail('Solo la dueña o la contadora pueden hacer esto')
}
const pad = (n: number) => String(n).padStart(4, '0')
const normalize = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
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
  // Methods and accounts added in later versions appear in systems set up before them.
  const methods = paymentMethods ?? []
  for (const m of defaultPaymentMethods) if (!methods.some(x => x.id === m.id) && (m.id === 'saldo' || m.id === 'proveedor')) methods.push(m)
  const accs = accounts ?? []
  for (const a of defaultAccounts) if (!accs.some(x => x.id === a.id) && a.id === 'caja-contadora') accs.push(a)
  return { accounts: accs, paymentMethods: methods, branches: branches ?? [], invoicing: invoicing! }
}

/** What each open invoice of a customer still owes, oldest first. Payments without an invoice count as credit in favor. */
async function customerInvoices(s: Store, customerId: string) {
  const moves = await s.all<CreditMovement>('credit_movements', { ref: customerId, order: 'asc' })
  const open = new Map<string, { ref: string; at: string; amount: number; paid: number }>()
  let unallocated = 0
  for (const m of moves) {
    if (m.type === 'cargo') {
      const cur = open.get(m.ref) ?? { ref: m.ref, at: m.at, amount: 0, paid: 0 }
      cur.amount += m.amount
      open.set(m.ref, cur)
    }
  }
  for (const m of moves) {
    if (m.type !== 'abono') continue
    const allocated = (m.allocations ?? []).reduce((a, x) => a + x.amount, 0)
    for (const a of m.allocations ?? []) {
      const inv = open.get(a.ref)
      if (inv) inv.paid += a.amount
    }
    unallocated += m.amount - allocated
  }
  const invoices = [...open.values()].map(i => ({ ...i, balance: i.amount - i.paid })).filter(i => i.balance > 0)
  const debt = invoices.reduce((a, i) => a + i.balance, 0)
  return { invoices, unallocated, debt, balance: debt - unallocated }
}

/** Splits a payment over the open invoices, oldest first (or the ones given first). */
function allocate(invoices: { ref: string; balance: number }[], amount: number, first: string[] = []) {
  const order = [...invoices].sort((a, b) => Number(first.includes(b.ref)) - Number(first.includes(a.ref)))
  const out: { ref: string; amount: number }[] = []
  let left = amount
  for (const inv of order) {
    if (left <= 0) break
    const take = Math.min(left, inv.balance)
    if (take > 0) out.push({ ref: inv.ref, amount: take })
    left -= take
  }
  return out
}

/** Pays a supplier's pending invoices, oldest first. Returns the allocations and saves the purchases. */
async function applyToSupplier(s: Store, supplierId: string, amount: number, purchaseIds: string[] = []) {
  const pending = (await s.all<Purchase>('purchases', { ref: supplierId, order: 'asc' })).filter(p => (p.status ?? 'pagada') !== 'pagada')
  pending.sort((a, b) => Number(purchaseIds.includes(b.id)) - Number(purchaseIds.includes(a.id)))
  const allocations: SupplierPayment['allocations'] = []
  let left = amount
  for (const p of pending) {
    if (left <= 0) break
    const owed = p.total - (p.paid ?? 0)
    const take = Math.min(owed, left)
    if (take <= 0) continue
    left -= take
    const paid = (p.paid ?? 0) + take
    s.put('purchases', { ...p, paid, status: paid >= p.total ? 'pagada' : 'parcial' })
    allocations.push({ purchaseId: p.id, invoiceNumber: p.invoiceNumber, amount: take })
  }
  return allocations
}

async function supplierPayment(
  ctx: Ctx,
  input: { supplierId: string; amount: number; accountId: string | null; fromCustomer?: SupplierPayment['fromCustomer']; purchaseIds?: string[]; note?: string },
) {
  const s = ctx.store
  const supplier = (await s.get<Supplier>('suppliers', input.supplierId)) ?? fail('Proveedor no encontrado')
  if (!(input.amount > 0)) fail('El pago debe ser mayor a cero')
  const payment: SupplierPayment = {
    id: uid(),
    number: `CE-${pad(await s.next('ce'))}`,
    supplierId: supplier.id,
    amount: Math.round(input.amount),
    accountId: input.accountId,
    fromCustomer: input.fromCustomer,
    allocations: await applyToSupplier(s, supplier.id, Math.round(input.amount), input.purchaseIds),
    note: input.note ?? '',
    userId: ctx.user.id,
    at: now(),
  }
  s.put('supplier_payments', payment)
  return { payment, supplier }
}

/** Open cash session of a branch (money moved through the register is tied to it). */
async function openSessionOf(s: Store, branch: BranchId) {
  return (await s.all<CashSession>('cash_sessions', { branch, status: 'abierta', limit: 1 }))[0] ?? null
}

async function moneyMove(ctx: Ctx, input: Omit<MoneyMove, 'id' | 'number' | 'userId' | 'at'> & { at?: string }) {
  const s = ctx.store
  if (!(input.amount > 0)) fail('El valor debe ser mayor a cero')
  if (input.from && input.from === input.to) fail('La cuenta de origen y la de destino son la misma')
  const move: MoneyMove = { ...input, amount: Math.round(input.amount), id: uid(), number: `MV-${pad(await s.next('move'))}`, userId: ctx.user.id, at: input.at ?? now() }
  s.put('money_moves', move)
  return move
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
      if (!input.customerId) fail(m.id === 'saldo' ? 'Para usar el saldo a favor hay que elegir el cliente' : 'Para fiar hay que elegir el cliente')
      const amount = p.amount + p.surcharge
      if (m.id === 'saldo') {
        // The credit in favor (from a return) pays this sale: the payments that made it now cover this invoice.
        // Only the credit in favor counts: what the customer owes on credit is never netted here (the owner decides that).
        const { unallocated } = await customerInvoices(s, input.customerId!)
        if (unallocated < amount - 1) fail(`El cliente solo tiene ${cop(Math.max(0, unallocated))} de saldo a favor`)
        s.put('credit_movements', {
          id: uid(),
          customerId: input.customerId!,
          type: 'cargo',
          amount,
          ref: number,
          methodId: 'saldo',
          branch: input.branch,
          userId: input.sellerId,
          at: now(),
        } satisfies CreditMovement)
        let left = amount
        for (const a of await s.all<CreditMovement>('credit_movements', { ref: input.customerId!, status: 'abono', order: 'asc' })) {
          const free = a.amount - (a.allocations ?? []).reduce((x, y) => x + y.amount, 0)
          if (free <= 0 || left <= 0) continue
          const take = Math.min(free, left)
          left -= take
          s.put('credit_movements', { ...a, allocations: [...(a.allocations ?? []), { ref: number, amount: take }] })
        }
      } else
        s.put('credit_movements', {
          id: uid(),
          customerId: input.customerId!,
          type: 'cargo',
          amount,
          ref: number,
          methodId: 'fiado',
          branch: input.branch,
          userId: input.sellerId,
          at: now(),
        } satisfies CreditMovement)
    }
    if (m.id === 'proveedor') {
      if (!p.supplierId) fail('Elige a qué proveedor le consignó el cliente')
      const customer = input.customerId ? await s.get<Customer>('customers', input.customerId) : null
      const { supplier } = await supplierPayment(ctx, {
        supplierId: p.supplierId!,
        amount: p.amount + p.surcharge,
        accountId: null,
        fromCustomer: { customerId: input.customerId, name: customer?.name ?? 'Consumidor final', ref: number },
        note: `El cliente consignó directo al proveedor por la venta ${number}`,
      })
      s.log(input.sellerId, input.branch, 'Cliente consignó a proveedor', `${number}: ${cop(p.amount + p.surcharge)} a ${supplier.name}`)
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
/** Payment methods and the code printed for each product (its first barcode or reference). */
async function dianContext(s: Store, lines: Sale['lines']) {
  const { paymentMethods } = await settings(s)
  const codes: Record<string, string> = {}
  for (const l of lines) {
    if (codes[l.variantId] !== undefined) continue
    const found = await s.findVariant(l.variantId).catch(() => null)
    codes[l.variantId] = found?.variant.barcodes?.[0] ?? ''
  }
  return { methods: paymentMethods, codes }
}

/** How a web order was paid, as a payment method of the system. */
function webPayment(method: string, amount: number, surcharge = 0): Payment {
  const m = method.toLowerCase()
  const id = m.includes('wompi') ? 'wompi' : m.includes('nequi') ? 'nequi' : m.includes('daviplata') ? 'daviplata' : m.includes('llave') || m.includes('bre-b') ? 'llave' : 'transferencia'
  const account = id === 'nequi' ? 'nequi' : id === 'daviplata' ? 'daviplata' : 'bancolombia'
  return { methodId: id, accountId: account, amount, surcharge }
}

async function validate(ctx: Ctx, sale: Sale) {
  if (sale.dianStatus !== 'pendiente' && sale.dianStatus !== 'rechazada') return sale
  const s = ctx.store
  const { invoicing } = await settings(s)
  const customer = sale.customerId ? await s.get<Customer>('customers', sale.customerId) : null
  const answer = await sendToDian(ctx.env, invoicing, sale, customer, await dianContext(s, sale.lines))
  const updated: Sale = {
    ...sale,
    dianStatus: answer.status,
    cufe: answer.cufe ?? sale.cufe,
    dianMessage: answer.message,
    ...(answer.number && { dianNumber: answer.number }),
    ...(answer.qr && { dianQr: answer.qr }),
    ...(answer.publicUrl && { dianUrl: answer.publicUrl }),
  } as Sale
  s.put('sales', updated)
  if (answer.status === 'rechazada') s.log(sale.sellerId, sale.branch, 'Documento rechazado por la DIAN', `${sale.number}: ${answer.message ?? 'sin detalle'}`, 'critical')
  await s.commit()
  return updated
}

const refundName: Record<RefundMethod, string> = {
  efectivo: 'efectivo de la caja',
  cuenta: 'transferencia',
  saldo: 'saldo a favor',
  fiado: 'descuenta del crédito',
  entidad: 'la entidad lo reversa',
}

/** Electronic credit note: it goes to the DIAN referencing the invoice it corrects. */
async function validateCreditNote(ctx: Ctx, saleId: string, creditNoteId: string) {
  const s = ctx.store
  const sale = (await s.get<Sale>('sales', saleId)) ?? fail('Venta no encontrada')
  const cn = sale.creditNotes.find(c => c.id === creditNoteId) ?? fail('Nota crédito no encontrada')
  if (cn.dianStatus !== 'pendiente' && cn.dianStatus !== 'rechazada') return cn
  const { invoicing } = await settings(s)
  const customer = sale.customerId ? await s.get<Customer>('customers', sale.customerId) : null
  const answer = await sendCreditNoteToDian(ctx.env, invoicing, sale, cn, customer, await dianContext(s, sale.lines))
  Object.assign(cn, { dianStatus: answer.status, cude: answer.cufe ?? cn.cude ?? null, dianMessage: answer.message, ...(answer.number && { dianNumber: answer.number }) })
  s.put('sales', sale)
  if (answer.status === 'rechazada') s.log(ctx.user.id, sale.branch, 'Nota crédito rechazada por la DIAN', `${cn.number}: ${answer.message ?? 'sin detalle'}`, 'critical')
  await s.commit()
  return cn
}

/** Everything that went through one cash session, with the lists the closing screen shows. */
async function cashSummary(s: Store, session: CashSession) {
  const where = { from: session.openedAt, to: session.closedAt ?? '9999' }
  const branchWhere = { ...where, branch: session.branch }
  const [sales, credit, collections, expenses, drawer, customers, purchases, supplierPayments, moneyMoves, settlementsList, { paymentMethods }] = await Promise.all([
    s.all<Sale>('sales', branchWhere),
    s.all<CreditMovement>('credit_movements', branchWhere),
    s.all<ThirdPartyCollection>('collections', branchWhere),
    s.all<Expense>('expenses', where),
    s.all<DrawerOpening>('drawer_openings', branchWhere),
    s.all<Customer>('customers'),
    s.all<Purchase>('purchases', where),
    s.all<SupplierPayment>('supplier_payments', where),
    s.all<MoneyMove>('money_moves', where),
    s.all<Settlement>('settlements', where),
    settings(s),
  ])
  // Returns made in this session can belong to older sales.
  const returnedSales = moneyMoves.filter(m => m.kind === 'devolucion').length
    ? (
        await s.db
          .prepare("SELECT s.data FROM sales s, json_each(s.data, '$.creditNotes') c WHERE json_extract(c.value, '$.createdAt') BETWEEN ? AND ?")
          .bind(where.from, where.to)
          .all<{ data: string }>()
      ).results.map(r => JSON.parse(r.data) as Sale)
    : []
  const allSales = [...sales, ...returnedSales.filter(x => !sales.some(y => y.id === x.id))]
  const data = { paymentMethods, sales, creditMovements: credit, collections, expenses, purchases, supplierPayments, moneyMoves, settlements: settlementsList }
  const totals = cashSummaryOf(session, { ...data, sales: allSales })
  const acc = cashAccountOf(session.branch)
  const customerName = (id: string) => customers.find(c => c.id === id)?.name ?? ''
  return {
    session,
    ...totals,
    salesCount: sales.length,
    salesTotal: sales.reduce((a, x) => a + x.total, 0),
    drawerOpenings: drawer.length,
    abonos: credit.filter(m => m.type === 'abono' && m.methodId !== 'nota_credito').map(a => ({ ...a, customer: customerName(a.customerId) })),
    collections,
    cashExpenses: expenses.filter(e => e.accountId === acc),
    moves: moneyMoves.filter(m => (m.from === acc || m.to === acc) && !m.atClose),
    supplierPayments: supplierPayments.filter(p => p.accountId === acc),
    returns: allSales.flatMap(x =>
      x.creditNotes.filter(c => (c.branch ?? x.branch) === session.branch && c.createdAt >= where.from && c.createdAt <= where.to).map(c => ({ ...c, saleNumber: x.number })),
    ),
    drawer,
  }
}

/**
 * Deletes products: they leave the catalog and the register, their units leave the inventory as
 * an adjustment in the Kardex and their barcodes are freed. Old sales, purchases and reports keep
 * their names: nothing is erased from the history.
 */
async function removeProducts(ctx: Ctx, productIds: string[], reasonIn: string) {
  const s = ctx.store
  const reason = reasonIn?.trim() || 'Producto eliminado'
  const products: Product[] = []
  for (const id of new Set(productIds)) {
    const p = (await s.get<Product>('products', id)) ?? fail('Producto no encontrado')
    if (p.isService) fail(`${p.name} no se puede eliminar`)
    if (!p.archived) products.push(p)
  }
  await s.preloadVariants(products.flatMap(p => p.variants.map(v => v.id)))
  let units = 0
  for (const p of products) {
    let own = 0
    for (const v of p.variants) {
      const found = await s.findVariant(v.id)
      for (const branch of ['armenia', 'quimbaya'] as BranchId[]) {
        const qty = found?.variant.stock[branch] ?? 0
        if (qty !== 0) {
          s.moveStock(v.id, branch, -qty, 'ajuste', `Eliminado · ${reason}`, ctx.user.id)
          own += qty
        }
      }
      s.raw(s.db.prepare('DELETE FROM barcodes WHERE variant_id = ?').bind(v.id))
    }
    units += own
    s.put('products', { ...p, archived: true, archivedAt: now(), variants: p.variants.map(v => ({ ...v, barcodes: [] })) })
    s.log(ctx.user.id, null, 'Producto eliminado', `${p.name}${own ? ` · ${own} unidades salieron del inventario` : ''} · ${reason}`, 'warning')
  }
  await s.commit()
  return { products: products.length, units }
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
  products: (ctx: Ctx) => ctx.store.catalogRaw(),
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
   * Deletes a product (duplicates, products no longer sold). It leaves the catalog and the
   * register, its units leave the inventory as an adjustment in the Kardex and its barcodes are
   * freed for another product. Old sales, purchases and reports keep its name: nothing is erased
   * from the history.
   */
  async deleteProduct(ctx: Ctx, input: { productId: string; reason: string }) {
    ownerOnly(ctx)
    const r = await removeProducts(ctx, [input.productId], input.reason)
    return { units: r.units }
  },
  /** Several products at once (from the inventory list, for example a whole brand). */
  async deleteProducts(ctx: Ctx, input: { productIds: string[]; reason: string }) {
    ownerOnly(ctx)
    if (!input.productIds.length) fail('No elegiste productos')
    if (input.productIds.length > 40) fail('Elimina máximo 40 productos por vez')
    return removeProducts(ctx, input.productIds, input.reason)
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
  /**
   * Opening stock (from Alegra's "Valor de inventario" per warehouse). It SETS the quantity of each
   * product in each branch (loading the same file twice gives the same result) and writes the
   * difference in the kardex as "inicial". With a cost, the average cost from Alegra replaces the one
   * of the catalog.
   */
  async loadStock(ctx: Ctx, lines: { variantId: string; branch: BranchId; qty: number; cost?: number }[]) {
    ownerOnly(ctx)
    if (!Array.isArray(lines) || lines.length > 300) fail('Envía máximo 300 líneas por vez')
    const s = ctx.store
    const ids = [...new Set(lines.map(l => l.variantId))]
    const current = new Map<string, number>()
    for (let i = 0; i < ids.length; i += 90) {
      const part = ids.slice(i, i + 90)
      const rows = await s.db
        .prepare(`SELECT variant_id, branch, qty FROM stock WHERE variant_id IN (${part.map(() => '?').join(',')})`)
        .bind(...part)
        .all<{ variant_id: string; branch: BranchId; qty: number }>()
      for (const r of rows.results) current.set(`${r.variant_id}|${r.branch}`, r.qty)
    }
    await s.preloadVariants(ids)
    const touched = new Map<string, Product>()
    let moved = 0
    for (const l of lines) {
      const found = await s.findVariant(l.variantId)
      if (!found || found.product.isService) continue
      const qty = Math.max(0, Math.round(l.qty))
      if (!current.has(`${l.variantId}|armenia`) && !current.has(`${l.variantId}|quimbaya`)) {
        s.initStock(l.variantId, {})
        current.set(`${l.variantId}|armenia`, 0)
        current.set(`${l.variantId}|quimbaya`, 0)
      }
      const before = current.get(`${l.variantId}|${l.branch}`) ?? 0
      if (qty !== before) {
        s.moveStock(l.variantId, l.branch, qty - before, 'inicial', 'Inventario inicial (Alegra)', ctx.user.id)
        current.set(`${l.variantId}|${l.branch}`, qty)
        moved++
      }
      if (l.cost && l.cost > 0 && Math.round(l.cost) !== found.variant.cost) {
        found.variant.cost = Math.round(l.cost)
        touched.set(found.product.id, found.product)
      }
    }
    touched.forEach(p => s.put('products', p))
    s.log(ctx.user.id, null, 'Inventario inicial cargado', `${lines.length} líneas, ${moved} cantidades cambiadas, ${touched.size} costos actualizados`)
    await s.commit()
    return { moved, costs: touched.size }
  },
  kardex: (ctx: Ctx, variantId: string) => ctx.store.allRaw('kardex', { ref: variantId }),

  // ── Sales ──────────────────────────────────────────────────
  sales: (ctx: Ctx) => ctx.store.allRaw('sales'),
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
  // ── Electronic invoicing provider (Factus) ─────────────────
  /** Which provider and environment this deployment talks to (shown in Configuración). */
  factusStatus: (ctx: Ctx) => {
    staffOnly(ctx)
    const env = ctx.env
    const url = env.FACTUS_BASE_URL ?? ''
    return {
      mode: env.DIAN_MODE === 'live' ? 'live' : 'simulated',
      configured: factusConfigured(env),
      environment: !url ? null : /sandbox/.test(url) ? 'pruebas' : 'produccion',
    }
  },
  /** Active numbering ranges at Factus, to choose the invoice and credit-note ranges. */
  async factusRanges(ctx: Ctx) {
    ownerOnly(ctx)
    if (!factusConfigured(ctx.env)) fail('Factus no está configurado: faltan las credenciales')
    return numberingRanges(ctx.env)
  },
  /** Payroll numbering ranges at Factus (electronic payroll). */
  async factusPayrollRanges(ctx: Ctx) {
    ownerOnly(ctx)
    if (!factusConfigured(ctx.env)) fail('Factus no está configurado: faltan las credenciales')
    return payrollRanges(ctx.env)
  },
  /** Creates the payroll range at Factus (it needs no DIAN resolution). */
  async createFactusPayrollRange(ctx: Ctx, prefix: string) {
    ownerOnly(ctx)
    if (!factusConfigured(ctx.env)) fail('Factus no está configurado: faltan las credenciales')
    const clean = prefix.trim().toUpperCase()
    if (!/^[A-Z0-9]{1,4}$/.test(clean)) fail('El prefijo debe tener de 1 a 4 letras o números')
    const r = await createPayrollRange(ctx.env, clean)
    ctx.store.log(ctx.user.id, null, 'Rango de nómina creado en Factus', `Prefijo ${clean}`)
    await ctx.store.commit()
    return r
  },
  /** PDF of an accepted electronic invoice, generated by Factus (Base64). */
  async saleDianPdf(ctx: Ctx, saleId: string) {
    const sale = (await ctx.store.get<Sale>('sales', saleId)) ?? fail('Venta no encontrada')
    if (!sale.dianNumber || !factusConfigured(ctx.env)) fail('Esta venta no tiene factura electrónica de Factus')
    return billPdf(ctx.env, sale.dianNumber!)
  },
  /** Finds a sale by its number (the one printed on the invoice the customer brings) or its CUFE. */
  async findSale(ctx: Ctx, code: string) {
    const c = code.trim().toUpperCase()
    if (!c) return null
    const byNumber = await ctx.store.all<Sale>('sales', { ref: c, limit: 1 })
    if (byNumber[0]) return byNumber[0]
    // The official number printed by Factus (e.g. LILA1234).
    const byDian = await ctx.store.db.prepare("SELECT data FROM sales WHERE json_extract(data, '$.dianNumber') = ? LIMIT 1").bind(c).first<{ data: string }>()
    if (byDian) return JSON.parse(byDian.data) as Sale
    const row = await ctx.store.db.prepare("SELECT data FROM sales WHERE json_extract(data, '$.cufe') = ? LIMIT 1").bind(code.trim().toLowerCase()).first<{ data: string }>()
    return row ? (JSON.parse(row.data) as Sale) : null
  },
  /**
   * Return of products: always through a credit note (an electronic invoice is never deleted).
   * The money goes back the way the owner chooses: cash from the register, a transfer, credit in favor
   * for an exchange, lowering a "fiado", or the entity (Addi/Sistecrédito) reverses it.
   */
  async returnSale(
    ctx: Ctx,
    input: {
      saleId: string
      lines: { variantId: string; qty: number }[]
      reason: string
      approvedBy: string
      branch?: BranchId
      refund?: { method: RefundMethod; accountId?: string; amount: number }[]
      customerId?: string | null
      online?: boolean
    },
  ) {
    checkApproval(ctx, input.approvedBy)
    const s = ctx.store
    const sale = (await s.get<Sale>('sales', input.saleId)) ?? fail('Venta no encontrada')
    const branch = input.branch ?? (ctx.user.role === 'owner' ? sale.branch : (ctx.user.branch ?? sale.branch))
    if (!input.reason?.trim()) fail('Escribe el motivo de la devolución')
    const amount = input.lines.reduce((a, l) => {
      const line = sale.lines.find(x => x.variantId === l.variantId) ?? fail('Ese producto no está en la venta')
      const returned = sale.creditNotes
        .flatMap(c => c.lines)
        .filter(x => x.variantId === l.variantId)
        .reduce((n, x) => n + x.qty, 0)
      if (l.qty <= 0 || returned + l.qty > line.qty) fail(`No se pueden devolver más unidades de las vendidas (${line.name})`)
      return a + line.unitPrice * l.qty
    }, 0)
    // Without a choice, the money goes back the way it came in.
    const firstMethod = sale.payments[0]?.methodId ?? 'efectivo'
    const { paymentMethods } = await settings(s)
    const kindOf = (id: string) => paymentMethods.find(m => m.id === id)?.kind
    const defaultRefund: RefundMethod = firstMethod === 'efectivo' ? 'efectivo' : kindOf(firstMethod) === 'fiado' ? 'fiado' : kindOf(firstMethod) === 'entidad' ? 'entidad' : 'cuenta'
    const refund = input.refund?.length
      ? input.refund
      : [{ method: defaultRefund, amount, accountId: defaultRefund === 'cuenta' ? (sale.payments[0]?.accountId ?? paymentMethods.find(m => m.id === firstMethod)?.accountId ?? undefined) : undefined }]
    const refundTotal = refund.reduce((a, r) => a + r.amount, 0)
    if (Math.abs(refundTotal - amount) > 1) fail(`La devolución del dinero (${cop(refundTotal)}) no suma el valor de la nota crédito (${cop(amount)})`)
    const customerId = input.customerId ?? sale.customerId
    const returnedBefore = sale.creditNotes.reduce((a, c) => a + c.amount, 0)
    // Electronic sale (invoice or POS) → credit note "NC" to the DIAN; internal sale → internal return "DEV".
    const number = sale.docType === 'interna' ? `DEV${await s.next('dev')}` : `NC${await s.next('nc')}`
    const cn: CreditNote = {
      id: uid(),
      number,
      reason: input.reason.trim(),
      amount,
      lines: input.lines,
      createdAt: now(),
      approvedBy: input.approvedBy,
      refund,
      dianStatus: sale.docType === 'interna' ? 'no_aplica' : 'pendiente',
      cude: null,
      userId: ctx.user.id,
      branch,
    }
    for (const r of refund) {
      if (!(r.amount > 0)) continue
      if (r.method === 'efectivo' || r.method === 'cuenta') {
        const from = r.method === 'efectivo' ? cashAccountOf(branch) : (r.accountId ?? fail('Elige la cuenta desde donde se devuelve el dinero'))
        const session = r.method === 'efectivo' ? await openSessionOf(s, branch) : null
        await moneyMove(ctx, { kind: 'devolucion', from, to: null, amount: r.amount, note: `Devolución ${number} de ${sale.number}`, branch, sessionId: session?.id })
      }
      if (r.method === 'saldo' || r.method === 'fiado') {
        if (!customerId) fail(r.method === 'saldo' ? 'Para dejar saldo a favor hay que elegir el cliente' : 'Esta venta no tiene cliente')
        const { invoices } = await customerInvoices(s, customerId!)
        // "fiado": first lowers this same invoice; "saldo": stays free for the next purchase.
        const allocations =
          r.method === 'fiado'
            ? allocate(
                invoices.filter(i => i.ref === sale.number),
                r.amount,
              )
            : []
        s.put('credit_movements', {
          id: uid(),
          customerId: customerId!,
          type: 'abono',
          amount: r.amount,
          ref: number,
          methodId: 'nota_credito',
          allocations,
          branch,
          userId: ctx.user.id,
          at: now(),
        } satisfies CreditMovement)
      }
    }
    sale.creditNotes.push(cn)
    sale.status = returnedBefore + amount >= sale.subtotal ? 'anulada' : 'devolucion_parcial'
    s.put('sales', sale)
    input.lines.forEach(l => s.moveStock(l.variantId, branch, l.qty, 'devolucion', number, ctx.user.id))
    // Addi / Sistecrédito: what they still owe for this sale goes down (they reverse it on their side).
    if (refund.some(r => r.method === 'entidad'))
      for (const r of await s.all<Receivable>('receivables', { ref: sale.id, status: 'pendiente' })) {
        const share = refund.filter(x => x.method === 'entidad').reduce((a, x) => a + x.amount, 0)
        const gross = Math.max(0, r.gross - share)
        if (gross === 0) s.put('receivables', { ...r, status: 'anulada' })
        else {
          const ratio = gross / r.gross
          const commission = Math.round(r.commission * ratio)
          const commissionTax = Math.round(r.commissionTax * ratio)
          s.put('receivables', { ...r, gross, commission, commissionTax, net: gross - commission - commissionTax })
        }
      }
    s.log(
      ctx.user.id,
      branch,
      sale.status === 'anulada' ? 'Venta anulada' : 'Devolución parcial',
      `${sale.number} → ${number} por ${cop(amount)} (${refund.map(r => refundName[r.method]).join(', ')}). Motivo: ${input.reason}`,
      'warning',
    )
    await s.commit()
    if (input.online !== false && cn.dianStatus === 'pendiente') return (await validateCreditNote(ctx, sale.id, cn.id)).dianNumber ?? number
    return number
  },
  /** Sends a credit note again (made without internet or rejected). */
  async resendCreditNote(ctx: Ctx, saleId: string, creditNoteId: string) {
    return validateCreditNote(ctx, saleId, creditNoteId)
  },

  // ── Quotes ─────────────────────────────────────────────────
  quotes: (ctx: Ctx) => ctx.store.allRaw('quotes'),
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
  /** Edits a quote in place: same number, new products, prices, customer and validity. */
  async updateQuote(ctx: Ctx, input: { id: string; customerId: string | null; customerName: string; priceList: PriceList; lines: SaleLine[]; validDays: number }) {
    const s = ctx.store
    const old = (await s.get<Quote>('quotes', input.id)) ?? fail('Cotización no encontrada')
    if (old.status === 'convertida') fail(`${old.number} ya se pasó a venta y no se puede editar`)
    if (!input.lines.length) fail('La cotización debe tener al menos un producto')
    const q: Quote = {
      ...old,
      customerId: input.customerId,
      customerName: input.customerName || old.customerName,
      priceList: input.priceList,
      lines: input.lines,
      total: input.lines.reduce((a, l) => a + l.unitPrice * l.qty, 0),
      validUntil: new Date(Date.now() + input.validDays * 864e5).toISOString(),
      status: 'abierta',
      updatedAt: now(),
    }
    s.put('quotes', q)
    s.log(ctx.user.id, null, 'Cotización editada', `${q.number} para ${q.customerName}: $${cop(old.total)} → $${cop(q.total)}`)
    await s.commit()
    return q
  },

  // ── Transfers ──────────────────────────────────────────────
  transfers: (ctx: Ctx) => ctx.store.allRaw('transfers'),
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

  // ── Suppliers and purchases ────────────────────────────────
  suppliers: async (ctx: Ctx) => (await ctx.store.all<Supplier>('suppliers')).sort((a, b) => a.name.localeCompare(b.name, 'es')),
  async saveSupplier(ctx: Ctx, input: Omit<Supplier, 'id'> & { id?: string }) {
    staffOnly(ctx)
    const s = ctx.store
    if (!input.name?.trim()) fail('Escribe el nombre del proveedor')
    const nit = (input.nit ?? '').replace(/[^\dA-Za-z-]/g, '')
    if (nit) {
      const same = (await s.all<Supplier>('suppliers', { ref: nit })).find(x => x.id !== input.id)
      if (same) fail(`Ya existe un proveedor con ese NIT: ${same.name}`)
    }
    const supplier: Supplier = {
      id: input.id || uid(),
      name: input.name.trim(),
      nit,
      phone: input.phone ?? '',
      email: input.email ?? '',
      city: input.city ?? '',
      bankInfo: input.bankInfo ?? '',
      creditDays: Math.max(0, Number(input.creditDays) || 0),
      notes: input.notes ?? '',
      active: input.active ?? true,
    }
    s.put('suppliers', supplier)
    s.log(ctx.user.id, null, input.id ? 'Proveedor modificado' : 'Proveedor creado', `${supplier.name}${nit ? ` · NIT ${nit}` : ''}`)
    await s.commit()
    return supplier
  },
  purchases: (ctx: Ctx) => ctx.store.allRaw('purchases'),
  /**
   * Supplier invoice in. The freight is split over the units and added to each unit's cost,
   * so the real cost (and the margin) of every product includes what it cost to bring it.
   * Paid in cash ("contado") it leaves the chosen account now; on credit it stays as a debt.
   */
  async createPurchase(
    ctx: Ctx,
    input: {
      supplierId: string
      invoiceNumber: string
      branch: BranchId
      lines: PurchaseLine[]
      source: 'xml' | 'manual'
      freight?: { amount: number; paidTo: 'proveedor' | 'transportadora'; carrier?: string; accountId?: string }
      payment: { type: 'contado' | 'credito'; accountId?: string | null; dueDays?: number }
    },
  ) {
    staffOnly(ctx)
    const s = ctx.store
    const supplier = (await s.get<Supplier>('suppliers', input.supplierId)) ?? fail('Elige el proveedor')
    if (!input.invoiceNumber?.trim()) fail('Escribe el número de la factura del proveedor')
    if (!input.lines.length) fail('La compra no tiene productos')
    const dup = (await s.all<Purchase>('purchases', { ref: supplier.id })).find(p => p.invoiceNumber.trim().toUpperCase() === input.invoiceNumber.trim().toUpperCase())
    if (dup) fail(`La factura ${input.invoiceNumber} de ${supplier.name} ya está ingresada`)
    const freight = input.freight && input.freight.amount > 0 ? { ...input.freight, amount: Math.round(input.freight.amount) } : undefined
    if (freight?.paidTo === 'transportadora' && !freight.accountId) fail('Elige de qué cuenta salió el dinero del flete')
    const units = input.lines.reduce((a, l) => a + l.qty, 0)
    if (units <= 0 || input.lines.some(l => !(l.qty > 0) || l.unitCost < 0)) fail('Revisa las cantidades y los costos')
    const freightUnit = freight ? freight.amount / units : 0
    const lines = input.lines.map(l => ({ ...l, freightUnit: Math.round(freightUnit * 100) / 100 }))
    const subtotal = Math.round(lines.reduce((a, l) => a + l.unitCost * l.qty, 0))
    const tax = Math.round(lines.reduce((a, l) => a + (l.unitCost * l.qty * l.taxRate) / 100, 0))
    const total = subtotal + tax + (freight?.paidTo === 'proveedor' ? freight.amount : 0)
    const credit = input.payment.type === 'credito'
    if (!credit && !input.payment.accountId) fail('Elige de qué cuenta salió el pago')
    const pu: Purchase = {
      id: uid(),
      supplierId: supplier.id,
      supplier: supplier.name,
      supplierNit: supplier.nit,
      invoiceNumber: input.invoiceNumber.trim(),
      branch: input.branch,
      lines,
      subtotal,
      tax,
      total,
      source: input.source,
      createdAt: now(),
      userId: ctx.user.id,
      freight,
      dueDate: new Date(Date.now() + (credit ? (input.payment.dueDays ?? supplier.creditDays) : 0) * 864e5).toISOString(),
      paid: 0,
      status: 'pendiente',
    }
    s.put('purchases', pu)
    const touched = new Map<string, Product>()
    const priceChanges: string[] = []
    for (const l of lines) {
      const found = await s.findVariant(l.variantId)
      if (found) {
        // Weighted average cost, with the freight inside.
        const landed = l.unitCost + freightUnit
        const totalQty = Math.max(found.variant.stock.armenia + found.variant.stock.quimbaya, 0)
        found.variant.cost = Math.round((found.variant.cost * totalQty + landed * l.qty) / (totalQty + l.qty))
        if (l.priceRetail && l.priceRetail !== found.variant.priceRetail) {
          priceChanges.push(`${l.name}: detal ${cop(found.variant.priceRetail)} → ${cop(l.priceRetail)}`)
          found.variant.priceRetail = Math.round(l.priceRetail)
        }
        if (l.priceWholesale && l.priceWholesale !== found.variant.priceWholesale) found.variant.priceWholesale = Math.round(l.priceWholesale)
        found.variant.stock[input.branch] += l.qty // later lines of the same product see this purchase
        touched.set(found.product.id, found.product)
      }
      s.moveStock(l.variantId, input.branch, l.qty, 'compra', input.invoiceNumber, ctx.user.id)
    }
    touched.forEach(p => s.put('products', p))
    s.log(
      ctx.user.id,
      input.branch,
      'Compra ingresada',
      `${supplier.name} · ${pu.invoiceNumber} · ${cop(total)}${freight ? ` · flete ${cop(freight.amount)} repartido en ${units} unidades` : ''} · ${credit ? 'a crédito' : 'de contado'}`,
    )
    if (priceChanges.length) s.log(ctx.user.id, null, 'Precios actualizados en la compra', priceChanges.slice(0, 8).join('; '))
    await s.commit()
    if (!credit) {
      await supplierPayment(ctx, { supplierId: supplier.id, amount: total, accountId: input.payment.accountId!, purchaseIds: [pu.id], note: `Pago de contado factura ${pu.invoiceNumber}` })
      await s.commit()
    }
    return pu
  },
  /**
   * Corrects a supplier invoice entered with a mistake (number, quantities, costs, IVA, freight
   * or due date). Stock moves only by the difference, the average cost is recalculated as if
   * the purchase had been entered right, and the journal and IVA follow by themselves because
   * they are built from the purchase. What was already paid stays paid.
   */
  async updatePurchase(
    ctx: Ctx,
    input: {
      id: string
      invoiceNumber: string
      lines: PurchaseLine[]
      freight?: { amount: number; paidTo: 'proveedor' | 'transportadora'; carrier?: string; accountId?: string }
      dueDate?: string
      reason: string
    },
  ) {
    staffOnly(ctx)
    const s = ctx.store
    const old = (await s.get<Purchase>('purchases', input.id)) ?? fail('Compra no encontrada')
    const invoiceNumber = input.invoiceNumber?.trim() || fail('Escribe el número de la factura del proveedor')
    if (!input.reason?.trim()) fail('Escribe qué se corrigió')
    if (!input.lines.length) fail('La compra no tiene productos')
    if (invoiceNumber.toUpperCase() !== old.invoiceNumber.trim().toUpperCase() && old.supplierId) {
      const dup = (await s.all<Purchase>('purchases', { ref: old.supplierId })).find(p => p.id !== old.id && p.invoiceNumber.trim().toUpperCase() === invoiceNumber.toUpperCase())
      if (dup) fail(`La factura ${invoiceNumber} de ${old.supplier} ya está ingresada`)
    }
    const freight = input.freight && input.freight.amount > 0 ? { ...input.freight, amount: Math.round(input.freight.amount) } : undefined
    if (freight?.paidTo === 'transportadora' && !freight.accountId) fail('Elige de qué cuenta salió el dinero del flete')
    const units = input.lines.reduce((a, l) => a + l.qty, 0)
    if (units <= 0 || input.lines.some(l => !(l.qty > 0) || l.unitCost < 0 || l.taxRate < 0)) fail('Revisa las cantidades, los costos y el IVA')
    const freightUnit = freight ? freight.amount / units : 0
    const lines = input.lines.map(l => ({ ...l, freightUnit: Math.round(freightUnit * 100) / 100 }))
    const subtotal = Math.round(lines.reduce((a, l) => a + l.unitCost * l.qty, 0))
    const tax = Math.round(lines.reduce((a, l) => a + (l.unitCost * l.qty * l.taxRate) / 100, 0))
    const total = subtotal + tax + (freight?.paidTo === 'proveedor' ? freight.amount : 0)
    const paid = old.paid ?? (old.status === 'pagada' || !old.status ? old.total : 0)
    if (paid > total + 1) fail(`A esta factura ya se le pagaron ${cop(paid)}. El total corregido no puede quedar por debajo de eso.`)

    // Undo the old lines and apply the new ones on the same variant objects.
    const cache = new Map<string, Awaited<ReturnType<typeof s.findVariant>>>()
    const variantOf = async (id: string) => {
      if (!cache.has(id)) cache.set(id, await s.findVariant(id))
      return cache.get(id)
    }
    const delta = new Map<string, number>()
    for (const l of old.lines) {
      delta.set(l.variantId, (delta.get(l.variantId) ?? 0) - l.qty)
      const found = await variantOf(l.variantId)
      if (!found) continue
      const landed = l.unitCost + (l.freightUnit ?? 0)
      const totalQty = Math.max(found.variant.stock.armenia + found.variant.stock.quimbaya, 0)
      const rest = totalQty - l.qty
      const back = rest > 0 ? Math.round((found.variant.cost * totalQty - landed * l.qty) / rest) : found.variant.cost
      if (back > 0) found.variant.cost = back
      found.variant.stock[old.branch] -= l.qty
    }
    for (const l of lines) {
      delta.set(l.variantId, (delta.get(l.variantId) ?? 0) + l.qty)
      const found = await variantOf(l.variantId)
      if (!found) continue
      const landed = l.unitCost + freightUnit
      const totalQty = Math.max(found.variant.stock.armenia + found.variant.stock.quimbaya, 0)
      found.variant.cost = Math.round((found.variant.cost * totalQty + landed * l.qty) / (totalQty + l.qty))
      found.variant.stock[old.branch] += l.qty
    }
    const products = new Map<string, Product>()
    for (const found of cache.values()) if (found) products.set(found.product.id, found.product)
    products.forEach(p => s.put('products', p))
    for (const [variantId, qty] of delta) if (qty !== 0) s.moveStock(variantId, old.branch, qty, 'compra', `${invoiceNumber} (corrección)`, ctx.user.id)

    const pu: Purchase = {
      ...old,
      invoiceNumber,
      lines,
      subtotal,
      tax,
      total,
      freight,
      dueDate: input.dueDate || old.dueDate,
      paid,
      status: paid >= total ? 'pagada' : paid > 0 ? 'parcial' : 'pendiente',
      edits: [
        ...(old.edits ?? []),
        { at: now(), userId: ctx.user.id, reason: input.reason.trim(), before: { invoiceNumber: old.invoiceNumber, subtotal: old.subtotal, tax: old.tax, total: old.total } },
      ],
    }
    s.put('purchases', pu)
    s.log(
      ctx.user.id,
      old.branch,
      'Compra corregida',
      `${old.supplier} · ${old.invoiceNumber}${invoiceNumber !== old.invoiceNumber ? ` → ${invoiceNumber}` : ''} · total ${cop(old.total)} → ${cop(total)} · IVA ${cop(old.tax)} → ${cop(tax)} · ${input.reason.trim()}`,
    )
    await s.commit()
    return pu
  },
  supplierPayments: (ctx: Ctx) => ctx.store.allRaw('supplier_payments'),
  /** Comprobante de egreso: pays a supplier from an account, a credit card, or records that a customer paid it directly. */
  async paySupplier(
    ctx: Ctx,
    input: { supplierId: string; amount: number; accountId: string | null; purchaseIds?: string[]; note?: string; fromCustomer?: { customerId: string | null; name: string; ref: string } },
  ) {
    staffOnly(ctx)
    if (!input.accountId && !input.fromCustomer) fail('Elige de dónde salió el dinero')
    const { accounts } = await settings(ctx.store)
    if (input.accountId && !accounts.some(a => a.id === input.accountId)) fail('Cuenta no encontrada')
    const { payment, supplier } = await supplierPayment(ctx, input)
    const from = input.fromCustomer ? `consignación del cliente ${input.fromCustomer.name}` : accounts.find(a => a.id === input.accountId)?.name
    ctx.store.log(ctx.user.id, null, 'Pago a proveedor', `${payment.number} · ${supplier.name} · ${cop(payment.amount)} desde ${from}`)
    await ctx.store.commit()
    return payment
  },

  // ── Money between accounts ─────────────────────────────────
  moneyMoves: (ctx: Ctx) => ctx.store.allRaw('money_moves'),
  /**
   * Transfer between accounts, owner's withdrawal, contribution, or credit card payment.
   * Taking money out of a branch register needs the owner (or her PIN).
   */
  async moveMoney(ctx: Ctx, input: { kind: MoneyMove['kind']; from: string | null; to: string | null; amount: number; note: string; approvedBy?: string | null }) {
    const s = ctx.store
    const { accounts } = await settings(s)
    const acc = (id: string | null) => (id ? (accounts.find(a => a.id === id) ?? fail('Cuenta no encontrada')) : null)
    const from = acc(input.from)
    const to = acc(input.to)
    const branchOfCash = (a: typeof from) => (a && (a.id === 'caja-armenia' || a.id === 'caja-quimbaya') ? (a.id.slice(5) as BranchId) : null)
    const branch = branchOfCash(from) ?? branchOfCash(to)
    if (ctx.user.role === 'seller') {
      if (input.kind !== 'retiro' || !branch) fail('Solo la dueña o la contadora pueden mover dinero entre cuentas')
      checkApproval(ctx, input.approvedBy ?? null)
      if (!input.approvedBy) fail('Falta la autorización de la dueña con su PIN')
    }
    if (input.kind === 'pago_tarjeta' && to?.type !== 'tarjeta') fail('Elige la tarjeta de crédito que se paga')
    if (input.kind === 'retiro' && !from) fail('Elige de dónde sale el dinero')
    if (input.kind === 'aporte' && !to) fail('Elige a qué cuenta entra el dinero')
    if (input.kind === 'traslado' && (!from || !to)) fail('Elige la cuenta de origen y la de destino')
    const session = branch ? await openSessionOf(s, branch) : null
    const move = await moneyMove(ctx, { kind: input.kind, from: from?.id ?? null, to: to?.id ?? null, amount: input.amount, note: input.note?.trim() ?? '', branch, sessionId: session?.id })
    const name = {
      traslado: 'Traslado entre cuentas',
      retiro: 'Retiro de dinero',
      aporte: 'Aporte de dinero',
      pago_tarjeta: 'Pago de tarjeta de crédito',
      ajuste: 'Ajuste de dinero',
      devolucion: 'Devolución',
    }[input.kind]
    s.log(
      ctx.user.id,
      branch,
      name,
      `${move.number} · ${cop(move.amount)}${from ? ` de ${from.name}` : ''}${to ? ` a ${to.name}` : ''}${move.note ? ` · ${move.note}` : ''}`,
      input.kind === 'retiro' ? 'warning' : 'info',
    )
    await s.commit()
    return move
  },
  async updateAccount(ctx: Ctx, id: string, patch: { name?: string; openingBalance?: number }) {
    staffOnly(ctx)
    const s = ctx.store
    const { accounts } = await settings(s)
    const a = accounts.find(x => x.id === id) ?? fail('Cuenta no encontrada')
    if (patch.name?.trim()) a.name = patch.name.trim()
    if (patch.openingBalance !== undefined) a.openingBalance = Math.round(patch.openingBalance)
    s.putSetting('accounts', accounts)
    s.log(ctx.user.id, null, 'Cuenta modificada', `${a.name}${patch.openingBalance !== undefined ? ` · saldo inicial ${cop(a.openingBalance ?? 0)}` : ''}`)
    await s.commit()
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
  creditMovements: (ctx: Ctx) => ctx.store.allRaw('credit_movements'),
  /** Open invoices of one customer with what each still owes. */
  customerCredit: (ctx: Ctx, customerId: string) => customerInvoices(ctx.store, customerId),
  /**
   * Payment of a customer's credit. By default it covers the oldest invoices first (one payment
   * for the whole debt); the invoices chosen in `refs` are covered first.
   */
  async addCreditPayment(ctx: Ctx, input: { customerId: string; amount: number; methodId: string; branch: BranchId; refs?: string[]; accountId?: string; supplierId?: string }) {
    const s = ctx.store
    if (!(input.amount > 0)) fail('El abono debe ser mayor a cero')
    const c = (await s.get<Customer>('customers', input.customerId)) ?? fail('Cliente no encontrado')
    const { invoices, debt } = await customerInvoices(s, input.customerId)
    if (input.amount > debt + 1) fail(`El abono es mayor que la deuda (${cop(debt)})`)
    const allocations = allocate(invoices, Math.round(input.amount), input.refs)
    const id = uid()
    const number = `RC${await s.next('rc')}`
    s.put('credit_movements', {
      id,
      customerId: input.customerId,
      type: 'abono',
      amount: Math.round(input.amount),
      ref: allocations.length === 1 ? allocations[0].ref : 'Abono',
      number,
      methodId: input.methodId,
      accountId: input.accountId,
      supplierId: input.supplierId,
      allocations,
      branch: input.branch,
      userId: ctx.user.id,
      at: now(),
    } satisfies CreditMovement)
    if (input.methodId === 'proveedor') {
      if (!input.supplierId) fail('Elige a qué proveedor le consignó el cliente')
      await supplierPayment(ctx, {
        supplierId: input.supplierId!,
        amount: input.amount,
        accountId: null,
        fromCustomer: { customerId: c.id, name: c.name, ref: 'Abono a crédito' },
        note: `Abono de ${c.name} consignado directo al proveedor`,
      })
    }
    s.log(ctx.user.id, input.branch, 'Abono a fiado', `${number} · ${c.name}: ${cop(input.amount)} → ${allocations.map(a => `${a.ref} ${cop(a.amount)}`).join(', ')}`)
    await s.commit()
    return { id, number, allocations }
  },

  // ── Entity receivables (Addi, Sistecrédito) ────────────────
  receivables: (ctx: Ctx) => ctx.store.allRaw('receivables', { order: 'asc' }),
  /** The entity paid these sales one by one (no collections crossed). */
  async markReceived(ctx: Ctx, ids: string[]): Promise<Settlement> {
    staffOnly(ctx)
    const pending = (await Promise.all(ids.map(id => ctx.store.get<Receivable>('receivables', id)))).filter((r): r is Receivable => !!r && r.status === 'pendiente')
    if (!pending.length) fail('No hay pagos pendientes seleccionados')
    const { paymentMethods } = await settings(ctx.store)
    const accountId = paymentMethods.find(m => m.id === pending[0].methodId)?.accountId ?? 'bancolombia'
    return ops.settle(ctx, { methodId: pending[0].methodId, receivableIds: pending.map(r => r.id), collectionIds: [], accountId })
  },
  settlements: (ctx: Ctx) => ctx.store.allRaw('settlements'),
  /**
   * Crossing with Addi / Sistecrédito: what the entity owes Lila for sales (minus its commission)
   * against the collections Lila received for it at the register. The difference is what one pays the other.
   */
  async settle(ctx: Ctx, input: { methodId: string; receivableIds: string[]; collectionIds: string[]; accountId: string }): Promise<Settlement> {
    staffOnly(ctx)
    const s = ctx.store
    const { paymentMethods, accounts } = await settings(s)
    const method = paymentMethods.find(m => m.id === input.methodId && m.kind === 'entidad') ?? fail('Entidad no encontrada')
    if (!accounts.some(a => a.id === input.accountId)) fail('Elige la cuenta del cruce')
    const receivables = (await Promise.all(input.receivableIds.map(id => s.get<Receivable>('receivables', id)))).filter(
      (r): r is Receivable => !!r && r.status === 'pendiente' && r.methodId === method.id,
    )
    const collections = (await Promise.all(input.collectionIds.map(id => s.get<ThirdPartyCollection>('collections', id)))).filter(
      (c): c is ThirdPartyCollection => !!c && !c.verified && normalize(c.entity) === normalize(method.name),
    )
    if (!receivables.length && !collections.length) fail('Selecciona ventas o recaudos para cruzar')
    const receivablesNet = receivables.reduce((a, r) => a + r.net, 0)
    const commissions = receivables.reduce((a, r) => a + r.commission + r.commissionTax, 0)
    const collectionsTotal = collections.reduce((a, c) => a + c.amount, 0)
    const st: Settlement = {
      id: uid(),
      number: `CR-${pad(await s.next('settlement'))}`,
      methodId: method.id,
      receivableIds: receivables.map(r => r.id),
      collectionIds: collections.map(c => c.id),
      receivablesNet,
      commissions,
      collectionsTotal,
      net: receivablesNet - collectionsTotal,
      accountId: input.accountId,
      userId: ctx.user.id,
      at: now(),
    }
    s.put('settlements', st)
    receivables.forEach(r => s.put('receivables', { ...r, status: 'recibido', receivedAt: st.at, settlementId: st.id }))
    collections.forEach(c => s.put('collections', { ...c, verified: true, settlementId: st.id }))
    s.log(
      ctx.user.id,
      null,
      'Cruce con entidad',
      `${st.number} · ${method.name}: ventas ${cop(receivablesNet)} (comisión ${cop(commissions)}) − recaudos ${cop(collectionsTotal)} = ${st.net >= 0 ? `${method.name} consigna ${cop(st.net)}` : `Lila consigna ${cop(-st.net)}`}`,
    )
    await s.commit()
    return st
  },

  // ── Expenses ───────────────────────────────────────────────
  expenses: (ctx: Ctx) => ctx.store.allRaw('expenses'),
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
  collections: (ctx: Ctx) => ctx.store.allRaw('collections'),
  async createCollection(ctx: Ctx, c: Omit<ThirdPartyCollection, 'id' | 'at' | 'verified'>) {
    const s = ctx.store
    s.put('collections', { ...c, userId: ctx.user.id, id: uid(), at: now(), verified: false })
    s.log(ctx.user.id, c.branch, 'Recaudo registrado', `${c.entity} · ${c.customerName} · ${cop(c.amount)}`)
    await s.commit()
  },
  async verifyCollections(ctx: Ctx, ids: string[]) {
    staffOnly(ctx)
    const s = ctx.store
    for (const id of ids) {
      const c = await s.get<ThirdPartyCollection>('collections', id)
      if (c) s.put('collections', { ...c, verified: true })
    }
    s.log(ctx.user.id, null, 'Recaudos entregados', `${ids.length} recaudos cruzados con el reporte de la entidad y entregados`)
    await s.commit()
  },
  /**
   * Corrects the cash the register started with (the base), counted at the start of the day.
   * The owner can do it at any moment; a seller only in her own branch and before the first
   * sale or cash movement of the shift, so it can't be used to cover a difference later.
   */
  async setOpeningCash(ctx: Ctx, input: { sessionId: string; amount: number; reason: string }) {
    const s = ctx.store
    const session = (await s.get<CashSession>('cash_sessions', input.sessionId)) ?? fail('Caja no encontrada')
    if (session.closedAt) fail('Esta caja ya se cerró')
    const amount = Math.round(Number(input.amount))
    if (!Number.isFinite(amount) || amount < 0) fail('Escribe un valor válido')
    if (ctx.user.role === 'accountant') fail('Solo la dueña o la vendedora de la sede pueden corregir la base')
    if (ctx.user.role === 'seller') {
      if (ctx.user.branch !== session.branch) fail('Solo puedes corregir la base de la caja de tu sede')
      const used = await s.db
        .prepare('SELECT (SELECT COUNT(*) FROM sales WHERE branch = ? AND at >= ?) + (SELECT COUNT(*) FROM money_moves WHERE at >= ? AND (json_extract(data, \'$.from\') = ? OR json_extract(data, \'$.to\') = ?)) AS n')
        .bind(session.branch, session.openedAt, session.openedAt, `caja-${session.branch}`, `caja-${session.branch}`)
        .first<{ n: number }>()
      if ((used?.n ?? 0) > 0) fail('La base solo se puede corregir antes de la primera venta del turno. Pídele a la dueña que la corrija.')
    }
    const reason = input.reason?.trim() || 'Conteo al abrir la caja'
    s.put('cash_sessions', {
      ...session,
      openingCash: amount,
      openingEdits: [...(session.openingEdits ?? []), { at: now(), userId: ctx.user.id, from: session.openingCash, to: amount, reason }],
    } satisfies CashSession)
    s.log(ctx.user.id, session.branch, 'Base de caja corregida', `${cop(session.openingCash)} → ${cop(amount)} · ${reason}`, 'warning')
    await s.commit()
  },
  async openDrawer(ctx: Ctx, input: { branch: BranchId; reason: string }) {
    const s = ctx.store
    s.put('drawer_openings', { id: uid(), at: now(), userId: ctx.user.id, branch: input.branch, reason: input.reason, saleId: null } satisfies DrawerOpening)
    s.log(ctx.user.id, input.branch, 'Cajón abierto sin venta', `Motivo: ${input.reason}`, 'warning')
    await s.commit()
  },
  /**
   * Blind count: the seller types what she counted; the expected value is computed here.
   * Then the owner can take money out (and say where it goes) and choose the base for the next
   * day: what was left in the drawer, or a new value. Everything stays recorded in the closing.
   */
  async closeCash(ctx: Ctx, input: { sessionId: string; counted: number; withdrawal?: number; withdrawalTo?: string | null; nextOpening?: number | null; note?: string; approvedBy?: string | null }) {
    const s = ctx.store
    const session = (await s.get<CashSession>('cash_sessions', input.sessionId)) ?? fail('Caja no encontrada')
    if (session.closedAt) fail('Esta caja ya se cerró')
    if (ctx.user.role === 'seller' && ctx.user.branch !== session.branch) fail('Solo puedes cerrar la caja de tu sede')
    const counted = Math.max(0, Math.round(input.counted))
    const withdrawal = Math.max(0, Math.round(input.withdrawal ?? 0))
    if (withdrawal > counted) fail('No se puede retirar más de lo que hay en la caja')
    if (withdrawal && ctx.user.role !== 'owner') {
      checkApproval(ctx, input.approvedBy)
      if (!input.approvedBy) fail('El retiro de dinero necesita el PIN de la dueña')
    }
    const left = counted - withdrawal
    const nextOpening = input.nextOpening === null || input.nextOpening === undefined ? left : Math.max(0, Math.round(input.nextOpening))
    const summary = await cashSummary(s, session)
    const closedAt = now()
    const acc = cashAccountOf(session.branch)
    const diff = counted - summary.expectedCash
    // The books follow what was really counted: a difference is an adjustment of the drawer.
    if (diff)
      await moneyMove(ctx, {
        kind: 'ajuste',
        from: diff < 0 ? acc : null,
        to: diff > 0 ? acc : null,
        amount: Math.abs(diff),
        note: diff > 0 ? 'Sobrante en el cierre' : 'Faltante en el cierre',
        branch: session.branch,
        sessionId: session.id,
        atClose: true,
        at: closedAt,
      })
    if (withdrawal) {
      const to = input.withdrawalTo ?? null
      await moneyMove(ctx, {
        kind: to ? 'traslado' : 'retiro',
        from: acc,
        to,
        amount: withdrawal,
        note: to ? 'Dinero del cierre de caja' : 'Retiro de la dueña en el cierre',
        branch: session.branch,
        sessionId: session.id,
        atClose: true,
        at: closedAt,
      })
    }
    if (nextOpening !== left)
      await moneyMove(ctx, {
        kind: nextOpening > left ? 'aporte' : 'retiro',
        from: nextOpening > left ? null : acc,
        to: nextOpening > left ? acc : null,
        amount: Math.abs(nextOpening - left),
        note: 'Ajuste de la base para el siguiente turno',
        branch: session.branch,
        sessionId: session.id,
        atClose: true,
        at: closedAt,
      })
    const { session: _ignored, abonos: _a, collections: _c, cashExpenses: _e, moves: _m, supplierPayments: _p, returns: _r, drawer: _d, ...totals } = summary
    const closed: CashSession = {
      ...session,
      closedAt,
      closedBy: ctx.user.id,
      countedCash: counted,
      expectedCash: summary.expectedCash,
      difference: diff,
      closingWithdrawal: withdrawal,
      withdrawalTo: input.withdrawalTo ?? null,
      leftInDrawer: nextOpening,
      note: input.note?.trim() || undefined,
      summary: totals,
    }
    s.put('cash_sessions', closed)
    s.log(
      ctx.user.id,
      session.branch,
      diff === 0 ? 'Cierre de caja cuadrado' : 'Cierre de caja con diferencia',
      `${diff === 0 ? 'Sin diferencias' : `${diff > 0 ? 'Sobrante' : 'Faltante'} de ${cop(Math.abs(diff))}`} · contado ${cop(counted)}${withdrawal ? ` · retiro ${cop(withdrawal)}` : ''} · base siguiente ${cop(nextOpening)}`,
      diff === 0 ? 'info' : 'critical',
    )
    const next = await openSession(s, session.branch, ctx.user.id)
    s.put('cash_sessions', { ...next, openingCash: nextOpening, openedAt: closedAt })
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
  webOrders: (ctx: Ctx) => ctx.store.allRaw('web_orders'),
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
    const unlinked = o.lines.filter(l => !l.variantId)
    if (unlinked.length) fail(`Primero enlaza ${unlinked.length === 1 ? 'el producto' : `los ${unlinked.length} productos`} de la web con el inventario: ${unlinked.map(l => l.name).join(', ')}`)
    const lines = [...o.lines]
    if (o.shipping) lines.push({ variantId: 'p-fletes-v1', name: 'Fletes y domicilios', qty: 1, unitPrice: o.shipping, taxRate: 0, unitCost: 0, note: `Envío a ${o.city}` })
    let customerId: string | null = null
    if (o.wantsInvoice) {
      let c = (await s.all<Customer>('customers', { ref: o.customerDoc }))[0]
      if (!c) {
        c = {
          id: uid(),
          name: o.customerName,
          docType: o.customerDocType ?? (o.customerDoc.length === 9 ? 'NIT' : 'CC'),
          docNumber: o.customerDoc,
          email: o.email ?? '',
          phone: o.phone,
          city: o.city,
          address: o.address ?? '',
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
      payments: [webPayment(o.paymentMethod, total, o.surcharge ?? 0)],
    })
    s.put('web_orders', { ...o, saleId: sale.id, branch: input.branch, status: 'preparando' })
    s.log(ctx.user.id, input.branch, 'Pedido web facturado', `Pedido #${o.number} → ${sale.number}`)
    await s.commit()
    return input.online ? validate(ctx, sale) : sale
  },
  /** A web product whose SKU was not found: the owner picks it from the inventory. */
  async linkWebOrderLine(ctx: Ctx, input: { id: string; index: number; variantId: string; saveSku?: boolean }) {
    const s = ctx.store
    const o = (await s.get<WebOrder>('web_orders', input.id)) ?? fail('Pedido no encontrado')
    if (o.saleId) fail('Este pedido ya se facturó')
    const line = o.lines[input.index] ?? fail('Producto no encontrado en el pedido')
    const found = (await s.findVariant(input.variantId)) ?? fail('Producto del inventario no encontrado')
    const sku = /(?:Código web|SKU de la web): (.+)$/.exec(line.note ?? '')?.[1]?.trim()
    o.lines[input.index] = linkedLine(line, found.product, input.variantId)
    s.put('web_orders', o)
    // Next time this SKU arrives it is found by itself.
    if (input.saveSku && sku && !(await ops.findByCode(ctx, sku))) {
      // A real SKU becomes one more code of the product; a "web:" link stays only as a lookup key.
      if (!sku.startsWith('web:')) {
        found.variant.barcodes.push(sku)
        s.put('products', found.product)
      }
      s.raw(s.db.prepare('INSERT INTO barcodes (code, variant_id) VALUES (?, ?)').bind(sku, input.variantId))
    }
    s.log(ctx.user.id, null, 'Producto de pedido web enlazado', `Pedido #${o.number}: ${line.name} → ${found.product.name} · ${found.variant.name}`)
    await s.commit()
    return o
  },
  async setWebOrderStatus(ctx: Ctx, id: string, status: WebOrder['status']) {
    const s = ctx.store
    const o = (await s.get<WebOrder>('web_orders', id)) ?? fail('Pedido no encontrado')
    s.put('web_orders', { ...o, status })
    s.log(ctx.user.id, o.branch, 'Pedido web actualizado', `Pedido #${o.number}: ${status}`)
    await s.commit()
  },

  // ── Inventory counts and promotions ───────────────────────
  counts: (ctx: Ctx) => ctx.store.allRaw('counts'),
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
  /**
   * Quick stock adjustment by the owner: she leaves each product with the quantity she has in
   * her hands (after a delivery or while organizing). Only the difference moves, it goes to the
   * Kardex as "ajuste" and the adjustment stays in the counts history.
   */
  async adjustStock(ctx: Ctx, input: { branch: BranchId; reason: string; lines: { variantId: string; qty: number }[] }) {
    ownerOnly(ctx)
    const s = ctx.store
    const reason = input.reason?.trim() || fail('Escribe el motivo del ajuste')
    if (!input.lines.length) fail('No cambiaste ninguna cantidad')
    if (input.lines.length > 300) fail('Guarda máximo 300 productos por ajuste')
    const number = `AJ-${String(await s.next('count')).padStart(4, '0')}`
    const lines: InventoryCount['lines'] = []
    for (const l of input.lines) {
      if (!Number.isInteger(l.qty) || l.qty < 0) fail('Las cantidades deben ser números enteros de 0 en adelante')
      const found = (await s.findVariant(l.variantId)) ?? fail('Producto no encontrado')
      const expected = found.variant.stock[input.branch]
      lines.push({ variantId: l.variantId, name: found.variant.name === 'Única' ? found.product.name : `${found.product.name} · ${found.variant.name}`, expected, counted: l.qty })
      if (l.qty !== expected) s.moveStock(l.variantId, input.branch, l.qty - expected, 'ajuste', `${number} · ${reason}`, ctx.user.id)
    }
    const at = now()
    s.put('counts', {
      id: uid(),
      number,
      branch: input.branch,
      scope: `Ajuste: ${reason}`,
      lines,
      status: 'aplicado',
      countedBy: ctx.user.id,
      approvedBy: ctx.user.id,
      createdAt: at,
      closedAt: at,
    } satisfies InventoryCount)
    const units = lines.reduce((a, l) => a + Math.abs((l.counted ?? 0) - l.expected), 0)
    s.log(ctx.user.id, input.branch, 'Ajuste de inventario', `${number} · ${lines.length} productos · ${units} unidades de diferencia · ${reason}`, 'warning')
    await s.commit()
    return { number, products: lines.length, units }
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
  bankLines: (ctx: Ctx) => ctx.store.allRaw('bank_lines'),
  async matchBankLine(ctx: Ctx, id: string, ref: string) {
    staffOnly(ctx)
    const s = ctx.store
    const l = (await s.get<BankLine>('bank_lines', id)) ?? fail('Movimiento no encontrado')
    s.put('bank_lines', { ...l, matchedWith: ref })
    // A transfer found in the bank statement is verified on its sale.
    const sale = (await s.all<Sale>('sales', { ref: ref.trim().toUpperCase(), limit: 1 }))[0]
    if (sale) {
      const { paymentMethods } = await settings(s)
      let touched = false
      sale.payments.forEach(p => {
        if (!p.check && needsCheck(paymentMethods.find(m => m.id === p.methodId))) {
          p.check = { status: 'verificada', by: ctx.user.id, at: now(), note: `Conciliada con el extracto: ${l.description}` }
          touched = true
        }
      })
      if (touched) s.put('sales', sale)
    }
    s.log(ctx.user.id, null, 'Movimiento bancario conciliado', `${l.description} ↔ ${ref}`)
    await s.commit()
  },
  /**
   * The owner or the accountant looked at the bank: the transfer came in ("verificada") or it did not
   * ("no_recibida", raised as a critical alert so it is followed up with the customer and the seller).
   */
  async verifyTransfer(ctx: Ctx, input: { kind: 'venta' | 'abono'; id: string; index: number; status: TransferCheck['status']; note?: string }) {
    staffOnly(ctx)
    const s = ctx.store
    const check: TransferCheck = { status: input.status, by: ctx.user.id, at: now(), note: input.note?.trim() || undefined }
    if (input.status === 'no_recibida' && !check.note) fail('Escribe qué pasó (por ejemplo: no aparece en Nequi)')
    let label = ''
    let amount = 0
    let branch: BranchId | null = null
    if (input.kind === 'venta') {
      const sale = (await s.get<Sale>('sales', input.id)) ?? fail('Venta no encontrada')
      const p = sale.payments[input.index] ?? fail('Pago no encontrado')
      p.check = check
      s.put('sales', sale)
      label = sale.number
      amount = p.amount + p.surcharge
      branch = sale.branch
    } else {
      const m = (await s.get<CreditMovement>('credit_movements', input.id)) ?? fail('Abono no encontrado')
      s.put('credit_movements', { ...m, check })
      label = m.number ?? 'Abono'
      amount = m.amount
      branch = m.branch
    }
    if (input.status === 'verificada') s.log(ctx.user.id, branch, 'Transferencia verificada', `${label} · ${cop(amount)}`)
    else s.log(ctx.user.id, branch, 'Transferencia NO recibida', `${label} · ${cop(amount)} · ${check.note}`, 'critical')
    await s.commit()
  },
  /** Bank statement lines pasted or uploaded by the owner (CSV from the bank). */
  async importBankLines(ctx: Ctx, lines: Omit<BankLine, 'id' | 'matchedWith'>[]) {
    staffOnly(ctx)
    const s = ctx.store
    lines.forEach(l => s.put('bank_lines', { ...l, id: uid(), matchedWith: null } as BankLine))
    s.log(ctx.user.id, null, 'Extracto bancario cargado', `${lines.length} movimientos`)
    await s.commit()
  },

  // ── Payroll (electronic) ──────────────────────────────────
  async payroll(ctx: Ctx) {
    staffOnly(ctx)
    const [employees, runs] = await Promise.all([ctx.store.all<Employee>('employees'), ctx.store.all<PayrollRun>('payroll_runs')])
    return { employees, runs }
  },
  async saveEmployee(ctx: Ctx, e: Employee) {
    staffOnly(ctx)
    if (!e.name?.trim() || !e.docNumber?.trim()) fail('Escribe el nombre y el documento del empleado')
    ctx.store.put('employees', { ...e, id: e.id || uid() })
    ctx.store.log(ctx.user.id, e.branch, 'Empleado guardado', e.name)
    await ctx.store.commit()
  },
  /**
   * Settles the month: salary + transport aid, minus 4% health and 4% pension. The net pay leaves
   * the chosen account; then each payroll document is sent to the DIAN (nómina electrónica).
   */
  async runPayroll(ctx: Ctx, period: string, _userId?: string, accountId = 'bancolombia'): Promise<number> {
    staffOnly(ctx)
    const s = ctx.store
    if (!/^\d{4}-\d{2}$/.test(period)) fail('Periodo no válido')
    const [employees, runs] = await Promise.all([s.all<Employee>('employees'), s.all<PayrollRun>('payroll_runs', { ref: period })])
    if (!employees.length) fail('No hay empleados registrados')
    let created = 0
    for (const e of employees) {
      if (runs.some(r => r.employeeId === e.id)) continue
      const health = Math.round(e.salary * 0.04)
      const pension = Math.round(e.salary * 0.04)
      const devengado = e.salary + e.transportAid
      const deducciones = health + pension
      s.put('payroll_runs', {
        id: uid(),
        period,
        employeeId: e.id,
        devengado,
        deducciones,
        neto: devengado - deducciones,
        cune: null,
        status: 'pendiente',
        accountId,
        detail: { salary: e.salary, transportAid: e.transportAid, health, pension },
        createdAt: now(),
      } satisfies PayrollRun)
      s.put('expenses', {
        id: uid(),
        category: 'Nómina',
        description: `Nómina ${period} · ${e.name}`,
        amount: devengado - deducciones,
        tax: 0,
        branch: e.branch,
        accountId,
        userId: ctx.user.id,
        at: now(),
      } satisfies Expense)
      created++
    }
    s.log(ctx.user.id, null, 'Nómina liquidada', `${period} · ${created} empleados`)
    await s.commit()
    return ops.sendPayroll(ctx, period)
  },
  /** Sends the payroll documents of a period that are still pending (or were rejected). */
  async sendPayroll(ctx: Ctx, period: string): Promise<number> {
    staffOnly(ctx)
    const s = ctx.store
    const [{ invoicing }, runs, employees] = await Promise.all([settings(s), s.all<PayrollRun>('payroll_runs', { ref: period }), s.all<Employee>('employees')])
    let accepted = 0
    for (const r of runs.filter(x => x.status !== 'aceptada')) {
      const e = employees.find(x => x.id === r.employeeId)
      if (!e) continue
      const answer = await sendPayrollToDian(ctx.env, invoicing, r, e)
      s.put('payroll_runs', {
        ...r,
        status: answer.status === 'aceptada' ? 'aceptada' : answer.status === 'rechazada' ? 'rechazada' : 'pendiente',
        cune: answer.cufe ?? r.cune,
        dianMessage: answer.message,
      })
      if (answer.status === 'aceptada') accepted++
      if (answer.status === 'rechazada') s.log(ctx.user.id, e.branch, 'Nómina rechazada por la DIAN', `${e.name} · ${period}: ${answer.message ?? ''}`, 'critical')
    }
    if (accepted) s.log(ctx.user.id, null, 'Nómina electrónica enviada', `${period} · ${accepted} documentos aceptados`)
    await s.commit()
    return accepted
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
    staffOnly(ctx)
    return ctx.store.allRaw('audit', { limit: 1500 })
  },
  /** Alerts after a moment, for the owner's bell (polled by the app). */
  async alertsSince(ctx: Ctx, since: string) {
    if (ctx.user.role === 'seller') return []
    const events = await ctx.store.all<{ severity: string; action: string }>('audit', { from: since, limit: 50 })
    return events.filter(e => e.severity !== 'info' || e.action === 'Cierre de caja cuadrado')
  },

  // ── Users (owner) ──────────────────────────────────────────
  // Creating users and changing PINs live in auth.ts (they need hashing).
} satisfies Record<string, (ctx: Ctx, ...args: any[]) => unknown>

export type Ops = typeof ops
