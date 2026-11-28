/**
 * Double-entry accounting generated from what already happens in the store.
 * Every sale, return, purchase, expense, payment and deposit becomes a journal
 * entry with PUC accounts. Nobody types entries by hand: the accountant only
 * decides which account each concept uses (Configuración → Contabilidad).
 */
import type { CashSession, CreditMovement, Customer, Expense, Product, Purchase, Receivable, Sale, ThirdPartyCollection } from './types'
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
]

export type JournalLine = { account: AccountKey; debit: number; credit: number; third?: string }
export type JournalEntry = { id: string; date: string; doc: string; kind: string; concept: string; lines: JournalLine[] }

const r = (n: number) => Math.round(n)

const methodAccount = (methodId: string, branch: 'armenia' | 'quimbaya'): AccountKey => {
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

const accountIdToKey = (accountId: string): AccountKey =>
  accountId === 'caja-armenia' ? 'cajaArmenia' : accountId === 'caja-quimbaya' ? 'cajaQuimbaya' : accountId === 'nequi' ? 'nequi' : accountId === 'daviplata' ? 'daviplata' : 'bancolombia'

const expenseAccount: Record<string, AccountKey> = {
  Nómina: 'gastoPersonal',
  Arriendo: 'gastoArriendo',
  'Servicios públicos': 'gastoServicios',
  Transporte: 'gastoTransporte',
  Publicidad: 'gastoPublicidad',
  Mantenimiento: 'gastoMantenimiento',
  Comisiones: 'comisiones',
  Insumos: 'gastoDiversos',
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
}

export function buildJournal(d: AccountingInput): JournalEntry[] {
  const entries: JournalEntry[] = []
  const customerName = (id: string | null) => d.customers.find(c => c.id === id)?.name ?? 'Consumidor final'
  const saleNumbers = new Set(d.sales.map(s => s.number))

  // ── Opening balances (imported from Alegra) ──
  const dates = [...d.sales.map(s => s.createdAt), ...d.creditMovements.map(m => m.at)].sort()
  const openingDate = dates[0] ?? new Date().toISOString()
  // Inventory on hand today + what left through sales/returns = inventory at opening (demo approximation).
  const soldCost = d.sales.reduce((a, s) => a + s.cost, 0)
  const returnedCost = d.sales.flatMap(s => s.creditNotes.flatMap(c => c.lines.map(l => ({ l, s })))).reduce((a, { l, s }) => a + (s.lines.find(x => x.variantId === l.variantId)?.unitCost ?? 0) * l.qty, 0)
  const purchasedCost = d.purchases.reduce((a, p) => a + p.subtotal, 0)
  const stockNow = d.products.filter(p => !p.isService).reduce((a, p) => a + p.variants.reduce((b, v) => b + v.cost * (v.stock.armenia + v.stock.quimbaya), 0), 0)
  const openingInventory = r(Math.max(0, stockNow + soldCost - returnedCost - purchasedCost))
  const oldCargos = d.creditMovements.filter(m => m.type === 'cargo' && !saleNumbers.has(m.ref))
  const oldReceivables = d.receivables.filter(x => !x.saleId)
  const opening: JournalLine[] = [{ account: 'inventario', debit: openingInventory, credit: 0 }]
  oldCargos.forEach(m => opening.push({ account: 'clientes', debit: r(m.amount), credit: 0, third: customerName(m.customerId) }))
  oldReceivables.forEach(x => opening.push({ account: methodAccount(x.methodId, 'armenia'), debit: r(x.gross), credit: 0, third: entityName[x.methodId] }))
  const payables = 17131120
  opening.push({ account: 'proveedores', debit: 0, credit: payables, third: 'Proveedores (saldo Alegra)' })
  const openDebit = opening.reduce((a, l) => a + l.debit, 0)
  opening.push({ account: 'capital', debit: 0, credit: openDebit - payables })
  entries.push({ id: 'apertura', date: openingDate, doc: 'APERTURA', kind: 'Apertura', concept: 'Saldos iniciales importados de Alegra', lines: opening })

  // ── Sales ──
  for (const s of d.sales) {
    const lines: JournalLine[] = []
    for (const p of s.payments) lines.push({ account: methodAccount(p.methodId, s.branch), debit: r(p.amount + p.surcharge), credit: 0, third: p.methodId === 'fiado' ? customerName(s.customerId) : entityName[p.methodId] })
    const tax = r(s.tax)
    lines.push({ account: 'ingresos', debit: 0, credit: s.subtotal - tax + s.surchargeTotal, third: customerName(s.customerId) })
    if (tax) lines.push({ account: 'ivaGenerado', debit: 0, credit: tax })
    entries.push({ id: `v-${s.id}`, date: s.createdAt, doc: s.number, kind: 'Venta', concept: `Venta ${s.docType === 'interna' ? 'sin documento electrónico' : s.docType === 'pos' ? 'tiquete POS' : 'factura'} · ${customerName(s.customerId)}`, lines })
    const cost = r(s.cost)
    if (cost) entries.push({ id: `c-${s.id}`, date: s.createdAt, doc: s.number, kind: 'Costo', concept: 'Costo de la mercancía vendida', lines: [{ account: 'costoVentas', debit: cost, credit: 0 }, { account: 'inventario', debit: 0, credit: cost }] })

    for (const cn of s.creditNotes) {
      const items = cn.lines.map(l => ({ l, sl: s.lines.find(x => x.variantId === l.variantId)! })).filter(x => x.sl)
      const gross = r(items.reduce((a, { l, sl }) => a + sl.unitPrice * l.qty, 0))
      const cnTax = r(items.reduce((a, { l, sl }) => a + taxOf(sl.unitPrice * l.qty, sl.taxRate), 0))
      const refundTo = methodAccount(s.payments[0]?.methodId ?? 'efectivo', s.branch)
      entries.push({
        id: `nc-${cn.id}`,
        date: cn.createdAt,
        doc: cn.number,
        kind: 'Nota crédito',
        concept: `Devolución de ${s.number}: ${cn.reason}`,
        lines: [
          { account: 'devoluciones', debit: gross - cnTax, credit: 0, third: customerName(s.customerId) },
          ...(cnTax ? [{ account: 'ivaGenerado' as const, debit: cnTax, credit: 0 }] : []),
          { account: refundTo, debit: 0, credit: gross },
        ],
      })
      const backCost = r(items.reduce((a, { l, sl }) => a + sl.unitCost * l.qty, 0))
      if (backCost) entries.push({ id: `ncc-${cn.id}`, date: cn.createdAt, doc: cn.number, kind: 'Costo', concept: 'Mercancía devuelta al inventario', lines: [{ account: 'inventario', debit: backCost, credit: 0 }, { account: 'costoVentas', debit: 0, credit: backCost }] })
    }
  }

  // ── Purchases ──
  for (const p of d.purchases)
    entries.push({
      id: `p-${p.id}`,
      date: p.createdAt,
      doc: p.invoiceNumber,
      kind: 'Compra',
      concept: `Compra a ${p.supplier}`,
      lines: [
        { account: 'inventario', debit: r(p.subtotal), credit: 0 },
        ...(p.tax ? [{ account: 'ivaDescontable' as const, debit: r(p.tax), credit: 0 }] : []),
        { account: 'proveedores', debit: 0, credit: r(p.subtotal) + r(p.tax), third: `${p.supplier} · NIT ${p.supplierNit}` },
      ],
    })

  // Demo: suppliers are paid by transfer 8 days after the invoice (comprobante de egreso). In the real system it's registered when paid.
  for (const p of d.purchases) {
    const paidAt = new Date(new Date(p.createdAt).getTime() + 8 * 86_400_000)
    if (paidAt > new Date()) continue
    entries.push({
      id: `pp-${p.id}`,
      date: paidAt.toISOString(),
      doc: `CE-${p.invoiceNumber}`,
      kind: 'Egreso',
      concept: `Pago a ${p.supplier} factura ${p.invoiceNumber}`,
      lines: [
        { account: 'proveedores', debit: r(p.subtotal) + r(p.tax), credit: 0, third: `${p.supplier} · NIT ${p.supplierNit}` },
        { account: 'bancolombia', debit: 0, credit: r(p.subtotal) + r(p.tax) },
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
  for (const x of d.receivables.filter(y => y.status === 'recibido' && y.receivedAt)) {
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

  // ── Payments of own credit ("abonos a fiados") ──
  for (const m of d.creditMovements.filter(y => y.type === 'abono'))
    entries.push({
      id: `a-${m.id}`,
      date: m.at,
      doc: 'Abono',
      kind: 'Abono',
      concept: `Abono de ${customerName(m.customerId)}`,
      lines: [
        { account: methodAccount(m.methodId ?? 'efectivo', m.branch), debit: r(m.amount), credit: 0 },
        { account: 'clientes', debit: 0, credit: r(m.amount), third: customerName(m.customerId) },
      ],
    })

  // ── Third-party collections (not income: owed to the entity) ──
  for (const c of d.collections) {
    const caja: AccountKey = c.branch === 'armenia' ? 'cajaArmenia' : 'cajaQuimbaya'
    entries.push({ id: `rc-${c.id}`, date: c.at, doc: 'Recaudo', kind: 'Recaudo', concept: `Recaudo ${c.entity} · ${c.customerName}`, lines: [{ account: caja, debit: r(c.amount), credit: 0 }, { account: 'recaudosTerceros', debit: 0, credit: r(c.amount), third: c.entity }] })
    if (c.verified)
      entries.push({ id: `re-${c.id}`, date: c.at, doc: 'Recaudo', kind: 'Recaudo', concept: `Entrega de recaudo a ${c.entity}`, lines: [{ account: 'recaudosTerceros', debit: r(c.amount), credit: 0, third: c.entity }, { account: caja, debit: 0, credit: r(c.amount) }] })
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

export const usePuc = (): Account[] => {
  const overrides = usePucOverrides(s => s.overrides)
  return DEFAULT_PUC.map(a => ({ ...a, code: overrides[a.key] || a.code }))
}
