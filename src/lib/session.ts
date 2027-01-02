import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { BranchId, PriceList, SaleLine, User } from './types'
import { staticData } from './backend'

type SessionState = {
  userId: string | null
  /** Branch the owner is currently looking at (sellers are fixed to theirs). */
  ownerBranch: BranchId
  login: (userId: string) => void
  logout: () => void
  setOwnerBranch: (b: BranchId) => void
}

export const useSession = create<SessionState>()(
  persist(
    set => ({
      userId: null,
      ownerBranch: 'armenia',
      login: userId => set({ userId }),
      logout: () => set({ userId: null }),
      setOwnerBranch: ownerBranch => set({ ownerBranch }),
    }),
    { name: 'lila-gestion-session' },
  ),
)

export function useCurrentUser(): { user: User | null; branch: BranchId; isOwner: boolean } {
  const { userId, ownerBranch } = useSession()
  const user = staticData.users.find(u => u.id === userId) ?? null
  return { user, branch: user?.branch ?? ownerBranch, isOwner: user?.role === 'owner' }
}

/**
 * The POS cart stores products, never prices as the source of truth:
 * changing the price list recalculates every line instead of clearing the sale.
 */
export type CartLine = { variantId: string; qty: number; customPrice?: number; note?: string; discountPct?: number }

type CartState = {
  lines: CartLine[]
  priceList: PriceList
  customerId: string | null
  quoteId: string | null
  /** Quote being edited in the POS: saving updates it instead of creating a new one. */
  editingQuote: { id: string; number: string; customerName: string } | null
  add: (variantId: string, qty?: number) => void
  setQty: (variantId: string, qty: number) => void
  setCustomPrice: (variantId: string, price: number, note?: string) => void
  setDiscount: (variantId: string, pct: number) => void
  clearCustomPrice: (variantId: string) => void
  remove: (variantId: string) => void
  setPriceList: (p: PriceList) => void
  setCustomer: (id: string | null) => void
  loadQuote: (quoteId: string, priceList: PriceList, customerId: string | null, lines: SaleLine[]) => void
  editQuote: (quote: { id: string; number: string; customerName: string; priceList: PriceList; customerId: string | null; lines: SaleLine[] }) => void
  clear: () => void
}

export const useCart = create<CartState>()(
  persist(
    set => ({
      lines: [],
      priceList: 'detal',
      customerId: null,
      quoteId: null,
      editingQuote: null,
      add: (variantId, qty = 1) =>
        set(s => {
          const existing = s.lines.find(l => l.variantId === variantId)
          if (existing) return { lines: s.lines.map(l => (l.variantId === variantId ? { ...l, qty: l.qty + qty } : l)) }
          return { lines: [{ variantId, qty }, ...s.lines] }
        }),
      setQty: (variantId, qty) => set(s => ({ lines: s.lines.map(l => (l.variantId === variantId ? { ...l, qty: Math.max(1, qty) } : l)) })),
      setCustomPrice: (variantId, price, note) =>
        set(s => ({ lines: s.lines.map(l => (l.variantId === variantId ? { ...l, customPrice: price, note } : l)) })),
      clearCustomPrice: variantId => set(s => ({ lines: s.lines.map(l => (l.variantId === variantId ? { ...l, customPrice: undefined } : l)) })),
      setDiscount: (variantId, pct) => set(s => ({ lines: s.lines.map(l => (l.variantId === variantId ? { ...l, discountPct: pct || undefined } : l)) })),
      remove: variantId => set(s => ({ lines: s.lines.filter(l => l.variantId !== variantId) })),
      setPriceList: priceList => set({ priceList }),
      setCustomer: customerId => set({ customerId }),
      loadQuote: (quoteId, priceList, customerId, lines) =>
        set({ quoteId, editingQuote: null, priceList, customerId, lines: lines.map(l => ({ variantId: l.variantId, qty: l.qty, discountPct: l.discountPct })) }),
      editQuote: q =>
        set({
          quoteId: null,
          editingQuote: { id: q.id, number: q.number, customerName: q.customerName },
          priceList: q.priceList,
          customerId: q.customerId,
          lines: q.lines.map(l => ({ variantId: l.variantId, qty: l.qty, discountPct: l.discountPct })),
        }),
      clear: () => set({ lines: [], customerId: null, quoteId: null, editingQuote: null, priceList: 'detal' }),
    }),
    { name: 'lila-gestion-cart' },
  ),
)
