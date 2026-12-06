import { useMemo } from 'react'
import { create } from 'zustand'
import { buildJournal, usePuc, type JournalEntry } from '@/lib/accounting'
import { staticData } from '@/lib/backend'
import {
  useCashSessions,
  useCollections,
  useCreditMovements,
  useCustomers,
  useExpenses,
  useMoneyMoves,
  useProducts,
  usePurchases,
  useReceivables,
  useSales,
  useSettlements,
  useSupplierPayments,
  useSuppliers,
} from '@/lib/queries'

/**
 * "Solo documentos electrónicos": the accountant's view of only what was transmitted to the DIAN.
 * Internal sales (and their Addi/fiado receivables) are left out; the "Todos" view is the real business.
 */
type ScopeState = {
  electronicOnly: boolean
  setElectronicOnly: (v: boolean) => void
}
export const useBookScope = create<ScopeState>()(set => ({
  electronicOnly: false,
  setElectronicOnly: electronicOnly => set({ electronicOnly }),
}))

/** Every source the books are built from, cached by TanStack Query, combined in one memo. */
export function useBooks() {
  const sales = useSales()
  const purchases = usePurchases()
  const expenses = useExpenses()
  const receivables = useReceivables()
  const credit = useCreditMovements()
  const collections = useCollections()
  const customers = useCustomers()
  const products = useProducts()
  const suppliers = useSuppliers()
  const supplierPayments = useSupplierPayments()
  const moneyMoves = useMoneyMoves()
  const settlements = useSettlements()
  const sessions = useCashSessions()
  const puc = usePuc(staticData.accounts)
  const all = [sales, purchases, expenses, receivables, credit, collections, customers, products, suppliers, supplierPayments, moneyMoves, settlements, sessions]
  const loading = all.some(q => q.isLoading)
  const electronicOnly = useBookScope(s => s.electronicOnly)

  const scoped = useMemo(() => {
    const allSales = sales.data ?? []
    if (!electronicOnly)
      return {
        sales: allSales,
        receivables: receivables.data ?? [],
        credit: credit.data ?? [],
        hidden: 0,
      }
    const internal = new Set(allSales.filter(s => s.docType === 'interna').map(s => s.id))
    const internalNumbers = new Set(allSales.filter(s => internal.has(s.id)).map(s => s.number))
    return {
      sales: allSales.filter(s => !internal.has(s.id)),
      receivables: (receivables.data ?? []).filter(x => !x.saleId || !internal.has(x.saleId)),
      credit: (credit.data ?? []).filter(m => !internalNumbers.has(m.ref)),
      hidden: internal.size,
    }
  }, [electronicOnly, sales.data, receivables.data, credit.data])

  const journal = useMemo<JournalEntry[]>(() => {
    if (loading) return []
    return buildJournal({
      sales: scoped.sales,
      purchases: purchases.data ?? [],
      expenses: expenses.data ?? [],
      receivables: scoped.receivables,
      creditMovements: scoped.credit,
      collections: collections.data ?? [],
      customers: customers.data ?? [],
      products: products.data ?? [],
      suppliers: suppliers.data ?? [],
      supplierPayments: supplierPayments.data ?? [],
      moneyMoves: moneyMoves.data ?? [],
      settlements: settlements.data ?? [],
      cashSessions: sessions.data ?? [],
      paymentMethods: staticData.paymentMethods,
      accounts: staticData.accounts,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, scoped, purchases.data, expenses.data, collections.data, customers.data, products.data, suppliers.data, supplierPayments.data, moneyMoves.data, settlements.data, sessions.data])

  return {
    loading,
    journal,
    puc,
    electronicOnly,
    hiddenInternal: scoped.hidden,
    sales: scoped.sales,
    purchases: purchases.data ?? [],
    expenses: expenses.data ?? [],
    receivables: scoped.receivables,
    customers: customers.data ?? [],
    suppliers: suppliers.data ?? [],
    supplierPayments: supplierPayments.data ?? [],
    moneyMoves: moneyMoves.data ?? [],
    settlements: settlements.data ?? [],
    sessions: sessions.data ?? [],
    collections: collections.data ?? [],
    credit: scoped.credit,
  }
}
