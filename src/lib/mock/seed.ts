import type {
  Account,
  BankLine,
  Branch,
  Employee,
  Supplier,
  SupplierPayment,
  InventoryCount,
  InvoicingSettings,
  PayrollRun,
  WebOrder,
  AuditEvent,
  BranchId,
  CashSession,
  CreditMovement,
  Customer,
  DocType,
  Expense,
  KardexEntry,
  PaymentMethod,
  Product,
  Purchase,
  Quote,
  Receivable,
  Sale,
  SaleLine,
  ThirdPartyCollection,
  Transfer,
  User,
  Variant,
} from '../types'
import { randomCufe, taxOf } from '../format'

/** Small deterministic random so every fresh demo starts with the same data. */
let s = 42
const rnd = () => {
  s = (s * 16807) % 2147483647
  return (s - 1) / 2147483646
}
const pick = <T>(arr: T[]): T => arr.at(Math.floor(rnd() * arr.length)) as T
const ean = () => {
  const base = '77' + Array.from({ length: 10 }, () => Math.floor(rnd() * 10)).join('')
  const sum = base.split('').reduce((a, n, i) => a + Number(n) * (i % 2 ? 3 : 1), 0)
  return base + ((10 - (sum % 10)) % 10)
}
const daysAgo = (d: number, h = 10, m = 0) => {
  const t = new Date()
  t.setDate(t.getDate() - d)
  t.setHours(h, m, 0, 0)
  return t.toISOString()
}
const inDays = (d: number) => {
  const t = new Date()
  t.setDate(t.getDate() + d)
  return t.toISOString()
}

export const users: User[] = [
  { id: 'u-diana', name: 'Diana', role: 'owner', branch: null, pin: '1234', maxDiscountPct: 100, active: true },
  { id: 'u-valentina', name: 'Valentina', role: 'seller', branch: 'armenia', maxDiscountPct: 5, active: true },
  { id: 'u-camila', name: 'Camila', role: 'seller', branch: 'quimbaya', maxDiscountPct: 5, active: true },
]

export const accounts: Account[] = [
  { id: 'caja-armenia', name: 'Caja Armenia', type: 'caja' },
  { id: 'caja-quimbaya', name: 'Caja Quimbaya', type: 'caja' },
  { id: 'bancolombia', name: 'Bancolombia', type: 'banco' },
  { id: 'nequi', name: 'Nequi', type: 'billetera' },
  { id: 'daviplata', name: 'Daviplata', type: 'billetera' },
  { id: 'caja-contadora', name: 'Caja de la contadora', type: 'caja', openingBalance: 1500000 },
  { id: 'visa-bancolombia', name: 'Tarjeta Visa Bancolombia', type: 'tarjeta' },
]

export const paymentMethods: PaymentMethod[] = [
  { id: 'efectivo', name: 'Efectivo', kind: 'inmediato', surchargeWholesalePct: 0, commissionPct: 0, commissionPlusTax: false, payoutDays: 0, accountId: null, opensDrawer: true },
  { id: 'nequi', name: 'Nequi', kind: 'inmediato', surchargeWholesalePct: 0, commissionPct: 0, commissionPlusTax: false, payoutDays: 0, accountId: 'nequi', opensDrawer: false },
  { id: 'daviplata', name: 'Daviplata', kind: 'inmediato', surchargeWholesalePct: 0, commissionPct: 0, commissionPlusTax: false, payoutDays: 0, accountId: 'daviplata', opensDrawer: false },
  { id: 'llave', name: 'Llave (Bre-B)', kind: 'inmediato', surchargeWholesalePct: 0, commissionPct: 0, commissionPlusTax: false, payoutDays: 0, accountId: 'bancolombia', opensDrawer: false },
  {
    id: 'transferencia',
    name: 'Transferencia Bancolombia',
    kind: 'inmediato',
    surchargeWholesalePct: 0,
    commissionPct: 0,
    commissionPlusTax: false,
    payoutDays: 0,
    accountId: 'bancolombia',
    opensDrawer: false,
  },
  { id: 'debito', name: 'Tarjeta débito', kind: 'inmediato', surchargeWholesalePct: 0, commissionPct: 0, commissionPlusTax: false, payoutDays: 0, accountId: 'bancolombia', opensDrawer: false },
  { id: 'credito', name: 'Tarjeta crédito', kind: 'inmediato', surchargeWholesalePct: 5, commissionPct: 0, commissionPlusTax: false, payoutDays: 0, accountId: 'bancolombia', opensDrawer: false },
  { id: 'addi', name: 'Addi', kind: 'entidad', surchargeWholesalePct: 6.5, commissionPct: 6.5, commissionPlusTax: true, payoutDays: 30, accountId: 'bancolombia', opensDrawer: false },
  { id: 'sistecredito', name: 'Sistecrédito', kind: 'entidad', surchargeWholesalePct: 3.5, commissionPct: 3.5, commissionPlusTax: false, payoutDays: 45, accountId: 'bancolombia', opensDrawer: false },
  { id: 'sumaspay', name: 'SumasPay', kind: 'entidad', surchargeWholesalePct: 0, commissionPct: 0, commissionPlusTax: false, payoutDays: 1, accountId: 'bancolombia', opensDrawer: false },
  { id: 'fiado', name: 'Fiado (crédito)', kind: 'fiado', surchargeWholesalePct: 0, commissionPct: 0, commissionPlusTax: false, payoutDays: 0, accountId: null, opensDrawer: false },
  { id: 'saldo', name: 'Saldo a favor del cliente', kind: 'fiado', surchargeWholesalePct: 0, commissionPct: 0, commissionPlusTax: false, payoutDays: 0, accountId: null, opensDrawer: false },
  {
    id: 'proveedor',
    name: 'Consignación directa a proveedor',
    kind: 'inmediato',
    surchargeWholesalePct: 0,
    commissionPct: 0,
    commissionPlusTax: false,
    payoutDays: 0,
    accountId: null,
    opensDrawer: false,
  },
]

type Def = [name: string, brand: string, category: string, retail: number, wholesale: number, cost: number, variants: string[], tax?: number]

const defs: Def[] = [
  ['Labial matte larga duración', 'Trendy', 'Labios', 18000, 12500, 7200, ['01 Nude', '03 Rosa viejo', '05 Rojo clásico', '08 Vino']],
  ['Base líquida cobertura media', 'Samy', 'Rostro', 32000, 23500, 14800, ['Marfil', 'Beige', 'Canela', 'Miel']],
  ['Aceite corporal', 'EOS', 'Corporal', 55000, 45000, 29411, ['Pink Champagne', 'Vainilla Cashmere', 'Fresh y Cozy']],
  ['Acondicionador manzanilla', 'Magia Natural', 'Cabello', 42000, 30000, 19662, ['Única']],
  ['Shampoo cebolla', 'Large', 'Cabello', 26000, 18000, 10500, ['400 ml', '1000 ml']],
  ['Sérum ácido hialurónico', 'Bioaqua', 'Skincare', 28000, 19500, 9800, ['Única']],
  ['Protector solar FPS 50', 'Isdin', 'Skincare', 89000, 74000, 52000, ['Única']],
  ['Delineador líquido punta fina', 'Ruby Rose', 'Ojos', 15000, 9800, 5200, ['Negro', 'Café']],
  ['Pestañina volumen', 'Maybelline', 'Ojos', 39000, 29500, 19500, ['Negro']],
  ['Paleta de sombras 18 tonos', 'Ruby Rose', 'Ojos', 45000, 33000, 21000, ['Nude', 'Smokey']],
  ['Esmalte tradicional', 'Masglo', 'Uñas', 8500, 6200, 3600, ['Coqueta', 'Elegante', 'Divina', 'Atrevida', 'Fresa']],
  ['Crema hidratante facial', 'Nivea', 'Skincare', 24000, 18500, 12100, ['Única']],
  ['Set de brochas x12', 'Trendy', 'Accesorios', 48000, 35000, 19000, ['Lila', 'Negro']],
  ['Polvo compacto', 'Samy', 'Rostro', 27000, 19800, 11500, ['Translúcido', 'Natural', 'Bronce']],
  ['Agua micelar 400 ml', 'Garnier', 'Skincare', 33000, 25500, 16900, ['Única']],
  ['Tinte para cejas', 'Bissú', 'Ojos', 19000, 13500, 7000, ['Castaño', 'Negro']],
  ['Body splash 250 ml', 'Victoria Fragance', 'Fragancias', 35000, 24000, 12000, ['Coco', 'Fresa', 'Vainilla']],
  ['Mascarilla capilar keratina', 'Konzil', 'Cabello', 22000, 15500, 8700, ['Única']],
  ['Brillo labial', 'Trendy', 'Labios', 12000, 8000, 4200, ['Cristal', 'Durazno', 'Fucsia']],
  ['Corrector líquido', 'Samy', 'Rostro', 21000, 15000, 8200, ['Claro', 'Medio']],
]

const branchIds: BranchId[] = ['armenia', 'quimbaya']

export const products: Product[] = defs.map((d, i) => {
  const [name, brand, category, retail, wholesale, cost, vars, tax = 19] = d
  const productId = `p-${i + 1}`
  const variants: Variant[] = vars.map((vn, j) => {
    const nBarcodes = j === 0 && i % 3 === 0 ? 2 : 1
    const expiringSoon = (i + j) % 7 === 0
    return {
      id: `${productId}-v${j + 1}`,
      productId,
      name: vn,
      barcodes: Array.from({ length: nBarcodes }, ean),
      priceRetail: retail,
      priceWholesale: wholesale,
      cost: Math.round(cost / 1.19),
      stock: { armenia: 2 + Math.floor(rnd() * 18), quimbaya: Math.floor(rnd() * 12) },
      minStock: 4,
      lots: expiringSoon
        ? [{ code: `L${2600 + i * 7 + j}`, expiresAt: inDays(12 + ((i * 5 + j) % 40)), qty: 3 + (j % 4), branch: pick(branchIds) }]
        : [{ code: `L${2700 + i * 7 + j}`, expiresAt: inDays(200 + i * 9), qty: 6, branch: 'armenia' }],
    }
  })
  return { id: productId, name, brand, category, taxRate: tax, variants }
})

/** Free-priced service line: "Fletes y domicilios". */
products.push({
  id: 'p-fletes',
  name: 'Fletes y domicilios',
  brand: '—',
  category: 'Servicios',
  taxRate: 0,
  isService: true,
  variants: [{ id: 'p-fletes-v1', productId: 'p-fletes', name: 'Única', barcodes: [], priceRetail: 0, priceWholesale: 0, cost: 0, stock: { armenia: 0, quimbaya: 0 }, minStock: 0, lots: [] }],
})

export const customers: Customer[] = [
  {
    id: 'c-1',
    name: 'Distribuidora Belleza Total SAS',
    docType: 'NIT',
    docNumber: '901458772',
    email: 'compras@bellezatotal.co',
    phone: '3104567812',
    city: 'Pereira',
    address: 'Cra 8 # 21-30',
    kind: 'mayorista',
    reminderEveryDays: 7,
  },
  {
    id: 'c-2',
    name: 'Marcela Ospina',
    docType: 'CC',
    docNumber: '41926533',
    email: 'marce.ospina@gmail.com',
    phone: '3157781230',
    city: 'Armenia',
    address: 'Calle 12 # 15-40',
    kind: 'mayorista',
    reminderEveryDays: 5,
  },
  {
    id: 'c-3',
    name: 'Andrea González Vargas',
    docType: 'CC',
    docNumber: '1094887310',
    email: 'andreagv@hotmail.com',
    phone: '3013348877',
    city: 'Armenia',
    address: 'Barrio La Castellana',
    kind: 'detal',
    reminderEveryDays: 0,
  },
  {
    id: 'c-4',
    name: 'Tienda Glamour Calarcá',
    docType: 'NIT',
    docNumber: '1097345221',
    email: 'glamourcalarca@gmail.com',
    phone: '3208891245',
    city: 'Calarcá',
    address: 'Cra 25 # 38-12',
    kind: 'mayorista',
    reminderEveryDays: 7,
  },
  {
    id: 'c-5',
    name: 'Luisa Fernanda Rincón',
    docType: 'CC',
    docNumber: '1094901122',
    email: 'luisarincon@gmail.com',
    phone: '3185524490',
    city: 'Quimbaya',
    address: 'Calle 15 # 4-21',
    kind: 'detal',
    reminderEveryDays: 0,
  },
  {
    id: 'c-6',
    name: 'Salón Divas Montenegro',
    docType: 'NIT',
    docNumber: '901221873',
    email: 'divasmontenegro@gmail.com',
    phone: '3126670099',
    city: 'Montenegro',
    address: 'Carrera 6 # 12-08',
    kind: 'mayorista',
    reminderEveryDays: 10,
  },
]

const allVariants = products.filter(p => !p.isService).flatMap(p => p.variants.map(v => ({ p, v })))

function makeLines(priceList: 'detal' | 'distribuidor'): SaleLine[] {
  const n = priceList === 'distribuidor' ? 3 + Math.floor(rnd() * 5) : 1 + Math.floor(rnd() * 3)
  const used = new Set<string>()
  const lines: SaleLine[] = []
  while (lines.length < n) {
    const { p, v } = pick(allVariants)
    if (used.has(v.id)) continue
    used.add(v.id)
    const qty = priceList === 'distribuidor' ? 3 + Math.floor(rnd() * 10) : 1 + Math.floor(rnd() * 2)
    lines.push({
      variantId: v.id,
      name: v.name === 'Única' ? p.name : `${p.name} · ${v.name}`,
      qty,
      unitPrice: priceList === 'distribuidor' ? v.priceWholesale : v.priceRetail,
      taxRate: p.taxRate,
      unitCost: v.cost,
    })
  }
  return lines
}

export const sales: Sale[] = []
export const receivables: Receivable[] = []
export const creditMovements: CreditMovement[] = []
const methodsRetail = ['efectivo', 'efectivo', 'efectivo', 'nequi', 'daviplata', 'llave', 'debito', 'addi', 'sistecredito']
const methodsWholesale = ['transferencia', 'efectivo', 'addi', 'sistecredito', 'fiado', 'credito']

let posSeq = 6100
let feSeq = 960
let intSeq = 0
for (let d = 13; d >= 0; d--) {
  const perDay = d === 0 ? 9 : 16 + Math.floor(rnd() * 14)
  for (let k = 0; k < perDay; k++) {
    const wholesale = rnd() < 0.18
    const priceList = wholesale ? 'distribuidor' : 'detal'
    const lines = makeLines(priceList)
    const subtotal = lines.reduce((a, l) => a + l.unitPrice * l.qty, 0)
    const methodId = pick(wholesale ? methodsWholesale : methodsRetail)
    const method = paymentMethods.find(m => m.id === methodId)!
    const surcharge = wholesale ? Math.round((subtotal * method.surchargeWholesalePct) / 100) : 0
    const branch = rnd() < 0.62 ? 'armenia' : 'quimbaya'
    const customer = wholesale ? pick(customers.filter(c => c.kind === 'mayorista')) : rnd() < 0.2 ? pick(customers) : null
    const roll = rnd()
    const docType: DocType = wholesale || roll < 0.15 ? 'factura' : roll < 0.25 ? 'interna' : 'pos'
    const id = `s-${d}-${k}`
    const number = docType === 'pos' ? `POSE${++posSeq}` : docType === 'interna' ? `INT-${++intSeq}` : `LILA${++feSeq}`
    const createdAt = d === 0 ? new Date(Date.now() - (perDay - k) * 23 * 60000).toISOString() : daysAgo(d, 9 + Math.floor((k / perDay) * 10), Math.floor(rnd() * 59))
    const sale: Sale = {
      id,
      number,
      docType,
      dianStatus: docType === 'interna' ? 'no_aplica' : 'aceptada',
      cufe: docType === 'interna' ? null : randomCufe(),
      priceList,
      branch,
      sellerId: branch === 'armenia' ? 'u-valentina' : 'u-camila',
      customerId: customer?.id ?? null,
      lines,
      payments: [{ methodId, accountId: method.accountId ?? `caja-${branch}`, amount: subtotal, surcharge }],
      subtotal,
      surchargeTotal: surcharge,
      total: subtotal + surcharge,
      tax: lines.reduce((a, l) => a + taxOf(l.unitPrice * l.qty, l.taxRate), 0),
      cost: lines.reduce((a, l) => a + l.unitCost * l.qty, 0),
      createdAt,
      status: 'activa',
      creditNotes: [],
    }
    sales.push(sale)
    if (method.kind === 'entidad' && method.commissionPct > 0) {
      const gross = subtotal + surcharge
      const commission = Math.round((gross * method.commissionPct) / 100)
      const commissionTax = method.commissionPlusTax ? Math.round(commission * 0.19) : 0
      const due = new Date(createdAt)
      due.setDate(due.getDate() + method.payoutDays)
      receivables.push({
        id: `r-${id}`,
        saleId: id,
        saleNumber: number,
        methodId,
        gross,
        commission,
        commissionTax,
        net: gross - commission - commissionTax,
        dueDate: due.toISOString(),
        status: 'pendiente',
        receivedAt: null,
      })
    }
    if (method.kind === 'fiado' && customer) {
      creditMovements.push({ id: `cm-${id}`, customerId: customer.id, type: 'cargo', amount: subtotal, ref: number, branch, userId: sale.sellerId, at: createdAt })
    }
  }
}

/** Older Addi / Sistecrédito sales that are already due or paid, so the "Próximos pagos" panel has history. */
const olderDue: [string, number, number, Receivable['status']][] = [
  ['addi', 1250000, -2, 'pendiente'],
  ['sistecredito', 860000, 3, 'pendiente'],
  ['addi', 420000, 6, 'pendiente'],
  ['addi', 980000, -9, 'recibido'],
  ['sistecredito', 1500000, -12, 'recibido'],
]
olderDue.forEach(([methodId, gross, dueIn, status], i) => {
  const m = paymentMethods.find(x => x.id === methodId)!
  const commission = Math.round((gross * m.commissionPct) / 100)
  const commissionTax = m.commissionPlusTax ? Math.round(commission * 0.19) : 0
  receivables.push({
    id: `r-old-${i}`,
    saleId: '',
    saleNumber: `LILA${880 + i}`,
    methodId,
    gross,
    commission,
    commissionTax,
    net: gross - commission - commissionTax,
    dueDate: inDays(dueIn),
    status,
    receivedAt: status === 'recibido' ? inDays(dueIn) : null,
  })
})

creditMovements.push(
  { id: 'cm-a1', customerId: 'c-2', type: 'cargo', amount: 640000, ref: 'LILA902', branch: 'armenia', userId: 'u-valentina', at: daysAgo(24) },
  { id: 'cm-a2', customerId: 'c-2', type: 'abono', amount: 250000, ref: 'Abono', methodId: 'nequi', branch: 'armenia', userId: 'u-valentina', at: daysAgo(15) },
  { id: 'cm-a3', customerId: 'c-4', type: 'cargo', amount: 1180000, ref: 'LILA911', branch: 'quimbaya', userId: 'u-camila', at: daysAgo(31) },
  { id: 'cm-a4', customerId: 'c-4', type: 'abono', amount: 400000, ref: 'Abono', methodId: 'efectivo', branch: 'quimbaya', userId: 'u-camila', at: daysAgo(18) },
  { id: 'cm-a5', customerId: 'c-6', type: 'cargo', amount: 535000, ref: 'LILA925', branch: 'armenia', userId: 'u-valentina', at: daysAgo(9) },
)

export const quotes: Quote[] = [
  (() => {
    const lines = makeLines('distribuidor')
    return {
      id: 'q-1',
      number: 'COT-0041',
      customerId: 'c-1',
      customerName: 'Distribuidora Belleza Total SAS',
      priceList: 'distribuidor' as const,
      lines,
      total: lines.reduce((a, l) => a + l.unitPrice * l.qty, 0),
      validUntil: inDays(6),
      status: 'abierta' as const,
      createdAt: daysAgo(2),
    }
  })(),
  (() => {
    const lines = makeLines('distribuidor')
    return {
      id: 'q-2',
      number: 'COT-0040',
      customerId: 'c-6',
      customerName: 'Salón Divas Montenegro',
      priceList: 'distribuidor' as const,
      lines,
      total: lines.reduce((a, l) => a + l.unitPrice * l.qty, 0),
      validUntil: inDays(-1),
      status: 'vencida' as const,
      createdAt: daysAgo(9),
    }
  })(),
]

const tv = (i: number) => allVariants.at(i)!
export const transfers: Transfer[] = [
  {
    id: 't-1',
    number: 'TR-0118',
    from: 'armenia',
    to: 'quimbaya',
    lines: [3, 7, 12].map(i => ({ variantId: tv(i).v.id, name: `${tv(i).p.name} · ${tv(i).v.name}`, qtySent: 5, qtyReceived: null })),
    status: 'en_camino',
    sentBy: 'u-valentina',
    receivedBy: null,
    createdAt: daysAgo(0, 8, 40),
    receivedAt: null,
  },
  {
    id: 't-2',
    number: 'TR-0117',
    from: 'quimbaya',
    to: 'armenia',
    lines: [1, 20, 30, 33].map((i, j) => ({ variantId: tv(i).v.id, name: `${tv(i).p.name} · ${tv(i).v.name}`, qtySent: 5, qtyReceived: j === 2 ? 4 : 5 })),
    status: 'con_diferencias',
    sentBy: 'u-camila',
    receivedBy: 'u-valentina',
    createdAt: daysAgo(3, 9),
    receivedAt: daysAgo(3, 16),
  },
  {
    id: 't-3',
    number: 'TR-0116',
    from: 'armenia',
    to: 'quimbaya',
    lines: [5, 9].map(i => ({ variantId: tv(i).v.id, name: `${tv(i).p.name} · ${tv(i).v.name}`, qtySent: 6, qtyReceived: 6 })),
    status: 'recibido',
    sentBy: 'u-valentina',
    receivedBy: 'u-camila',
    createdAt: daysAgo(6, 10),
    receivedAt: daysAgo(6, 15),
  },
]

export const purchases: Purchase[] = [
  {
    id: 'pu-1',
    supplier: 'Cosméticos Samy SAS',
    supplierNit: '800145332',
    invoiceNumber: 'FE-88213',
    branch: 'armenia',
    lines: [tv(4), tv(5), tv(6)].map(({ p, v }) => ({ variantId: v.id, name: `${p.name} · ${v.name}`, qty: 12, unitCost: v.cost, taxRate: 19 })),
    subtotal: 0,
    tax: 0,
    total: 0,
    source: 'xml',
    createdAt: daysAgo(4, 11),
  },
  ...(
    [
      ['pu-2', 'Distribuidora Belleza Express SAS', '901233871', 'BE-15530', 'armenia', [0, 1, 2, 3, 7, 8], 36, 2],
      ['pu-3', 'Cosméticos Samy SAS', '800145332', 'FE-87944', 'armenia', [9, 10, 11, 12, 13], 48, 9],
      ['pu-4', 'Importadora Glam Colombia SAS', '900874120', 'IG-4021', 'quimbaya', [14, 15, 16, 17, 18, 19], 30, 16],
      ['pu-5', 'Distribuidora Belleza Express SAS', '901233871', 'BE-15322', 'armenia', [20, 21, 22, 23, 24], 40, 23],
      ['pu-6', 'Laboratorios Vogue SAS', '860512330', 'LV-77310', 'armenia', [25, 26, 27, 28, 29, 30], 36, 31],
      ['pu-7', 'Importadora Glam Colombia SAS', '900874120', 'IG-3988', 'quimbaya', [2, 5, 8, 11, 14, 17], 24, 38],
      ['pu-8', 'Cosméticos Samy SAS', '800145332', 'FE-87510', 'armenia', [31, 32, 33, 34, 35, 36], 48, 45],
    ] as const
  ).map(([id, supplier, supplierNit, invoiceNumber, branch, idx, qty, ago]): Purchase => ({
    id,
    supplier,
    supplierNit,
    invoiceNumber,
    branch,
    lines: idx.map(i => tv(i % allVariants.length)).map(({ p, v }) => ({ variantId: v.id, name: `${p.name} · ${v.name}`, qty, unitCost: v.cost, taxRate: 19 })),
    subtotal: 0,
    tax: 0,
    total: 0,
    source: 'xml',
    createdAt: daysAgo(ago, 10),
  })),
]
export const suppliers: Supplier[] = [
  {
    id: 'sup-samy',
    name: 'Cosméticos Samy SAS',
    nit: '800145332',
    phone: '3104567890',
    email: 'cartera@samy.com.co',
    city: 'Bogotá',
    bankInfo: 'Bancolombia ahorros 123-456789-01',
    creditDays: 30,
    notes: '',
    active: true,
  },
  {
    id: 'sup-belleza',
    name: 'Distribuidora Belleza Express SAS',
    nit: '901233871',
    phone: '3157894561',
    email: 'ventas@bellezaexpress.co',
    city: 'Medellín',
    bankInfo: 'Davivienda corriente 0550-1234-5678',
    creditDays: 15,
    notes: '',
    active: true,
  },
  {
    id: 'sup-glam',
    name: 'Importadora Glam Colombia SAS',
    nit: '900874120',
    phone: '3001237788',
    email: 'pagos@glam.co',
    city: 'Cali',
    bankInfo: 'Bancolombia corriente 987-654321-00',
    creditDays: 30,
    notes: '',
    active: true,
  },
  {
    id: 'sup-vogue',
    name: 'Laboratorios Vogue SAS',
    nit: '860512330',
    phone: '6015550000',
    email: 'cartera@vogue.com.co',
    city: 'Bogotá',
    bankInfo: 'BBVA ahorros 001-222333-44',
    creditDays: 45,
    notes: '',
    active: true,
  },
]

export const supplierPayments: SupplierPayment[] = []
let ceSeq = 0
purchases.forEach(pu => {
  pu.subtotal = pu.lines.reduce((a, l) => a + l.unitCost * l.qty, 0)
  pu.tax = Math.round(pu.lines.reduce((a, l) => a + (l.unitCost * l.qty * l.taxRate) / 100, 0))
  pu.total = pu.subtotal + pu.tax
  pu.supplierId = suppliers.find(x => x.nit === pu.supplierNit)?.id
  const sup = suppliers.find(x => x.id === pu.supplierId)!
  pu.dueDate = new Date(new Date(pu.createdAt).getTime() + sup.creditDays * 864e5).toISOString()
  // Older invoices are paid by transfer 8 days later; the recent ones are still owed.
  const paidAt = new Date(new Date(pu.createdAt).getTime() + 8 * 864e5)
  if (paidAt < new Date()) {
    pu.paid = pu.total
    pu.status = 'pagada'
    supplierPayments.push({
      id: `ce-${pu.id}`,
      number: `CE-${String(++ceSeq).padStart(4, '0')}`,
      supplierId: sup.id,
      amount: pu.total,
      accountId: 'bancolombia',
      allocations: [{ purchaseId: pu.id, invoiceNumber: pu.invoiceNumber, amount: pu.total }],
      note: `Pago factura ${pu.invoiceNumber}`,
      userId: 'u-diana',
      at: paidAt.toISOString(),
    })
  } else {
    pu.paid = 0
    pu.status = 'pendiente'
  }
})

export const expenses: Expense[] = [
  { id: 'e-1', category: 'Arriendo', description: 'Arriendo local Armenia', amount: 3200000, tax: 0, branch: 'armenia', accountId: 'bancolombia', userId: 'u-diana', at: daysAgo(12) },
  { id: 'e-2', category: 'Arriendo', description: 'Arriendo local Quimbaya', amount: 1800000, tax: 0, branch: 'quimbaya', accountId: 'bancolombia', userId: 'u-diana', at: daysAgo(12) },
  { id: 'e-3', category: 'Nómina', description: 'Quincena Valentina', amount: 711750, tax: 0, branch: 'armenia', accountId: 'bancolombia', userId: 'u-diana', at: daysAgo(12) },
  { id: 'e-4', category: 'Nómina', description: 'Quincena Camila', amount: 711750, tax: 0, branch: 'quimbaya', accountId: 'bancolombia', userId: 'u-diana', at: daysAgo(12) },
  { id: 'e-5', category: 'Servicios públicos', description: 'Energía EDEQ', amount: 286400, tax: 0, branch: 'armenia', accountId: 'bancolombia', userId: 'u-diana', at: daysAgo(8) },
  { id: 'e-6', category: 'Insumos', description: 'Bolsas y papel térmico', amount: 96000, tax: 15328, branch: 'quimbaya', accountId: 'caja-quimbaya', userId: 'u-camila', at: daysAgo(2) },
  { id: 'e-7', category: 'Transporte', description: 'Envío mercancía a Quimbaya', amount: 35000, tax: 0, branch: 'armenia', accountId: 'caja-armenia', userId: 'u-valentina', at: daysAgo(1) },
]

export const kardex: KardexEntry[] = []
products.forEach(p =>
  p.variants.forEach(v => {
    if (p.isService) return
    branchIds.forEach(b => {
      kardex.push({ id: `k-i-${v.id}-${b}`, variantId: v.id, branch: b, type: 'inicial', qty: v.stock[b] + 4, balance: v.stock[b] + 4, ref: 'Importado de Alegra', userId: 'u-diana', at: daysAgo(20) })
      if (v.stock[b] > 0) {
        kardex.push({
          id: `k-s-${v.id}-${b}`,
          variantId: v.id,
          branch: b,
          type: 'venta',
          qty: -4,
          balance: v.stock[b],
          ref: 'Ventas del periodo',
          userId: b === 'armenia' ? 'u-valentina' : 'u-camila',
          at: daysAgo(5),
        })
      }
    })
  }),
)

const openedToday = daysAgo(0, 8, 2)
export const cashSessions: CashSession[] = [
  { id: 'cs-a-today', branch: 'armenia', openedBy: 'u-valentina', openedAt: openedToday, openingCash: 200000, closedBy: null, closedAt: null, countedCash: null, expectedCash: null, difference: null },
  {
    id: 'cs-q-today',
    branch: 'quimbaya',
    openedBy: 'u-camila',
    openedAt: daysAgo(0, 8, 15),
    openingCash: 150000,
    closedBy: null,
    closedAt: null,
    countedCash: null,
    expectedCash: null,
    difference: null,
  },
  {
    id: 'cs-a-1',
    branch: 'armenia',
    openedBy: 'u-valentina',
    openedAt: daysAgo(1, 8),
    openingCash: 200000,
    closedBy: 'u-valentina',
    closedAt: daysAgo(1, 19, 10),
    countedCash: 1832000,
    expectedCash: 1842000,
    difference: -10000,
  },
  {
    id: 'cs-q-1',
    branch: 'quimbaya',
    openedBy: 'u-camila',
    openedAt: daysAgo(1, 8),
    openingCash: 150000,
    closedBy: 'u-camila',
    closedAt: daysAgo(1, 19, 5),
    countedCash: 964500,
    expectedCash: 964500,
    difference: 0,
  },
]

export const collections: ThirdPartyCollection[] = [
  { id: 'col-1', entity: 'Sistecrédito', customerName: 'Jorge Patiño', customerDoc: '7553120', amount: 120000, branch: 'armenia', userId: 'u-valentina', at: daysAgo(0, 10, 12), verified: false },
  { id: 'col-2', entity: 'Sistecrédito', customerName: 'Paula Cardona', customerDoc: '1094555218', amount: 85000, branch: 'quimbaya', userId: 'u-camila', at: daysAgo(0, 11, 3), verified: false },
]

export const audit: AuditEvent[] = [
  { id: 'a-1', at: daysAgo(0, 8, 2), userId: 'u-valentina', branch: 'armenia', action: 'Apertura de caja', detail: 'Base $200.000', severity: 'info' },
  { id: 'a-2', at: daysAgo(0, 8, 40), userId: 'u-valentina', branch: 'armenia', action: 'Traslado enviado', detail: 'TR-0118 a Quimbaya · 15 unidades', severity: 'info' },
  { id: 'a-3', at: daysAgo(0, 9, 55), userId: 'u-camila', branch: 'quimbaya', action: 'Cajón abierto sin venta', detail: 'Motivo: cambio de billete', severity: 'warning' },
  { id: 'a-4', at: daysAgo(1, 19, 10), userId: 'u-valentina', branch: 'armenia', action: 'Cierre de caja con diferencia', detail: 'Faltante de $10.000', severity: 'critical' },
  { id: 'a-5', at: daysAgo(3, 16), userId: 'u-valentina', branch: 'armenia', action: 'Traslado recibido con diferencias', detail: 'TR-0117 · llegó 1 unidad menos', severity: 'critical' },
]

export const drawerOpenings = [{ id: 'd-1', at: daysAgo(0, 9, 55), userId: 'u-camila', branch: 'quimbaya' as BranchId, reason: 'Cambio de billete', saleId: null }]

export const branches: Branch[] = [
  { id: 'armenia', name: 'Armenia', address: 'Cra 15 Calle 16 esquina, local 4', phone: '3150000001', cashBase: 200000 },
  { id: 'quimbaya', name: 'Quimbaya', address: 'Calle 18 # 5-23', phone: '3150000002', cashBase: 150000 },
]

export const invoicing: InvoicingSettings = {
  provider: 'Proveedor tecnológico (por definir)',
  environment: 'habilitacion',
  posPrefix: 'POSE',
  fePrefix: 'LILA',
  resolution: '18764000000000 (demo)',
  rangeFrom: 1,
  rangeTo: 50000,
  validUntil: inDays(540),
  posEnabled: false,
  internalEnabled: true,
}

const wl = (i: number, qty: number, list: 'detal' | 'distribuidor'): SaleLine => {
  const { p, v } = allVariants.at(i)!
  return { variantId: v.id, name: `${p.name} · ${v.name}`, qty, unitPrice: list === 'detal' ? v.priceRetail : v.priceWholesale, taxRate: p.taxRate, unitCost: v.cost }
}
const webOrder = (
  n: number,
  name: string,
  doc: string,
  phone: string,
  city: string,
  lines: SaleLine[],
  shipping: number,
  method: string,
  paid: boolean,
  wantsInvoice: boolean,
  minutesAgo: number,
  list: 'detal' | 'distribuidor' = 'detal',
): WebOrder => ({
  id: `w-${n}`,
  number: n,
  customerName: name,
  customerDoc: doc,
  phone,
  city,
  priceList: list,
  lines,
  shipping,
  total: lines.reduce((a, l) => a + l.unitPrice * l.qty, 0) + shipping,
  paymentMethod: method,
  paid,
  wantsInvoice,
  status: 'nuevo',
  branch: null,
  saleId: null,
  createdAt: new Date(Date.now() - minutesAgo * 60000).toISOString(),
})

export const webOrders: WebOrder[] = [
  webOrder(1043, 'Juliana Restrepo', '1094932210', '3104455667', 'Pereira', [wl(0, 2, 'detal'), wl(11, 1, 'detal')], 12500, 'Wompi (tarjeta)', true, true, 18),
  webOrder(1042, 'Natalia Gómez', '1097112983', '3017788990', 'Armenia', [wl(6, 1, 'detal')], 0, 'Transferencia', false, false, 95),
  webOrder(
    1041,
    'Belleza Express Tuluá',
    '901334221',
    '3189900112',
    'Tuluá',
    [wl(2, 6, 'distribuidor'), wl(9, 6, 'distribuidor'), wl(15, 12, 'distribuidor')],
    18000,
    'Wompi (PSE)',
    true,
    true,
    260,
    'distribuidor',
  ),
]

export const employees: Employee[] = [
  { id: 'e-valentina', name: 'Valentina Ríos', docNumber: '1094887001', branch: 'armenia', salary: 1423500, transportAid: 200000, startDate: daysAgo(400) },
  { id: 'e-camila', name: 'Camila Duque', docNumber: '1094887002', branch: 'quimbaya', salary: 1423500, transportAid: 200000, startDate: daysAgo(210) },
]

export const payrollRuns: PayrollRun[] = employees.map(e => {
  const devengado = e.salary + e.transportAid
  const deducciones = Math.round(e.salary * 0.08)
  return { id: `pr-${e.id}`, period: 'Octubre 2026', employeeId: e.id, devengado, deducciones, neto: devengado - deducciones, cune: randomCufe(), status: 'aceptada' as const, createdAt: daysAgo(27) }
})

/** Bancolombia statement lines to reconcile: some match sales or Addi deposits, some don't. */
export const bankLines: BankLine[] = [
  { id: 'b-1', accountId: 'bancolombia', date: daysAgo(9), description: 'ABONO ADDI SAS', amount: 902520, matchedWith: null },
  { id: 'b-2', accountId: 'bancolombia', date: daysAgo(12), description: 'ABONO SISTECREDITO', amount: 1447500, matchedWith: null },
  { id: 'b-3', accountId: 'bancolombia', date: daysAgo(1), description: 'TRANSF LLAVE @lilastore', amount: 44000, matchedWith: null },
  { id: 'b-4', accountId: 'bancolombia', date: daysAgo(12), description: 'PAGO ARRIENDO LOCAL ARMENIA', amount: -3200000, matchedWith: null },
  { id: 'b-5', accountId: 'bancolombia', date: daysAgo(2), description: 'CUOTA MANEJO TARJETA', amount: -18900, matchedWith: null },
  { id: 'b-6', accountId: 'bancolombia', date: daysAgo(3), description: 'TRANSF NAL DE BELLEZA EXPRESS', amount: 386000, matchedWith: null },
]

export const counts: InventoryCount[] = [
  {
    id: 'ic-1',
    number: 'CONT-0007',
    branch: 'quimbaya',
    scope: 'Labios',
    lines: [0, 1, 2, 3].map(i => {
      const { p, v } = allVariants.at(i)!
      return { variantId: v.id, name: `${p.name} · ${v.name}`, expected: v.stock.quimbaya, counted: i === 2 ? Math.max(0, v.stock.quimbaya - 1) : v.stock.quimbaya }
    }),
    status: 'por_aprobar',
    countedBy: 'u-camila',
    approvedBy: null,
    createdAt: daysAgo(0, 9, 10),
    closedAt: null,
  },
]
