import type { PaymentMethod, PriceList, Product, SaleLine, Variant } from './types'
import type { CartLine } from './session'
import { taxOf } from './format'

export function variantLabel(p: Product, variantName: string) {
  return variantName === 'Única' ? p.name : `${p.name} · ${variantName}`
}

export function indexVariants(products: Product[]) {
  const map = new Map<string, { product: Product; variant: Product['variants'][number] }>()
  for (const p of products) for (const v of p.variants) map.set(v.id, { product: p, variant: v })
  return map
}

/** Prices the cart for one price list. Free-priced lines (fletes) keep their typed price. */
export function priceCart(lines: CartLine[], products: Product[], priceList: PriceList): SaleLine[] {
  const idx = indexVariants(products)
  return lines.flatMap(l => {
    const found = idx.get(l.variantId)
    if (!found) return []
    const { product, variant } = found
    const listPrice = priceList === 'distribuidor' ? variant.priceWholesale : variant.priceRetail
    // The owner can type another price at the register: it replaces promotions and discounts.
    const typed = !product.isService && l.customPrice !== undefined
    const promo = typed ? 0 : activePromo(variant)
    const discount = (promo ? 1 - promo / 100 : 1) * (l.discountPct && !typed ? 1 - l.discountPct / 100 : 1)
    const notes = [
      l.note,
      typed ? `Precio cambiado (lista ${listPrice.toLocaleString('es-CO')})` : '',
      promo ? `Promoción ${promo}%` : '',
      l.discountPct && !typed ? `Descuento ${l.discountPct}%` : '',
    ]
      .filter(Boolean)
      .join(' · ')
    return [
      {
        variantId: variant.id,
        name: variantLabel(product, variant.name),
        qty: l.qty,
        unitPrice: product.isService || typed ? Math.round(l.customPrice ?? 0) : Math.round(listPrice * discount),
        taxRate: product.taxRate,
        unitCost: variant.cost,
        note: notes || undefined,
        discountPct: typed ? undefined : l.discountPct,
      },
    ]
  })
}

export const cartTotals = (lines: SaleLine[]) => {
  const total = lines.reduce((a, l) => a + l.unitPrice * l.qty, 0)
  const tax = lines.reduce((a, l) => a + taxOf(l.unitPrice * l.qty, l.taxRate), 0)
  return { total, tax, base: total - tax, units: lines.reduce((a, l) => a + l.qty, 0) }
}

/** Surcharges only apply on the wholesale list (owner's rule). */
export const surchargeFor = (method: PaymentMethod, amount: number, priceList: PriceList) =>
  priceList === 'distribuidor' ? Math.round((amount * method.surchargeWholesalePct) / 100) : 0

/** Percent of an active promotion on a variant (0 if none or expired). */
export const activePromo = (v: Variant) => (v.promoPct && v.promoUntil && v.promoUntil > new Date().toISOString() ? v.promoPct : 0)
