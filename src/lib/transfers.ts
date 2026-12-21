/**
 * Transfers to verify: every payment by Nequi, Daviplata, Bre-B key or bank transfer stays
 * "por verificar" until the owner or the accountant confirms, looking at the bank, that the money
 * really came in. A screenshot of a receipt is never proof.
 */
import type { BranchId, CreditMovement, PaymentMethod, Sale, TransferCheck } from './types'

/** Methods that are checked when the method has no explicit setting. */
export const VERIFY_BY_DEFAULT = ['nequi', 'daviplata', 'llave', 'transferencia']

export const needsCheck = (m: PaymentMethod | undefined) => !!m && (m.verify ?? VERIFY_BY_DEFAULT.includes(m.id))

export type TransferItem = {
  kind: 'venta' | 'abono'
  /** Sale id or credit-movement id. */
  id: string
  /** Index of the payment inside the sale (0 for a payment on credit). */
  index: number
  ref: string
  at: string
  branch: BranchId
  userId: string
  customerId: string | null
  methodId: string
  accountId: string | null
  amount: number
  check?: TransferCheck
}

export function transferItems(sales: Sale[], credit: CreditMovement[], methods: PaymentMethod[]): TransferItem[] {
  const method = (id: string | undefined) => methods.find(m => m.id === id)
  const out: TransferItem[] = []
  for (const s of sales)
    s.payments.forEach((p, index) => {
      if (!needsCheck(method(p.methodId)) || p.amount + p.surcharge <= 0) return
      out.push({
        kind: 'venta',
        id: s.id,
        index,
        ref: s.number,
        at: s.createdAt,
        branch: s.branch,
        userId: s.sellerId,
        customerId: s.customerId,
        methodId: p.methodId,
        accountId: p.accountId ?? method(p.methodId)?.accountId ?? null,
        amount: p.amount + p.surcharge,
        check: p.check,
      })
    })
  for (const m of credit)
    if (m.type === 'abono' && needsCheck(method(m.methodId)))
      out.push({
        kind: 'abono',
        id: m.id,
        index: 0,
        ref: m.number ?? 'Abono',
        at: m.at,
        branch: m.branch,
        userId: m.userId,
        customerId: m.customerId,
        methodId: m.methodId!,
        accountId: m.accountId ?? method(m.methodId)?.accountId ?? null,
        amount: m.amount,
        check: m.check,
      })
  return out.sort((a, b) => b.at.localeCompare(a.at))
}
