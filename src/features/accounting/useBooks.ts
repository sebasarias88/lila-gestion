import { useMemo } from 'react'
import { buildJournal, usePuc, type JournalEntry } from '@/lib/accounting'
import { useCollections, useCreditMovements, useCustomers, useExpenses, useProducts, usePurchases, useReceivables, useSales } from '@/lib/queries'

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
  const puc = usePuc()
  const all = [sales, purchases, expenses, receivables, credit, collections, customers, products]
  const loading = all.some(q => q.isLoading)

  const journal = useMemo<JournalEntry[]>(() => {
    if (loading) return []
    return buildJournal({
      sales: sales.data ?? [],
      purchases: purchases.data ?? [],
      expenses: expenses.data ?? [],
      receivables: receivables.data ?? [],
      creditMovements: credit.data ?? [],
      collections: collections.data ?? [],
      customers: customers.data ?? [],
      products: products.data ?? [],
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, sales.data, purchases.data, expenses.data, receivables.data, credit.data, collections.data, customers.data, products.data])

  return { loading, journal, puc, sales: sales.data ?? [], purchases: purchases.data ?? [], expenses: expenses.data ?? [], receivables: receivables.data ?? [], customers: customers.data ?? [] }
}
