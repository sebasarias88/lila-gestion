import { useMemo } from 'react'
import { staticData } from '@/lib/backend'
import { balances, ledgerLines } from '@/lib/ledger'
import { useCashSessions, useCollections, useCreditMovements, useExpenses, useMoneyMoves, usePurchases, useReceivables, useSales, useSettlements, useSupplierPayments } from '@/lib/queries'

/** Ledger of every account (cash boxes, banks, wallets, the accountant's box, credit cards) and their balances. */
export function useLedger() {
  const sales = useSales()
  const credit = useCreditMovements()
  const collections = useCollections()
  const expenses = useExpenses()
  const purchases = usePurchases()
  const supplierPayments = useSupplierPayments()
  const moneyMoves = useMoneyMoves()
  const receivables = useReceivables()
  const settlements = useSettlements()
  const sessions = useCashSessions()
  const all = [sales, credit, collections, expenses, purchases, supplierPayments, moneyMoves, receivables, settlements, sessions]
  const loading = all.some(q => q.isLoading)
  const lines = useMemo(
    () =>
      loading
        ? []
        : ledgerLines({
            accounts: staticData.accounts,
            paymentMethods: staticData.paymentMethods,
            sales: sales.data,
            creditMovements: credit.data,
            collections: collections.data,
            expenses: expenses.data,
            purchases: purchases.data,
            supplierPayments: supplierPayments.data,
            moneyMoves: moneyMoves.data,
            receivables: receivables.data,
            settlements: settlements.data,
            cashSessions: sessions.data,
          }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loading, sales.data, credit.data, collections.data, expenses.data, purchases.data, supplierPayments.data, moneyMoves.data, receivables.data, settlements.data, sessions.data],
  )
  const byAccount = useMemo(() => balances(lines), [lines])
  return { loading, lines, balances: byAccount }
}
