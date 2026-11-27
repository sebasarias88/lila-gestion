import type { PaymentMethod, PriceList, Product, SaleLine } from './types'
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
    return [
      {
        variantId: variant.id,
        name: variantLabel(product, variant.name),
        qty: l.qty,
        unitPrice: product.isService ? (l.customPrice ?? 0) : listPrice,
        taxRate: product.taxRate,
        unitCost: variant.cost,
        note: l.note,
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
