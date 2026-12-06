/**
 * Where the money is. Every record that moves money in or out of an account (cash box,
 * bank, wallet, the accountant's cash box, a credit card) becomes a ledger line here.
 * The same function feeds the account balances, the cash closing and the accountant's export,
 * on the server and in the browser, so the numbers always agree.
 */
import type {
  Account,
  BranchId,
  CashSession,
  CashSummaryData,
  CreditMovement,
  Expense,
  MoneyMove,
  PaymentMethod,
  Purchase,
  Receivable,
  Sale,
  Settlement,
  SupplierPayment,
  ThirdPartyCollection,
} from './types'

export type LedgerKind =
  'saldo_inicial' | 'venta' | 'abono' | 'recaudo' | 'gasto' | 'flete' | 'pago_proveedor' | 'devolucion' | 'retiro' | 'aporte' | 'traslado' | 'pago_tarjeta' | 'ajuste' | 'entidad'

export const ledgerKindName: Record<LedgerKind, string> = {
  saldo_inicial: 'Saldo inicial',
  venta: 'Venta',
  abono: 'Abono de cliente',
  recaudo: 'Recaudo para tercero',
  gasto: 'Gasto',
  flete: 'Flete de compra',
  pago_proveedor: 'Pago a proveedor',
  devolucion: 'Devolución a cliente',
  retiro: 'Retiro',
  aporte: 'Aporte',
  traslado: 'Traslado',
  pago_tarjeta: 'Pago de tarjeta',
  ajuste: 'Ajuste',
  entidad: 'Addi / Sistecrédito',
}

export type LedgerLine = {
  id: string
  at: string
  accountId: string
  /** Positive = money in; negative = money out. On a credit card, negative = more debt. */
  amount: number
  kind: LedgerKind
  ref: string
  detail: string
  branch: BranchId | null
  /** Money moved at the cash closing itself (not part of that session's expected cash). */
  atClose?: boolean
}

export type LedgerData = {
  accounts?: Account[]
  paymentMethods: PaymentMethod[]
  sales?: Sale[]
  creditMovements?: CreditMovement[]
  collections?: ThirdPartyCollection[]
  expenses?: Expense[]
  purchases?: Purchase[]
  supplierPayments?: SupplierPayment[]
  moneyMoves?: MoneyMove[]
  receivables?: Receivable[]
  settlements?: Settlement[]
  cashSessions?: CashSession[]
}

export const cashAccountOf = (branch: BranchId) => `caja-${branch}`

/** Account a payment method puts money in, or null when no money comes in right away (credit, Addi, supplier…). */
export function methodAccount(methods: PaymentMethod[], methodId: string, branch: BranchId, fallback?: string | null): string | null {
  if (methodId === 'efectivo') return cashAccountOf(branch)
  const m = methods.find(x => x.id === methodId)
  if (!m) return fallback ?? null
  if (m.kind !== 'inmediato' || m.id === 'proveedor') return null
  return m.accountId ?? fallback ?? null
}

export function ledgerLines(d: LedgerData): LedgerLine[] {
  const out: LedgerLine[] = []
  const push = (l: Omit<LedgerLine, 'id'> & { id?: string }) => {
    if (l.amount) out.push({ ...l, id: l.id ?? `${l.kind}-${out.length}` })
  }

  // Opening balances: the first cash session of each branch, or what the owner typed for the account.
  for (const a of d.accounts ?? []) {
    if (a.openingBalance) push({ id: `ini-${a.id}`, at: '0000', accountId: a.id, amount: a.openingBalance, kind: 'saldo_inicial', ref: '', detail: 'Saldo inicial', branch: null })
  }
  const firstSession = new Map<string, CashSession>()
  for (const s of d.cashSessions ?? []) {
    const cur = firstSession.get(s.branch)
    if (!cur || s.openedAt < cur.openedAt) firstSession.set(s.branch, s)
  }
  for (const s of firstSession.values()) {
    const acc = cashAccountOf(s.branch)
    if (!(d.accounts ?? []).find(a => a.id === acc)?.openingBalance)
      push({ id: `ini-${acc}`, at: s.openedAt, accountId: acc, amount: s.openingCash, kind: 'saldo_inicial', ref: '', detail: 'Base inicial de la caja', branch: s.branch })
  }

  for (const s of d.sales ?? []) {
    s.payments.forEach((p, i) => {
      const acc = methodAccount(d.paymentMethods, p.methodId, s.branch, p.accountId)
      if (acc) push({ id: `v-${s.id}-${i}`, at: s.createdAt, accountId: acc, amount: p.amount + p.surcharge, kind: 'venta', ref: s.number, detail: `Venta ${s.number}`, branch: s.branch })
    })
  }

  for (const m of d.creditMovements ?? []) {
    if (m.type !== 'abono' || !m.methodId || m.methodId === 'nota_credito' || m.methodId === 'proveedor') continue
    const acc = methodAccount(d.paymentMethods, m.methodId, m.branch, m.accountId)
    if (acc) push({ id: `a-${m.id}`, at: m.at, accountId: acc, amount: m.amount, kind: 'abono', ref: m.ref, detail: 'Abono a crédito', branch: m.branch })
  }

  for (const c of d.collections ?? [])
    push({ id: `rc-${c.id}`, at: c.at, accountId: cashAccountOf(c.branch), amount: c.amount, kind: 'recaudo', ref: c.entity, detail: `Recaudo ${c.entity} · ${c.customerName}`, branch: c.branch })

  for (const e of d.expenses ?? [])
    push({
      id: `g-${e.id}`,
      at: e.at,
      accountId: e.accountId,
      amount: -e.amount,
      kind: e.category === 'Fletes' ? 'flete' : 'gasto',
      ref: e.saleRef ?? e.category,
      detail: `${e.category}: ${e.description}`,
      branch: e.branch,
    })

  for (const p of d.purchases ?? []) {
    if (p.freight?.paidTo === 'transportadora' && p.freight.accountId)
      push({
        id: `f-${p.id}`,
        at: p.createdAt,
        accountId: p.freight.accountId,
        amount: -p.freight.amount,
        kind: 'flete',
        ref: p.invoiceNumber,
        detail: `Flete compra ${p.invoiceNumber} · ${p.freight.carrier || p.supplier}`,
        branch: p.branch,
      })
  }

  for (const sp of d.supplierPayments ?? []) {
    if (sp.accountId) push({ id: `ce-${sp.id}`, at: sp.at, accountId: sp.accountId, amount: -sp.amount, kind: 'pago_proveedor', ref: sp.number, detail: `Pago a proveedor ${sp.number}`, branch: null })
  }

  for (const m of d.moneyMoves ?? []) {
    const kind: LedgerKind =
      m.kind === 'traslado'
        ? 'traslado'
        : m.kind === 'pago_tarjeta'
          ? 'pago_tarjeta'
          : m.kind === 'aporte'
            ? 'aporte'
            : m.kind === 'ajuste'
              ? 'ajuste'
              : m.kind === 'devolucion'
                ? 'devolucion'
                : 'retiro'
    const detail = m.note || ledgerKindName[kind]
    if (m.from) push({ id: `m-${m.id}-o`, at: m.at, accountId: m.from, amount: -m.amount, kind, ref: m.number, detail, branch: m.branch, atClose: m.atClose })
    if (m.to) push({ id: `m-${m.id}-i`, at: m.at, accountId: m.to, amount: m.amount, kind, ref: m.number, detail, branch: m.branch, atClose: m.atClose })
  }

  // Addi / Sistecrédito: paid one by one (gross in, commission booked as expense) or crossed with collections (net).
  for (const r of d.receivables ?? []) {
    if (r.status !== 'recibido' || !r.receivedAt || r.settlementId) continue
    const acc = d.paymentMethods.find(m => m.id === r.methodId)?.accountId
    if (acc) push({ id: `r-${r.id}`, at: r.receivedAt, accountId: acc, amount: r.gross, kind: 'entidad', ref: r.saleNumber, detail: `Consignación por ${r.saleNumber}`, branch: null })
  }
  for (const s of d.settlements ?? []) push({ id: `st-${s.id}`, at: s.at, accountId: s.accountId, amount: s.net, kind: 'entidad', ref: s.number, detail: `Cruce ${s.number}`, branch: null })

  return out.sort((a, b) => a.at.localeCompare(b.at))
}

export function balances(lines: LedgerLine[]) {
  const map = new Map<string, number>()
  for (const l of lines) map.set(l.accountId, (map.get(l.accountId) ?? 0) + l.amount)
  return map
}

/**
 * What one cash session should have in the drawer. Built from the same ledger as the balances,
 * plus the per-method totals of the sales that are only informative (cards, Nequi, Addi…).
 */
export function cashSummaryOf(session: CashSession, d: LedgerData): CashSummaryData {
  const from = session.openedAt
  const to = session.closedAt ?? '9999'
  const inside = (at: string) => at >= from && at <= to
  const acc = cashAccountOf(session.branch)
  const lines = ledgerLines({ ...d, accounts: [], cashSessions: [] }).filter(l => l.accountId === acc && inside(l.at) && !l.atClose)
  const sum = (k: LedgerKind | LedgerKind[]) => lines.filter(l => (Array.isArray(k) ? k.includes(l.kind) : l.kind === k)).reduce((a, l) => a + l.amount, 0)
  const sales = (d.sales ?? []).filter(s => s.branch === session.branch && inside(s.createdAt))
  const byMethod = new Map<string, number>()
  for (const s of sales) for (const p of s.payments) byMethod.set(p.methodId, (byMethod.get(p.methodId) ?? 0) + p.amount + p.surcharge)
  const abonos = (d.creditMovements ?? []).filter(m => m.type === 'abono' && m.branch === session.branch && inside(m.at) && m.methodId !== 'nota_credito')
  const returnsTotal = (d.sales ?? []).flatMap(s => s.creditNotes.filter(c => (c.branch ?? s.branch) === session.branch && inside(c.createdAt))).reduce((a, c) => a + c.amount, 0)
  return {
    salesCount: sales.length,
    salesTotal: sales.reduce((a, s) => a + s.total, 0),
    byMethod: [...byMethod.entries()].map(([methodId, total]) => ({ methodId, total })).sort((a, b) => b.total - a.total),
    cashSales: sum('venta'),
    abonosCash: sum('abono'),
    abonosTotal: abonos.reduce((a, m) => a + m.amount, 0),
    collectionsTotal: sum('recaudo'),
    cashExpensesTotal: -sum(['gasto', 'flete', 'pago_proveedor']),
    cashRefunds: -sum('devolucion'),
    withdrawals: -lines.filter(l => l.amount < 0 && ['retiro', 'traslado', 'pago_tarjeta', 'entidad'].includes(l.kind)).reduce((a, l) => a + l.amount, 0),
    contributions: lines.filter(l => l.amount > 0 && ['aporte', 'traslado', 'entidad'].includes(l.kind)).reduce((a, l) => a + l.amount, 0),
    returnsTotal,
    drawerOpenings: 0,
    expectedCash: session.openingCash + lines.filter(l => l.kind !== 'saldo_inicial' && l.kind !== 'ajuste').reduce((a, l) => a + l.amount, 0),
  }
}
