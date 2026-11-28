import type { BranchId, PriceList } from './types'

const cop = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })

export const money = (n: number) => cop.format(Math.round(n))

export const docTypeName = { pos: 'Tiquete POS electrónico', factura: 'Factura electrónica', interna: 'Sin documento electrónico' } as const

export const branchName: Record<BranchId, string> = { armenia: 'Armenia', quimbaya: 'Quimbaya' }
export const priceListName: Record<PriceList, string> = { detal: 'Detal', distribuidor: 'Distribuidor' }

export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('es-CO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

export const dateOnly = (iso: string) =>
  new Date(iso).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' })

export const daysFromNow = (iso: string) => Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000)

/** IVA contained in a final price. Prices are stored IVA included. */
export const taxOf = (finalPrice: number, rate: number) => (rate > 0 ? finalPrice - finalPrice / (1 + rate / 100) : 0)

export const baseOf = (finalPrice: number, rate: number) => finalPrice - taxOf(finalPrice, rate)

export const uid = () => crypto.randomUUID()

export const randomCufe = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(48)), b => b.toString(16).padStart(2, '0')).join('')

/** Colombian NIT check digit (DIAN algorithm). */
export function nitCheckDigit(nit: string): number {
  const weights = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71]
  const digits = nit.replace(/\D/g, '').split('').reverse()
  const sum = digits.reduce((acc, d, i) => acc + Number(d) * (weights.at(i) ?? 0), 0)
  const r = sum % 11
  return r > 1 ? 11 - r : r
}
