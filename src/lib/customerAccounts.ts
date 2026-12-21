/**
 * A customer's credit ("fiado") account built from its movements: every invoice sold on credit with
 * what was paid on it, the payments, and the age of what is still owed. Used by the customer statement,
 * the payment receipt and the accountant's aging report, so the three always show the same numbers.
 */
import type { CreditMovement, Customer } from './types'

export type AccountInvoice = { ref: string; at: string; amount: number; paid: number; balance: number; days: number }
export type CustomerAccount = {
  invoices: AccountInvoice[]
  payments: CreditMovement[]
  /** Paid but not applied to any invoice (credit in favor). */
  unallocated: number
  debt: number
  /** debt − unallocated: positive = owes, negative = credit in favor. */
  balance: number
}

const DAY = 864e5

export function customerAccount(moves: CreditMovement[], asOf = new Date()): CustomerAccount {
  const ordered = moves.slice().sort((a, b) => a.at.localeCompare(b.at))
  const byRef = new Map<string, AccountInvoice>()
  for (const m of ordered) {
    if (m.type !== 'cargo') continue
    const cur = byRef.get(m.ref) ?? { ref: m.ref, at: m.at, amount: 0, paid: 0, balance: 0, days: 0 }
    cur.amount += m.amount
    byRef.set(m.ref, cur)
  }
  let unallocated = 0
  const payments: CreditMovement[] = []
  for (const m of ordered) {
    if (m.type !== 'abono') continue
    payments.push(m)
    let applied = 0
    for (const a of m.allocations ?? []) {
      const inv = byRef.get(a.ref)
      if (inv) inv.paid += a.amount
      applied += a.amount
    }
    unallocated += m.amount - applied
  }
  const invoices = [...byRef.values()].map(i => ({
    ...i,
    balance: Math.max(0, i.amount - i.paid),
    days: Math.max(0, Math.floor((asOf.getTime() - new Date(i.at).getTime()) / DAY)),
  }))
  const debt = invoices.reduce((a, i) => a + i.balance, 0)
  return { invoices, payments, unallocated: Math.max(0, unallocated), debt, balance: debt - Math.max(0, unallocated) }
}

export const AGING_BUCKETS = ['0 a 30 días', '31 a 60 días', '61 a 90 días', 'Más de 90 días'] as const
const bucketOf = (days: number) => (days <= 30 ? 0 : days <= 60 ? 1 : days <= 90 ? 2 : 3)

export type AgingRow = {
  customer: Customer | undefined
  customerId: string
  buckets: [number, number, number, number]
  debt: number
  inFavor: number
  balance: number
  oldestDays: number
  lastPayment: CreditMovement | null
  openInvoices: number
}

/** "Cartera por edades": what every customer owes, by how old each invoice is. */
export function agingReport(moves: CreditMovement[], customers: Customer[], asOf = new Date()): AgingRow[] {
  const byCustomer = new Map<string, CreditMovement[]>()
  for (const m of moves) byCustomer.set(m.customerId, [...(byCustomer.get(m.customerId) ?? []), m])
  const rows: AgingRow[] = []
  for (const [customerId, list] of byCustomer) {
    const acc = customerAccount(list, asOf)
    const open = acc.invoices.filter(i => i.balance > 0)
    if (!open.length && !acc.unallocated) continue
    const buckets: [number, number, number, number] = [0, 0, 0, 0]
    for (const i of open) buckets[bucketOf(i.days)] += i.balance
    rows.push({
      customer: customers.find(c => c.id === customerId),
      customerId,
      buckets,
      debt: acc.debt,
      inFavor: acc.unallocated,
      balance: acc.balance,
      oldestDays: open.reduce((a, i) => Math.max(a, i.days), 0),
      lastPayment: acc.payments.at(-1) ?? null,
      openInvoices: open.length,
    })
  }
  return rows.sort((a, b) => b.balance - a.balance)
}

/** Credit-movement label shared by the screens and the Excel. */
export function movementLabel(m: CreditMovement) {
  if (m.type === 'cargo') return m.methodId === 'saldo' ? 'Compra con saldo a favor' : 'Venta a crédito'
  if (m.methodId === 'nota_credito') return m.ref.startsWith('DEV') ? 'Devolución interna' : 'Nota crédito'
  return 'Abono'
}
