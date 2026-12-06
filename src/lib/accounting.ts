/**
 * Double-entry accounting generated from what already happens in the store.
 * Every sale, return, purchase, expense, payment and deposit becomes a journal
 * entry with PUC accounts. Nobody types entries by hand: the accountant only
 * decides which account each concept uses (Configuración → Contabilidad).
 */
import type {
  Account as MoneyAccount,
  CashSession,
  CreditMovement,
  Customer,
  Expense,
  MoneyMove,
  PaymentMethod,
  Product,
  Purchase,
  Receivable,
  Sale,
  Settlement,
  Supplier,
  SupplierPayment,
  ThirdPartyCollection,
} from './types'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { taxOf } from './format'

export type AccountKey =
  | 'cajaArmenia'
  | 'cajaQuimbaya'
  | 'bancolombia'
  | 'nequi'
  | 'daviplata'
  | 'clientes'
  | 'cxcAddi'
  | 'cxcSistecredito'
  | 'cxcSumaspay'
  | 'inventario'
  | 'proveedores'
  | 'recaudosTerceros'
  | 'ivaGenerado'
  | 'ivaDescontable'
  | 'capital'
  | 'ingresos'
  | 'devoluciones'
  | 'costoVentas'
  | 'gastoPersonal'
  | 'gastoArriendo'
  | 'gastoServicios'
  | 'gastoTransporte'
  | 'gastoPublicidad'
  | 'gastoMantenimiento'
  | 'gastoDiversos'
  | 'comisiones'
  | 'gastosBancarios'
  | 'retiros'
  | 'faltantes'
  | 'sobrantes'
  | 'saldosFavor'
  /** Accounts the owner creates (the accountant's cash box, other banks, credit cards). */
  | `acc:${string}`

export type Account = { key: AccountKey; code: string; name: string; group: 1 | 2 | 3 | 4 | 5 | 6 }

/** Suggested PUC accounts for a cosmetics retailer. The accountant can change every code. */
export const DEFAULT_PUC: Account[] = [
  { key: 'cajaArmenia', code: '11050501', name: 'Caja general sede Armenia', group: 1 },
  { key: 'cajaQuimbaya', code: '11050502', name: 'Caja general sede Quimbaya', group: 1 },
  { key: 'bancolombia', code: '11100501', name: 'Bancos · Bancolombia', group: 1 },
  { key: 'nequi', code: '11200501', name: 'Cuentas de ahorro · Nequi', group: 1 },
  { key: 'daviplata', code: '11200502', name: 'Cuentas de ahorro · Daviplata', group: 1 },
  { key: 'clientes', code: '130505', name: 'Clientes nacionales (fiados)', group: 1 },
  { key: 'cxcAddi', code: '13809501', name: 'Cuentas por cobrar · Addi', group: 1 },
  { key: 'cxcSistecredito', code: '13809502', name: 'Cuentas por cobrar · Sistecrédito', group: 1 },
  { key: 'cxcSumaspay', code: '13809503', name: 'Cuentas por cobrar · SumasPay', group: 1 },
  { key: 'inventario', code: '143501', name: 'Inventario de mercancías', group: 1 },
  { key: 'proveedores', code: '220505', name: 'Proveedores nacionales', group: 2 },
  { key: 'recaudosTerceros', code: '23809501', name: 'Recaudos recibidos para terceros (Sistecrédito, Addi)', group: 2 },
  { key: 'ivaGenerado', code: '240805', name: 'IVA generado', group: 2 },
  { key: 'ivaDescontable', code: '240810', name: 'IVA descontable', group: 2 },
  { key: 'capital', code: '310505', name: 'Capital (saldos iniciales)', group: 3 },
  { key: 'ingresos', code: '413524', name: 'Venta de cosméticos y artículos de tocador', group: 4 },
  { key: 'devoluciones', code: '417501', name: 'Devoluciones en ventas', group: 4 },
  { key: 'costoVentas', code: '613524', name: 'Costo de ventas de cosméticos', group: 6 },
  { key: 'gastoPersonal', code: '510506', name: 'Gastos de personal · sueldos', group: 5 },
  { key: 'gastoArriendo', code: '512010', name: 'Arrendamientos · locales', group: 5 },
  { key: 'gastoServicios', code: '513525', name: 'Servicios públicos', group: 5 },
  { key: 'gastoTransporte', code: '513550', name: 'Transporte, fletes y acarreos', group: 5 },
  { key: 'gastoPublicidad', code: '523560', name: 'Publicidad y propaganda', group: 5 },
  { key: 'gastoMantenimiento', code: '514510', name: 'Mantenimiento y reparaciones', group: 5 },
  { key: 'gastoDiversos', code: '519595', name: 'Gastos diversos', group: 5 },
  { key: 'comisiones', code: '530535', name: 'Comisiones (Addi, Sistecrédito)', group: 5 },
  { key: 'gastosBancarios', code: '530505', name: 'Gastos bancarios', group: 5 },
  { key: 'retiros', code: '310510', name: 'Retiros de la propietaria', group: 3 },
  { key: 'faltantes', code: '539520', name: 'Faltantes de caja', group: 5 },
  { key: 'sobrantes', code: '429553', name: 'Sobrantes de caja', group: 4 },
  { key: 'saldosFavor', code: '280505', name: 'Anticipos y saldos a favor de clientes', group: 2 },
]

/** PUC entry for an account created in Configuración (codes the accountant can change). */
export function dynamicAccount(a: MoneyAccount, i: number): Account {
  const n = String(10 + i).padStart(2, '0')
  if (a.type === 'tarjeta') return { key: `acc:${a.id}`, code: `2105${n}`, name: `Tarjeta de crédito · ${a.name}`, group: 2 }
  if (a.type === 'caja') return { key: `acc:${a.id}`, code: `110505${n}`, name: `Caja · ${a.name}`, group: 1 }
  if (a.type === 'billetera') return { key: `acc:${a.id}`, code: `112005${n}`, name: `Cuentas de ahorro · ${a.name}`, group: 1 }
  return { key: `acc:${a.id}`, code: `111005${n}`, name: `Bancos · ${a.name}`, group: 1 }
}

export type JournalLine = { account: AccountKey; debit: number; credit: number; third?: string }
export type JournalEntry = { id: string; date: string; doc: string; kind: string; concept: string; lines: JournalLine[] }

const r = (n: number) => Math.round(n)

const methodAccount = (methodId: string, branch: 'armenia' | 'quimbaya', methods?: PaymentMethod[]): AccountKey => {
  if (methodId === 'proveedor') return 'proveedores'
  if (methodId === 'saldo') return 'clientes'
  const m = methods?.find(x => x.id === methodId)
  if (m?.kind === 'inmediato' && m.accountId && methodId !== 'efectivo') return accountIdToKey(m.accountId)
  switch (methodId) {
    case 'efectivo':
      return branch === 'armenia' ? 'cajaArmenia' : 'cajaQuimbaya'
    case 'nequi':
      return 'nequi'
    case 'daviplata':
      return 'daviplata'
    case 'addi':
      return 'cxcAddi'
    case 'sistecredito':
      return 'cxcSistecredito'
    case 'sumaspay':
      return 'cxcSumaspay'
    case 'fiado':
      return 'clientes'
    default:
      return 'bancolombia' // llave, transferencia, tarjetas, wompi
  }
}

const fixedAccounts: Record<string, AccountKey> = { 'caja-armenia': 'cajaArmenia', 'caja-quimbaya': 'cajaQuimbaya', nequi: 'nequi', daviplata: 'daviplata', bancolombia: 'bancolombia' }
export const accountIdToKey = (accountId: string): AccountKey => fixedAccounts[accountId] ?? `acc:${accountId}`

const expenseAccount: Record<string, AccountKey> = {
  Nómina: 'gastoPersonal',
  Arriendo: 'gastoArriendo',
  'Servicios públicos': 'gastoServicios',
  Transporte: 'gastoTransporte',
  Publicidad: 'gastoPublicidad',
  Mantenimiento: 'gastoMantenimiento',
  Comisiones: 'comisiones',
  Insumos: 'gastoDiversos',
  Fletes: 'gastoTransporte',
  Otros: 'gastoDiversos',
}

const entityName: Record<string, string> = { addi: 'Addi', sistecredito: 'Sistecrédito', sumaspay: 'SumasPay' }

export type AccountingInput = {
  sales: Sale[]
  purchases: Purchase[]
  expenses: Expense[]
  receivables: Receivable[]
  creditMovements: CreditMovement[]
  collections: ThirdPartyCollection[]
  customers: Customer[]
  products: Product[]
  cashSessions?: CashSession[]
  suppliers?: Supplier[]
  supplierPayments?: SupplierPayment[]
  moneyMoves?: MoneyMove[]
  settlements?: Settlement[]
  paymentMethods?: PaymentMethod[]
  accounts?: MoneyAccount[]
  /** Debts with suppliers carried over from Alegra. */
  openingPayables?: number
}

export function buildJournal(d: AccountingInput): JournalEntry[] {
  const entries: JournalEntry[] = []
  const customerName = (id: string | null) => d.customers.find(c => c.id === id)?.name ?? 'Consumidor final'
  const supplierName = (id: string | null | undefined) => d.suppliers?.find(x => x.id === id)?.name ?? 'Proveedor'
  const saleNumbers = new Set(d.sales.map(s => s.number))

  // ── Opening balances (imported from Alegra) ──
  const dates = [...d.sales.map(s => s.createdAt), ...d.creditMovements.map(m => m.at)].sort()
  const openingDate = dates[0] ?? new Date().toISOString()
  // Inventory on hand today + what left through sales/returns = inventory at opening (demo approximation).
  const soldCost = d.sales.reduce((a, s) => a + s.cost, 0)
  const returnedCost = d.sales
    .flatMap(s => s.creditNotes.flatMap(c => c.lines.map(l => ({ l, s }))))
    .reduce((a, { l, s }) => a + (s.lines.find(x => x.variantId === l.variantId)?.unitCost ?? 0) * l.qty, 0)
  const purchasedCost = d.purchases.reduce((a, p) => a + p.subtotal, 0)
  const stockNow = d.products.filter(p => !p.isService).reduce((a, p) => a + p.variants.reduce((b, v) => b + v.cost * (v.stock.armenia + v.stock.quimbaya), 0), 0)
  const openingInventory = r(Math.max(0, stockNow + soldCost - returnedCost - purchasedCost))
  const oldCargos = d.creditMovements.filter(m => m.type === 'cargo' && !saleNumbers.has(m.ref))
  const oldReceivables = d.receivables.filter(x => !x.saleId)
  const opening: JournalLine[] = [{ account: 'inventario', debit: openingInventory, credit: 0 }]
  oldCargos.forEach(m => opening.push({ account: 'clientes', debit: r(m.amount), credit: 0, third: customerName(m.customerId) }))
  oldReceivables.forEach(x => opening.push({ account: methodAccount(x.methodId, 'armenia'), debit: r(x.gross), credit: 0, third: entityName[x.methodId] }))
  // Balances typed for each account when starting (Cuentas → saldo inicial) and the first cash base of each register.
  for (const a of d.accounts ?? []) {
    if (!a.openingBalance) continue
    const key = accountIdToKey(a.id)
    if (a.openingBalance > 0) opening.push({ account: key, debit: r(a.openingBalance), credit: 0 })
    else opening.push({ account: key, debit: 0, credit: r(-a.openingBalance), third: a.name })
  }
  const firstSession = new Map<string, CashSession>()
  for (const cs of d.cashSessions ?? []) if (!firstSession.get(cs.branch) || cs.openedAt < firstSession.get(cs.branch)!.openedAt) firstSession.set(cs.branch, cs)
  for (const cs of firstSession.values())
    if (!(d.accounts ?? []).find(a => a.id === `caja-${cs.branch}`)?.openingBalance)
      opening.push({ account: cs.branch === 'armenia' ? 'cajaArmenia' : 'cajaQuimbaya', debit: r(cs.openingCash), credit: 0 })
  const payables = r(d.openingPayables ?? 0)
  if (payables) opening.push({ account: 'proveedores', debit: 0, credit: payables, third: 'Proveedores (saldo Alegra)' })
  const openDebit = opening.reduce((a, l) => a + l.debit, 0)
  const openCredit = opening.reduce((a, l) => a + l.credit, 0)
  opening.push(openDebit >= openCredit ? { account: 'capital', debit: 0, credit: openDebit - openCredit } : { account: 'capital', debit: openCredit - openDebit, credit: 0 })
  entries.push({ id: 'apertura', date: openingDate, doc: 'APERTURA', kind: 'Apertura', concept: 'Saldos iniciales importados de Alegra', lines: opening })

  // ── Sales ──
  for (const s of d.sales) {
    const lines: JournalLine[] = []
    for (const p of s.payments)
      lines.push({
        account: methodAccount(p.methodId, s.branch, d.paymentMethods),
        debit: r(p.amount + p.surcharge),
        credit: 0,
        third: p.methodId === 'fiado' || p.methodId === 'saldo' ? customerName(s.customerId) : p.methodId === 'proveedor' ? supplierName(p.supplierId) : entityName[p.methodId],
      })
    const tax = r(s.tax)
    lines.push({ account: 'ingresos', debit: 0, credit: s.subtotal - tax + s.surchargeTotal, third: customerName(s.customerId) })
    if (tax) lines.push({ account: 'ivaGenerado', debit: 0, credit: tax })
    entries.push({
      id: `v-${s.id}`,
      date: s.createdAt,
      doc: s.number,
      kind: 'Venta',
      concept: `Venta ${s.docType === 'interna' ? 'sin documento electrónico' : s.docType === 'pos' ? 'tiquete POS' : 'factura'} · ${customerName(s.customerId)}`,
      lines,
    })
    const cost = r(s.cost)
    if (cost)
      entries.push({
        id: `c-${s.id}`,
        date: s.createdAt,
        doc: s.number,
        kind: 'Costo',
        concept: 'Costo de la mercancía vendida',
        lines: [
          { account: 'costoVentas', debit: cost, credit: 0 },
          { account: 'inventario', debit: 0, credit: cost },
        ],
      })

    for (const cn of s.creditNotes) {
      const items = cn.lines.map(l => ({ l, sl: s.lines.find(x => x.variantId === l.variantId)! })).filter(x => x.sl)
      const gross = r(items.reduce((a, { l, sl }) => a + sl.unitPrice * l.qty, 0))
      const cnTax = r(items.reduce((a, { l, sl }) => a + taxOf(sl.unitPrice * l.qty, sl.taxRate), 0))
      const refundLines: JournalLine[] = cn.refund?.length
        ? cn.refund.map(x => {
            const b = cn.branch ?? s.branch
            const account: AccountKey =
              x.method === 'efectivo'
                ? b === 'armenia'
                  ? 'cajaArmenia'
                  : 'cajaQuimbaya'
                : x.method === 'cuenta'
                  ? accountIdToKey(x.accountId ?? 'bancolombia')
                  : x.method === 'entidad'
                    ? methodAccount(s.payments.find(p => entityName[p.methodId])?.methodId ?? 'addi', s.branch)
                    : 'clientes'
            return { account, debit: 0, credit: r(x.amount), third: account === 'clientes' ? customerName(s.customerId) : undefined }
          })
        : [{ account: methodAccount(s.payments[0]?.methodId ?? 'efectivo', s.branch, d.paymentMethods), debit: 0, credit: gross }]
      // Rounding: the refund lines carry the exact total of the note.
      const diff = gross - refundLines.reduce((a, l) => a + l.credit, 0)
      if (diff && refundLines[0]) refundLines[0].credit += diff
      entries.push({
        id: `nc-${cn.id}`,
        date: cn.createdAt,
        doc: cn.number,
        kind: 'Nota crédito',
        concept: `Devolución de ${s.number}: ${cn.reason}`,
        lines: [
          { account: 'devoluciones', debit: gross - cnTax, credit: 0, third: customerName(s.customerId) },
          ...(cnTax ? [{ account: 'ivaGenerado' as const, debit: cnTax, credit: 0 }] : []),
          ...refundLines,
        ],
      })
      const backCost = r(items.reduce((a, { l, sl }) => a + sl.unitCost * l.qty, 0))
      if (backCost)
        entries.push({
          id: `ncc-${cn.id}`,
          date: cn.createdAt,
          doc: cn.number,
          kind: 'Costo',
          concept: 'Mercancía devuelta al inventario',
          lines: [
            { account: 'inventario', debit: backCost, credit: 0 },
            { account: 'costoVentas', debit: 0, credit: backCost },
          ],
        })
    }
  }

  // ── Purchases (the freight goes into the inventory cost) ──
  for (const p of d.purchases) {
    const third = `${p.supplier} · NIT ${p.supplierNit}`
    const freight = r(p.freight?.amount ?? 0)
    const lines: JournalLine[] = [{ account: 'inventario', debit: r(p.subtotal) + freight, credit: 0 }]
    if (p.tax) lines.push({ account: 'ivaDescontable', debit: r(p.tax), credit: 0 })
    lines.push({ account: 'proveedores', debit: 0, credit: r(p.subtotal) + r(p.tax) + (p.freight?.paidTo === 'proveedor' ? freight : 0), third })
    if (freight && p.freight?.paidTo === 'transportadora')
      lines.push({ account: accountIdToKey(p.freight.accountId ?? 'bancolombia'), debit: 0, credit: freight, third: p.freight.carrier || 'Transportadora' })
    entries.push({
      id: `p-${p.id}`,
      date: p.createdAt,
      doc: p.invoiceNumber,
      kind: 'Compra',
      concept: `Compra a ${p.supplier}${freight ? ` (flete ${freight.toLocaleString('es-CO')} al costo)` : ''}`,
      lines,
    })
  }

  // ── Payments to suppliers (comprobantes de egreso). A customer's direct deposit was already booked with the sale. ──
  for (const sp of d.supplierPayments ?? []) {
    if (!sp.accountId) continue
    entries.push({
      id: `ce-${sp.id}`,
      date: sp.at,
      doc: sp.number,
      kind: 'Egreso',
      concept: `Pago a ${supplierName(sp.supplierId)}${sp.allocations.length ? ` · ${sp.allocations.map(a => a.invoiceNumber).join(', ')}` : ''}`,
      lines: [
        { account: 'proveedores', debit: r(sp.amount), credit: 0, third: supplierName(sp.supplierId) },
        { account: accountIdToKey(sp.accountId), debit: 0, credit: r(sp.amount) },
      ],
    })
  }

  // ── Money between accounts, owner's withdrawals, card payments, cash differences ──
  for (const m of d.moneyMoves ?? []) {
    if (m.kind === 'devolucion') continue // booked with the credit note
    const from: AccountKey | null = m.from ? accountIdToKey(m.from) : null
    const to: AccountKey | null = m.to ? accountIdToKey(m.to) : null
    const other: AccountKey = m.kind === 'ajuste' ? (to ? 'sobrantes' : 'faltantes') : m.kind === 'aporte' ? 'capital' : 'retiros'
    const amount = r(m.amount)
    const kindName = { traslado: 'Traslado', retiro: 'Retiro', aporte: 'Aporte', pago_tarjeta: 'Pago de tarjeta', ajuste: 'Ajuste de caja', devolucion: 'Devolución' }[m.kind]
    entries.push({
      id: `mv-${m.id}`,
      date: m.at,
      doc: m.number,
      kind: kindName,
      concept: m.note || kindName,
      lines: [
        { account: to ?? other, debit: amount, credit: 0 },
        { account: from ?? other, debit: 0, credit: amount },
      ],
    })
  }

  // ── Expenses (commissions are booked with the deposit below) ──
  for (const e of d.expenses) {
    if (e.category === 'Comisiones' && e.description.startsWith('Comisión ')) continue
    entries.push({
      id: `g-${e.id}`,
      date: e.at,
      doc: 'Gasto',
      kind: 'Gasto',
      concept: `${e.category}: ${e.description}`,
      lines: [
        { account: expenseAccount[e.category] ?? 'gastoDiversos', debit: r(e.amount - e.tax), credit: 0 },
        ...(e.tax ? [{ account: 'ivaDescontable' as const, debit: r(e.tax), credit: 0 }] : []),
        { account: accountIdToKey(e.accountId), debit: 0, credit: r(e.amount) },
      ],
    })
  }

  // ── Addi / Sistecrédito deposits ──
  for (const x of d.receivables.filter(y => y.status === 'recibido' && y.receivedAt && !y.settlementId)) {
    entries.push({
      id: `r-${x.id}`,
      date: x.receivedAt!,
      doc: x.saleNumber,
      kind: 'Consignación',
      concept: `Consignación de ${entityName[x.methodId]} por ${x.saleNumber}`,
      lines: [
        { account: 'bancolombia', debit: r(x.net), credit: 0 },
        { account: 'comisiones', debit: r(x.commission), credit: 0, third: entityName[x.methodId] },
        ...(x.commissionTax ? [{ account: 'ivaDescontable' as const, debit: r(x.commissionTax), credit: 0 }] : []),
        { account: methodAccount(x.methodId, 'armenia'), debit: 0, credit: r(x.gross), third: entityName[x.methodId] },
      ],
    })
  }

  // ── Crossings with Addi / Sistecrédito: their debt for sales against the collections Lila keeps for them ──
  for (const st of d.settlements ?? []) {
    const recs = d.receivables.filter(x => st.receivableIds.includes(x.id))
    const gross = r(recs.reduce((a, x) => a + x.gross, 0))
    const commission = r(recs.reduce((a, x) => a + x.commission, 0))
    const commissionTax = r(recs.reduce((a, x) => a + x.commissionTax, 0))
    const net = r(st.net)
    const lines: JournalLine[] = []
    if (net > 0) lines.push({ account: accountIdToKey(st.accountId), debit: net, credit: 0 })
    if (commission) lines.push({ account: 'comisiones', debit: commission, credit: 0, third: entityName[st.methodId] })
    if (commissionTax) lines.push({ account: 'ivaDescontable', debit: commissionTax, credit: 0 })
    if (st.collectionsTotal) lines.push({ account: 'recaudosTerceros', debit: r(st.collectionsTotal), credit: 0, third: entityName[st.methodId] })
    if (gross) lines.push({ account: methodAccount(st.methodId, 'armenia'), debit: 0, credit: gross, third: entityName[st.methodId] })
    if (net < 0) lines.push({ account: accountIdToKey(st.accountId), debit: 0, credit: -net })
    const diff = lines.reduce((a, l) => a + l.debit - l.credit, 0)
    if (diff) lines.push({ account: 'comisiones', debit: diff < 0 ? -diff : 0, credit: diff > 0 ? diff : 0 })
    entries.push({ id: `cr-${st.id}`, date: st.at, doc: st.number, kind: 'Cruce entidad', concept: `Cruce con ${entityName[st.methodId] ?? st.methodId}: ventas menos recaudos`, lines })
  }

  // ── Payments of own credit ("abonos a fiados"); credit notes are booked above ──
  for (const m of d.creditMovements.filter(y => y.type === 'abono' && y.methodId !== 'nota_credito'))
    entries.push({
      id: `a-${m.id}`,
      date: m.at,
      doc: 'Abono',
      kind: 'Abono',
      concept: `Abono de ${customerName(m.customerId)}`,
      lines: [
        {
          account: m.accountId ? accountIdToKey(m.accountId) : methodAccount(m.methodId ?? 'efectivo', m.branch, d.paymentMethods),
          debit: r(m.amount),
          credit: 0,
          third: m.methodId === 'proveedor' ? supplierName(m.supplierId) : undefined,
        },
        { account: 'clientes', debit: 0, credit: r(m.amount), third: customerName(m.customerId) },
      ],
    })

  // ── Third-party collections (not income: owed to the entity) ──
  for (const c of d.collections) {
    const caja: AccountKey = c.branch === 'armenia' ? 'cajaArmenia' : 'cajaQuimbaya'
    entries.push({
      id: `rc-${c.id}`,
      date: c.at,
      doc: 'Recaudo',
      kind: 'Recaudo',
      concept: `Recaudo ${c.entity} · ${c.customerName}`,
      lines: [
        { account: caja, debit: r(c.amount), credit: 0 },
        { account: 'recaudosTerceros', debit: 0, credit: r(c.amount), third: c.entity },
      ],
    })
    if (c.verified && !c.settlementId)
      entries.push({
        id: `re-${c.id}`,
        date: c.at,
        doc: 'Recaudo',
        kind: 'Recaudo',
        concept: `Entrega de recaudo a ${c.entity}`,
        lines: [
          { account: 'recaudosTerceros', debit: r(c.amount), credit: 0, third: c.entity },
          { account: caja, debit: 0, credit: r(c.amount) },
        ],
      })
  }

  return entries.sort((a, b) => a.date.localeCompare(b.date))
}

export type TrialRow = { account: Account; debit: number; credit: number; balance: number }

/** Debit-nature groups (1, 5, 6) show debit − credit; the rest credit − debit. */
export function trialBalance(entries: JournalEntry[], puc: Account[]): TrialRow[] {
  const sums = new Map<AccountKey, { debit: number; credit: number }>()
  for (const e of entries)
    for (const l of e.lines) {
      const cur = sums.get(l.account) ?? { debit: 0, credit: 0 }
      cur.debit += l.debit
      cur.credit += l.credit
      sums.set(l.account, cur)
    }
  return puc
    .filter(a => sums.has(a.key))
    .map(a => {
      const s = sums.get(a.key)!
      const debitNature = a.group === 1 || a.group === 5 || a.group === 6
      return { account: a, debit: s.debit, credit: s.credit, balance: debitNature ? s.debit - s.credit : s.credit - s.debit }
    })
    .sort((a, b) => a.account.code.localeCompare(b.account.code))
}

export function statements(rows: TrialRow[]) {
  const sum = (g: number) => rows.filter(x => x.account.group === g).reduce((a, x) => a + x.balance, 0)
  const income = sum(4) // returns (4175) already subtract: its balance is negative
  const cost = sum(6)
  const expenses = sum(5)
  const profit = income - cost - expenses
  return { assets: sum(1), liabilities: sum(2), equity: sum(3), income, cost, expenses, profit }
}

/** Codes the accountant changed (saved in this browser for the demo; in the real system, in the database). */
type PucState = { overrides: Partial<Record<AccountKey, string>>; setCode: (k: AccountKey, code: string) => void; reset: () => void }
export const usePucOverrides = create<PucState>()(
  persist(
    set => ({
      overrides: {},
      setCode: (k, code) => set(s => ({ overrides: { ...s.overrides, [k]: code } })),
      reset: () => set({ overrides: {} }),
    }),
    { name: 'lila-gestion-puc' },
  ),
)

export const usePuc = (accounts: MoneyAccount[] = []): Account[] => {
  const overrides = usePucOverrides(s => s.overrides)
  const extra = accounts.filter(a => !fixedAccounts[a.id]).map(dynamicAccount)
  return [...DEFAULT_PUC, ...extra].map(a => ({ ...a, code: overrides[a.key] || a.code }))
}
