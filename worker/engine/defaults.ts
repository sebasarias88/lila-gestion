import { DEFAULT_QUOTE_MESSAGE } from '../../src/lib/quoteMessage'
import type { Account, Branch, InvoicingSettings, PaymentMethod, Product } from '../../src/lib/types'

/**
 * Lila Store's starting settings, written once when the owner sets up the system.
 * Everything here can be changed later in Configuración.
 */
export const defaultAccounts: Account[] = [
  { id: 'caja-armenia', name: 'Caja Armenia', type: 'caja' },
  { id: 'caja-quimbaya', name: 'Caja Quimbaya', type: 'caja' },
  { id: 'bancolombia', name: 'Bancolombia', type: 'banco' },
  { id: 'nequi', name: 'Nequi', type: 'billetera' },
  { id: 'daviplata', name: 'Daviplata', type: 'billetera' },
  { id: 'caja-contadora', name: 'Caja de la contadora', type: 'caja' },
]

const pm = (id: string, name: string, kind: PaymentMethod['kind'], accountId: string | null, extra: Partial<PaymentMethod> = {}): PaymentMethod => ({
  id,
  name,
  kind,
  surchargeWholesalePct: 0,
  commissionPct: 0,
  commissionPlusTax: false,
  payoutDays: 0,
  accountId,
  opensDrawer: false,
  ...extra,
})

export const defaultPaymentMethods: PaymentMethod[] = [
  pm('efectivo', 'Efectivo', 'inmediato', null, { opensDrawer: true }),
  pm('nequi', 'Nequi', 'inmediato', 'nequi'),
  pm('daviplata', 'Daviplata', 'inmediato', 'daviplata'),
  pm('llave', 'Llave (Bre-B)', 'inmediato', 'bancolombia'),
  pm('transferencia', 'Transferencia Bancolombia', 'inmediato', 'bancolombia'),
  pm('debito', 'Tarjeta débito', 'inmediato', 'bancolombia'),
  pm('credito', 'Tarjeta crédito', 'inmediato', 'bancolombia', { surchargeWholesalePct: 5 }),
  pm('addi', 'Addi', 'entidad', 'bancolombia', { surchargeWholesalePct: 6.5, commissionPct: 6.5, commissionPlusTax: true, payoutDays: 30 }),
  pm('sistecredito', 'Sistecrédito', 'entidad', 'bancolombia', { surchargeWholesalePct: 3.5, commissionPct: 3.5, payoutDays: 45 }),
  pm('sumaspay', 'SumasPay', 'entidad', 'bancolombia', { payoutDays: 1 }),
  pm('fiado', 'Fiado (crédito)', 'fiado', null),
  pm('wompi', 'Wompi (web)', 'inmediato', 'bancolombia'),
  pm('saldo', 'Saldo a favor del cliente', 'fiado', null),
  pm('proveedor', 'Consignación directa a proveedor', 'inmediato', null),
]

export const defaultBranches: Branch[] = [
  { id: 'armenia', name: 'Armenia', address: '', phone: '', cashBase: 200000 },
  { id: 'quimbaya', name: 'Quimbaya', address: '', phone: '', cashBase: 150000 },
]

export const defaultInvoicing: InvoicingSettings = {
  provider: 'Por definir',
  environment: 'habilitacion',
  posPrefix: 'POSE',
  fePrefix: 'LG',
  resolution: '',
  rangeFrom: 1,
  rangeTo: 1,
  validUntil: '',
  posEnabled: false,
  internalEnabled: false,
  quoteMessage: DEFAULT_QUOTE_MESSAGE,
}

/** Free-priced service line used for shipping and deliveries. */
export const shippingProduct: Product = {
  id: 'p-fletes',
  name: 'Fletes y domicilios',
  brand: '—',
  category: 'Servicios',
  taxRate: 0,
  isService: true,
  variants: [{ id: 'p-fletes-v1', productId: 'p-fletes', name: 'Única', barcodes: [], priceRetail: 0, priceWholesale: 0, cost: 0, stock: { armenia: 0, quimbaya: 0 }, minStock: 0, lots: [] }],
}
