export type BranchId = 'armenia' | 'quimbaya'
export type PriceList = 'detal' | 'distribuidor'
/** owner = Diana, seller = register, accountant = the accountant (books, supplier payments from her own cash box). */
export type Role = 'owner' | 'seller' | 'accountant'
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
  /** Deleted by the owner: hidden from the catalog and the register; old sales keep its name. */
  archived?: boolean
  archivedAt?: string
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
  /** Payments by this method stay "por verificar" until someone confirms in the bank that they came in. */
  verify?: boolean
}

/**
 * Where money is. A credit card ("tarjeta") is a debt account: paying with it moves the debt
 * from the supplier to the card, and paying the card takes money from another account.
 */
export type Account = { id: string; name: string; type: 'caja' | 'banco' | 'billetera' | 'tarjeta'; openingBalance?: number }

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
  /** "Consignación a proveedor": the customer paid a supplier directly; it lowers what Lila owes that supplier. */
  supplierId?: string
  /** Transfer confirmed (or not) against the bank by the owner or the accountant. */
  check?: TransferCheck
}

export type TransferCheck = { status: 'verificada' | 'no_recibida'; by: string; at: string; note?: string }

export type DianStatus = 'pendiente' | 'enviando' | 'aceptada' | 'rechazada' | 'no_aplica'

export type Sale = {
  id: string
  number: string
  docType: DocType
  dianStatus: DianStatus
  /** Last answer of the DIAN when it rejected the document. */
  dianMessage?: string
  cufe: string | null
  /** Official number in the DIAN numbering range, given by the provider (Factus). */
  dianNumber?: string
  /** Link encoded in the QR of the invoice and public page of the document. */
  dianQr?: string
  dianUrl?: string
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

/**
 * How the money of a return goes back to the customer.
 * efectivo = out of the branch cash box; cuenta = transfer from an account; saldo = credit in favor
 * for a next purchase (exchanges); fiado = lowers what the customer owes; entidad = Addi/Sistecrédito reverse it.
 */
export type RefundMethod = 'efectivo' | 'cuenta' | 'saldo' | 'fiado' | 'entidad'

export type CreditNote = {
  id: string
  number: string
  reason: string
  amount: number
  lines: { variantId: string; qty: number }[]
  createdAt: string
  approvedBy: string
  refund?: { method: RefundMethod; accountId?: string; amount: number }[]
  /** The electronic credit note sent to the DIAN (it references the invoice CUFE). */
  dianStatus?: DianStatus
  cude?: string | null
  dianMessage?: string
  /** Official number of the credit note in its DIAN range (from Factus). */
  dianNumber?: string
  userId?: string
  branch?: BranchId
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
  /** Last time it was edited (it keeps its number). */
  updatedAt?: string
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
  /** anulada = the sale was returned before the entity paid. */
  status: 'pendiente' | 'recibido' | 'anulada'
  receivedAt: string | null
  settlementId?: string
}

export type CreditMovement = {
  id: string
  customerId: string
  /** cargo = sale on credit (ref = invoice number); abono = payment or credit note. */
  type: 'cargo' | 'abono'
  amount: number
  ref: string
  /** Receipt number of a payment ("RC123"), printed on the customer's slip. */
  number?: string
  methodId?: string
  /** Account the payment went into (when it was not cash at the counter). */
  accountId?: string
  /** Customer paid a supplier directly. */
  supplierId?: string
  /** Which invoices this payment covered, oldest first. */
  allocations?: { ref: string; amount: number }[]
  /** Transfer confirmed (or not) against the bank. */
  check?: TransferCheck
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
  /** Shipping paid for a customer's order: the sale it belongs to. */
  saleRef?: string
}

export type Supplier = {
  id: string
  name: string
  nit: string
  phone: string
  email: string
  city: string
  /** Where to pay: bank, account type and number, as the supplier gave it. */
  bankInfo: string
  /** Usual credit days. */
  creditDays: number
  notes: string
  active: boolean
}

export type PurchaseLine = {
  variantId: string
  name: string
  qty: number
  /** Unit cost on the supplier's invoice, before IVA. */
  unitCost: number
  taxRate: number
  /** Share of the freight per unit (freight ÷ units of the invoice). */
  freightUnit?: number
  /** New sale prices set when entering the purchase (optional). */
  priceRetail?: number
  priceWholesale?: number
}

export type Purchase = {
  id: string
  supplierId?: string
  supplier: string
  supplierNit: string
  invoiceNumber: string
  branch: BranchId
  lines: PurchaseLine[]
  subtotal: number
  tax: number
  /** What is owed to the supplier (subtotal + IVA, plus freight when the supplier charged it). */
  total: number
  source: 'xml' | 'manual'
  createdAt: string
  userId?: string
  /** Freight of this purchase. It is added to the cost of each unit. */
  freight?: { amount: number; paidTo: 'proveedor' | 'transportadora'; carrier?: string; accountId?: string }
  dueDate?: string
  /** Kept up to date with every payment. */
  paid?: number
  status?: 'pendiente' | 'parcial' | 'pagada'
  /** Corrections made after it was entered: who, when, why and the totals before. */
  edits?: { at: string; userId: string; reason: string; before: { invoiceNumber: string; subtotal: number; tax: number; total: number } }[]
}

/** Comprobante de egreso: a payment to a supplier and where the money came from. */
export type SupplierPayment = {
  id: string
  number: string
  supplierId: string
  amount: number
  /** Account the money left (a credit card makes the debt move to the card). */
  accountId: string | null
  /** The customer deposited to the supplier directly (no money passed through Lila). */
  fromCustomer?: { customerId: string | null; name: string; ref: string }
  allocations: { purchaseId: string; invoiceNumber: string; amount: number }[]
  note: string
  userId: string
  at: string
}

/**
 * Money that moves between accounts or leaves the business without being an expense:
 * owner's withdrawals, transfers between cash boxes and banks, credit card payments, contributions.
 */
export type MoneyMove = {
  id: string
  number: string
  kind: 'traslado' | 'retiro' | 'aporte' | 'pago_tarjeta' | 'ajuste' | 'devolucion'
  /** null = outside the business (the owner's pocket, for example). */
  from: string | null
  to: string | null
  amount: number
  note: string
  branch: BranchId | null
  userId: string
  at: string
  /** Cash session it happened in, when it touched a register. */
  sessionId?: string
  /** Done at the cash closing (withdrawal of the day, new base, counted difference). */
  atClose?: boolean
}

/** Crossing what an entity owes Lila (sales with Addi/Sistecrédito) with the collections Lila keeps for it. */
export type Settlement = {
  id: string
  number: string
  methodId: string
  receivableIds: string[]
  collectionIds: string[]
  /** Net of commissions. */
  receivablesNet: number
  commissions: number
  collectionsTotal: number
  /** > 0 the entity pays Lila; < 0 Lila pays the entity. */
  net: number
  accountId: string
  userId: string
  at: string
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
  /** Taken by the owner at the close, and where it went. */
  closingWithdrawal?: number
  withdrawalTo?: string | null
  /** Left in the drawer for the next day. */
  leftInDrawer?: number
  note?: string
  /** Corrections of the opening cash: who, when, from what to what and why. */
  openingEdits?: { at: string; userId: string; from: number; to: number; reason: string }[]
  /** The full summary as it was at the close, so the history never changes. */
  summary?: CashSummaryData
}

export type CashSummaryData = {
  salesCount: number
  salesTotal: number
  byMethod: { methodId: string; total: number }[]
  cashSales: number
  abonosCash: number
  abonosTotal: number
  collectionsTotal: number
  cashExpensesTotal: number
  cashRefunds: number
  withdrawals: number
  contributions: number
  returnsTotal: number
  drawerOpenings: number
  expectedCash: number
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
  /** Delivered to the entity (crossed in a settlement). */
  verified: boolean
  settlementId?: string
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
  /** Factus numbering ranges used for invoices and credit notes (only needed when several are active). */
  factusRangeId?: number
  factusCreditNoteRangeId?: number
  /** Factus numbering range for the electronic payroll (prefix chosen by Lila, no DIAN resolution needed). */
  factusPayrollRangeId?: number | string
  /** Prefix authorized for contingency invoices (when the store has no internet). */
  contingencyPrefix?: string
  /** WhatsApp message sent with a quote. {cliente}, {numero}, {total}, {vigencia}, {productos}, {tienda} are replaced. */
  quoteMessage?: string
  /** Electronic POS ticket available at the register. */
  posEnabled: boolean
  /** Sales without an electronic document (decided by the accountant). They still count in every report. */
  internalEnabled: boolean
}

export type WebOrder = {
  id: string
  /** Id of the order in lilastore.com.co (Supabase); the same order sent twice updates this one. */
  externalId?: string
  number: number
  customerName: string
  customerDocType?: Customer['docType']
  customerDoc: string
  email?: string
  address?: string
  delivery?: 'envio' | 'recogida'
  phone: string
  city: string
  priceList: PriceList
  lines: SaleLine[]
  shipping: number
  /** Payment-method surcharge charged on the web (already inside `total`). */
  surcharge?: number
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
  docType?: 'CC' | 'CE' | 'PP'
  docNumber: string
  position?: string
  email?: string
  branch: BranchId
  salary: number
  transportAid: number
  startDate: string
  /** Electronic payroll data: where the employee lives, the contract and how the salary is paid. */
  address?: string
  contractType?: '1' | '2' | '3' | '4' | '5'
  payMethod?: 'efectivo' | 'transferencia'
  bankName?: string
  accountType?: '1' | '2' | '3'
  accountNumber?: string
}

export type PayrollRun = {
  id: string
  period: string
  employeeId: string
  devengado: number
  deducciones: number
  neto: number
  cune: string | null
  status: 'pendiente' | 'aceptada' | 'rechazada'
  dianMessage?: string
  /** Account the salary was paid from. */
  accountId?: string
  detail?: { salary: number; transportAid: number; health: number; pension: number }
  createdAt: string
}
