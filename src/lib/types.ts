export type BranchId = 'armenia' | 'quimbaya'
export type PriceList = 'detal' | 'distribuidor'
export type Role = 'owner' | 'seller'
/** factura = electronic invoice (also to consumidor final), pos = electronic POS ticket, interna = sale with no electronic document (only if the accountant enables it). */
export type DocType = 'pos' | 'factura' | 'interna'

export type User = {
  id: string
  name: string
  role: Role
  /** Sellers only see their own branch. The owner sees every branch. */
  branch: BranchId | null
  pin?: string
  /** Only people who sign in a device (the owner) have an email. */
  email?: string
  /** Max line discount without the owner's PIN. */
  maxDiscountPct: number
  active: boolean
}

export type Lot = { code: string; expiresAt: string; qty: number; branch: BranchId }

export type Variant = {
  id: string
  productId: string
  /** "Única" when the product has no variants. */
  name: string
  barcodes: string[]
  /** Final prices (IVA included), COP. */
  priceRetail: number
  priceWholesale: number
  /** Average unit cost before IVA. */
  cost: number
  stock: Record<BranchId, number>
  minStock: number
  lots: Lot[]
  /** Active promotion (e.g. products close to expiring): percent off until a date. */
  promoPct?: number
  promoUntil?: string
}

export type Product = {
  id: string
  name: string
  brand: string
  category: string
  /** 19, 5 or 0. */
  taxRate: number
  isService?: boolean
  variants: Variant[]
}

export type Customer = {
  id: string
  name: string
  docType: 'CC' | 'NIT' | 'CE' | 'PP'
  docNumber: string
  email: string
  phone: string
  city: string
  address: string
  kind: 'detal' | 'mayorista'
  /** Days between WhatsApp reminders for credit ("fiado"). 0 = off. */
  reminderEveryDays: number
}

export type PaymentMethodKind = 'inmediato' | 'entidad' | 'fiado'

export type PaymentMethod = {
  id: string
  name: string
  kind: PaymentMethodKind
  /** Surcharge charged to the customer, wholesale list only. */
  surchargeWholesalePct: number
  /** Commission the entity charges Lila. */
  commissionPct: number
  commissionPlusTax: boolean
  payoutDays: number
  accountId: string | null
  opensDrawer: boolean
}

export type Account = { id: string; name: string; type: 'caja' | 'banco' | 'billetera' }

export type SaleLine = {
  variantId: string
  name: string
  qty: number
  /** Final unit price, IVA included. */
  unitPrice: number
  taxRate: number
  unitCost: number
  note?: string
  /** Percent discount applied on this line (already reflected in unitPrice). */
  discountPct?: number
}

export type Payment = {
  methodId: string
  accountId: string | null
  /** Base amount covered by this method (before surcharge). */
  amount: number
  surcharge: number
}

export type DianStatus = 'pendiente' | 'enviando' | 'aceptada' | 'rechazada' | 'no_aplica'

export type Sale = {
  id: string
  number: string
  docType: DocType
  dianStatus: DianStatus
  /** Last answer of the DIAN when it rejected the document. */
  dianMessage?: string
  cufe: string | null
  priceList: PriceList
  branch: BranchId
  sellerId: string
  customerId: string | null
  lines: SaleLine[]
  payments: Payment[]
  subtotal: number
  surchargeTotal: number
  total: number
  tax: number
  cost: number
  createdAt: string
  status: 'activa' | 'anulada' | 'devolucion_parcial'
  creditNotes: CreditNote[]
  quoteId?: string
}

export type CreditNote = {
  id: string
  number: string
  reason: string
  amount: number
  lines: { variantId: string; qty: number }[]
  createdAt: string
  approvedBy: string
}

export type Quote = {
  id: string
  number: string
  customerId: string | null
  customerName: string
  priceList: PriceList
  lines: SaleLine[]
  total: number
  validUntil: string
  status: 'abierta' | 'convertida' | 'vencida'
  createdAt: string
  saleId?: string
}

export type TransferLine = { variantId: string; name: string; qtySent: number; qtyReceived: number | null }

export type Transfer = {
  id: string
  number: string
  from: BranchId
  to: BranchId
  lines: TransferLine[]
  status: 'en_camino' | 'recibido' | 'con_diferencias'
  sentBy: string
  receivedBy: string | null
  createdAt: string
  receivedAt: string | null
}

export type KardexType = 'venta' | 'compra' | 'traslado_salida' | 'traslado_entrada' | 'ajuste' | 'devolucion' | 'inicial'

export type KardexEntry = {
  id: string
  variantId: string
  branch: BranchId
  type: KardexType
  qty: number
  balance: number
  ref: string
  userId: string
  at: string
}

export type Receivable = {
  id: string
  saleId: string
  saleNumber: string
  methodId: string
  gross: number
  commission: number
  commissionTax: number
  net: number
  dueDate: string
  status: 'pendiente' | 'recibido'
  receivedAt: string | null
}

export type CreditMovement = {
  id: string
  customerId: string
  type: 'cargo' | 'abono'
  amount: number
  ref: string
  methodId?: string
  branch: BranchId
  userId: string
  at: string
}

export type Expense = {
  id: string
  category: string
  description: string
  amount: number
  tax: number
  branch: BranchId
  accountId: string
  userId: string
  at: string
}

export type PurchaseLine = { variantId: string; name: string; qty: number; unitCost: number; taxRate: number }

export type Purchase = {
  id: string
  supplier: string
  supplierNit: string
  invoiceNumber: string
  branch: BranchId
  lines: PurchaseLine[]
  subtotal: number
  tax: number
  total: number
  source: 'xml' | 'manual'
  createdAt: string
}

export type CashSession = {
  id: string
  branch: BranchId
  openedBy: string
  openedAt: string
  openingCash: number
  closedBy: string | null
  closedAt: string | null
  countedCash: number | null
  expectedCash: number | null
  difference: number | null
}

export type ThirdPartyCollection = {
  id: string
  entity: string
  customerName: string
  customerDoc: string
  amount: number
  branch: BranchId
  userId: string
  at: string
  verified: boolean
}

export type AuditSeverity = 'info' | 'warning' | 'critical'

export type AuditEvent = {
  id: string
  at: string
  userId: string
  branch: BranchId | null
  action: string
  detail: string
  severity: AuditSeverity
}

export type DrawerOpening = { id: string; at: string; userId: string; branch: BranchId; reason: string; saleId: string | null }

export type Branch = { id: BranchId; name: string; address: string; phone: string; cashBase: number }

export type InvoicingSettings = {
  /** Legal data printed on every ticket. */
  companyName?: string
  nit?: string
  taxRegime?: string
  provider: string
  environment: 'habilitacion' | 'produccion'
  posPrefix: string
  fePrefix: string
  resolution: string
  rangeFrom: number
  rangeTo: number
  validUntil: string
  /** Clave técnica of the numbering range (from the DIAN, used for the CUFE). */
  technicalKey?: string
  /** Prefix authorized for contingency invoices (when the store has no internet). */
  contingencyPrefix?: string
  /** Electronic POS ticket available at the register. */
  posEnabled: boolean
  /** Sales without an electronic document (decided by the accountant). They still count in every report. */
  internalEnabled: boolean
}

export type WebOrder = {
  id: string
  number: number
  customerName: string
  customerDoc: string
  phone: string
  city: string
  priceList: PriceList
  lines: SaleLine[]
  shipping: number
  total: number
  paymentMethod: string
  paid: boolean
  wantsInvoice: boolean
  status: 'nuevo' | 'preparando' | 'despachado'
  branch: BranchId | null
  saleId: string | null
  createdAt: string
}

export type CountLine = { variantId: string; name: string; expected: number; counted: number | null }

export type InventoryCount = {
  id: string
  number: string
  branch: BranchId
  scope: string
  lines: CountLine[]
  status: 'en_conteo' | 'por_aprobar' | 'aplicado'
  countedBy: string | null
  approvedBy: string | null
  createdAt: string
  closedAt: string | null
}

export type Promotion = {
  id: string
  variantId: string
  name: string
  pct: number
  until: string
  reason: 'vencimiento' | 'manual'
  channels: ('tienda' | 'web')[]
  createdAt: string
}

export type BankLine = {
  id: string
  accountId: string
  date: string
  description: string
  amount: number
  matchedWith: string | null
}

export type Employee = {
  id: string
  name: string
  docNumber: string
  branch: BranchId
  salary: number
  transportAid: number
  startDate: string
}

export type PayrollRun = {
  id: string
  period: string
  employeeId: string
  devengado: number
  deducciones: number
  neto: number
  cune: string | null
  status: 'pendiente' | 'aceptada'
  createdAt: string
}
