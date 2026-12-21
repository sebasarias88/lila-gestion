import { useCallback, useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './backend'

/** One place for every cache key, so invalidation never misses one. */
export const qk = {
  products: ['products'] as const,
  sales: ['sales'] as const,
  quotes: ['quotes'] as const,
  quote: (id: string) => ['quotes', id] as const,
  transfers: ['transfers'] as const,
  purchases: ['purchases'] as const,
  customers: ['customers'] as const,
  credit: ['credit'] as const,
  receivables: ['receivables'] as const,
  expenses: ['expenses'] as const,
  cashSessions: ['cash', 'sessions'] as const,
  cashSummary: (id: string) => ['cash', 'summary', id] as const,
  collections: ['collections'] as const,
  audit: ['audit'] as const,
  kardex: (variantId: string) => ['kardex', variantId] as const,
  webOrders: ['web-orders'] as const,
  counts: ['counts'] as const,
  bank: ['bank'] as const,
  payroll: ['payroll'] as const,
  suppliers: ['suppliers'] as const,
  supplierPayments: ['supplier-payments'] as const,
  moneyMoves: ['money-moves'] as const,
  settlements: ['settlements'] as const,
  customerCredit: (id: string) => ['credit', 'customer', id] as const,
}

export const useProducts = () => useQuery({ queryKey: qk.products, queryFn: api.products })
export const useSales = () => useQuery({ queryKey: qk.sales, queryFn: api.sales })
export const useQuotes = () => useQuery({ queryKey: qk.quotes, queryFn: api.quotes })
export const useQuote = (id: string) => useQuery({ queryKey: qk.quote(id), queryFn: () => api.quote(id) })
export const useTransfers = () => useQuery({ queryKey: qk.transfers, queryFn: api.transfers })
export const usePurchases = () => useQuery({ queryKey: qk.purchases, queryFn: api.purchases })
export const useCustomers = () => useQuery({ queryKey: qk.customers, queryFn: api.customers })
export const useCreditMovements = () => useQuery({ queryKey: qk.credit, queryFn: api.creditMovements })
export const useReceivables = () => useQuery({ queryKey: qk.receivables, queryFn: api.receivables })
export const useExpenses = () => useQuery({ queryKey: qk.expenses, queryFn: api.expenses })
export const useCashSessions = () => useQuery({ queryKey: qk.cashSessions, queryFn: api.cashSessions })
export const useCashSummary = (id: string | undefined) => useQuery({ queryKey: qk.cashSummary(id ?? ''), queryFn: () => api.cashSummary(id!), enabled: !!id })
export const useCollections = () => useQuery({ queryKey: qk.collections, queryFn: api.collections })
export const useAudit = () => useQuery({ queryKey: qk.audit, queryFn: api.audit })
export const useKardex = (variantId: string | null) => useQuery({ queryKey: qk.kardex(variantId ?? ''), queryFn: () => api.kardex(variantId!), enabled: !!variantId })

export const useWebOrders = () => useQuery({ queryKey: qk.webOrders, queryFn: api.webOrders, refetchInterval: 15_000 })
export const useCounts = () => useQuery({ queryKey: qk.counts, queryFn: api.counts })
export const useBankLines = () => useQuery({ queryKey: qk.bank, queryFn: api.bankLines })
export const usePayroll = () => useQuery({ queryKey: qk.payroll, queryFn: api.payroll })
export const useSuppliers = () => useQuery({ queryKey: qk.suppliers, queryFn: api.suppliers })
export const useSupplierPayments = () => useQuery({ queryKey: qk.supplierPayments, queryFn: api.supplierPayments })
export const useMoneyMoves = () => useQuery({ queryKey: qk.moneyMoves, queryFn: api.moneyMoves })
export const useSettlements = () => useQuery({ queryKey: qk.settlements, queryFn: api.settlements })
export const useCustomerCredit = (id: string | null) => useQuery({ queryKey: qk.customerCredit(id ?? ''), queryFn: () => api.customerCredit(id!), enabled: !!id })

/** Every money-related cache: after a payment, transfer or closing they all refresh. */
export const moneyKeys = [
  qk.cashSessions,
  ['cash'],
  qk.moneyMoves,
  qk.supplierPayments,
  qk.purchases,
  qk.expenses,
  qk.credit,
  qk.receivables,
  qk.collections,
  qk.settlements,
  qk.sales,
  qk.audit,
] as const

/**
 * Mutation helper: after success, invalidate the listed caches.
 * networkMode 'always' because the demo backend is local (local-first);
 * the DIAN step itself decides what to do when there is no internet.
 */
export function useAction<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>, invalidate: readonly (readonly unknown[])[]) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    networkMode: 'always',
    onSuccess: () => Promise.all(invalidate.map(queryKey => qc.invalidateQueries({ queryKey }))),
  })
}

/**
 * Turns an internal reference (LG5, NC2) into the official DIAN number Factus assigned
 * (SETP990049754, NC3062). Documents without one keep the internal reference.
 */
export function useOfficialNumber() {
  const sales = useSales()
  const map = useMemo(() => {
    const m = new Map<string, string>()
    for (const s of sales.data ?? []) {
      if (s.dianNumber) m.set(s.number, s.dianNumber)
      for (const c of s.creditNotes ?? []) if (c.dianNumber) m.set(c.number, c.dianNumber)
    }
    return m
  }, [sales.data])
  return useCallback((ref: string) => map.get(ref) ?? ref, [map])
}
