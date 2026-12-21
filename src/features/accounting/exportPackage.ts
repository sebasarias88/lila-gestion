/**
 * "Paquete para la contadora": one Excel workbook with everything of one month, so she can
 * do the books, the IVA, withholdings and payroll without asking for anything else.
 */
import type { Sheet, SheetData } from 'write-excel-file/browser'
import { staticData } from '@/lib/backend'
import { trialBalance, type Account, type JournalEntry } from '@/lib/accounting'
import { balances, ledgerKindName, type LedgerLine } from '@/lib/ledger'
import { taxOf } from '@/lib/format'
import { AGING_BUCKETS, agingReport, movementLabel } from '@/lib/customerAccounts'
import type {
  CashSession,
  CreditMovement,
  Customer,
  Employee,
  Expense,
  MoneyMove,
  PayrollRun,
  Purchase,
  Receivable,
  Sale,
  Settlement,
  Supplier,
  SupplierPayment,
  ThirdPartyCollection,
} from '@/lib/types'

export type PackageData = {
  from: string
  to: string
  label: string
  sales: Sale[]
  purchases: Purchase[]
  expenses: Expense[]
  supplierPayments: SupplierPayment[]
  suppliers: Supplier[]
  customers: Customer[]
  credit: CreditMovement[]
  collections: ThirdPartyCollection[]
  receivables: Receivable[]
  settlements: Settlement[]
  moneyMoves: MoneyMove[]
  sessions: CashSession[]
  payroll: { employees: Employee[]; runs: PayrollRun[] } | undefined
  ledger: LedgerLine[]
  journal: JournalEntry[]
  puc: Account[]
}

const H = (title: string) => ({ value: title, fontWeight: 'bold' as const, backgroundColor: '#EDE4FD' })
const head = (...titles: string[]) => titles.map(H)
const d = (iso: string | null | undefined) => (iso ? new Date(iso) : null)
const num = (n: number | undefined | null) => Math.round(n ?? 0)
const method = (id: string) => staticData.paymentMethods.find(m => m.id === id)?.name ?? id
const account = (id: string | null | undefined) => staticData.accounts.find(a => a.id === id)?.name ?? (id ? id : '')
const user = (id: string | null | undefined) => staticData.users.find(u => u.id === id)?.name ?? ''
const money = '#,##0'
const date = 'dd/mm/yyyy hh:mm'

function sheet(name: string, data: SheetData, widths: number[]): Sheet<Blob> {
  return { sheet: name, data, columns: widths.map(width => ({ width })), stickyRowsCount: 1 } as Sheet<Blob>
}

const cell = (v: number) => ({ value: v, type: Number, format: money })
const when = (iso: string | null | undefined) => {
  const v = d(iso)
  return v ? { value: v, type: Date, format: date } : null
}

export async function buildPackage(p: PackageData) {
  const inside = (iso: string | null | undefined) => !!iso && iso >= p.from && iso < p.to
  const customer = (id: string | null) => p.customers.find(c => c.id === id)
  const supplier = (id: string | undefined) => p.suppliers.find(s => s.id === id)

  const sales = p.sales.filter(s => inside(s.createdAt))
  const notes = p.sales.flatMap(s => s.creditNotes.filter(c => inside(c.createdAt)).map(c => ({ s, c })))
  const purchases = p.purchases.filter(x => inside(x.createdAt))
  const expenses = p.expenses.filter(x => inside(x.at))
  const payments = p.supplierPayments.filter(x => inside(x.at))
  const moves = p.moneyMoves.filter(x => inside(x.at))
  const sessions = p.sessions.filter(x => inside(x.closedAt))
  const collections = p.collections.filter(x => inside(x.at))
  const settlements = p.settlements.filter(x => inside(x.at))
  const runs = (p.payroll?.runs ?? []).filter(r => r.period === p.from.slice(0, 7) || inside(r.createdAt))
  const ledger = p.ledger.filter(l => inside(l.at))
  const journal = p.journal.filter(e => inside(e.date))
  const endBalances = balances(p.ledger.filter(l => l.at < p.to))

  // ── Summary ──
  const salesBase = sales.reduce((a, s) => a + s.subtotal - s.tax + s.surchargeTotal, 0)
  const ivaGen =
    sales.reduce((a, s) => a + s.tax, 0) -
    notes.reduce(
      (a, { s, c }) =>
        a + c.lines.reduce((b, l) => b + taxOf((s.lines.find(x => x.variantId === l.variantId)?.unitPrice ?? 0) * l.qty, s.lines.find(x => x.variantId === l.variantId)?.taxRate ?? 0), 0),
      0,
    )
  const ivaDesc = purchases.reduce((a, x) => a + x.tax, 0) + expenses.reduce((a, x) => a + x.tax, 0)
  const summary: SheetData = [
    [{ value: `Lila Store · paquete contable ${p.label}`, fontWeight: 'bold', fontSize: 14 }],
    [`Generado el ${new Date().toLocaleString('es-CO')} desde Lila Gestión`],
    [],
    head('Concepto', 'Valor'),
    ['Ventas (sin IVA, con recargos)', cell(num(salesBase))],
    ['Devoluciones (notas crédito)', cell(num(notes.reduce((a, { c }) => a + c.amount, 0)))],
    ['IVA generado neto', cell(num(ivaGen))],
    ['IVA descontable (compras y gastos)', cell(num(ivaDesc))],
    ['IVA a pagar estimado', cell(num(ivaGen - ivaDesc))],
    ['Compras (sin IVA)', cell(num(purchases.reduce((a, x) => a + x.subtotal, 0)))],
    ['Fletes de compras (al costo del inventario)', cell(num(purchases.reduce((a, x) => a + (x.freight?.amount ?? 0), 0)))],
    ['Pagos a proveedores', cell(num(payments.reduce((a, x) => a + x.amount, 0)))],
    ['Gastos', cell(num(expenses.reduce((a, x) => a + x.amount, 0)))],
    ['Nómina neta', cell(num(runs.reduce((a, r) => a + r.neto, 0)))],
    ['Retiros de la dueña', cell(num(moves.filter(m => m.kind === 'retiro').reduce((a, m) => a + m.amount, 0)))],
    [],
    head('Cuenta', 'Saldo al cierre del periodo'),
    ...staticData.accounts.map(a => [a.type === 'tarjeta' ? `${a.name} (deuda)` : a.name, cell(num(a.type === 'tarjeta' ? -(endBalances.get(a.id) ?? 0) : (endBalances.get(a.id) ?? 0)))]),
  ]

  const salesSheet: SheetData = [
    head('Fecha', 'Documento', 'Tipo', 'CUFE', 'Cliente', 'Documento cliente', 'Sede', 'Vendedor', 'Base sin IVA', 'IVA', 'Recargo', 'Total', 'Costo', 'Medios de pago', 'Estado DIAN', 'Estado'),
    ...sales.map(s => {
      const c = customer(s.customerId)
      return [
        when(s.createdAt),
        s.number,
        s.docType === 'pos' ? 'POS electrónico' : s.docType === 'factura' ? 'Factura electrónica' : 'Sin documento',
        s.cufe ?? '',
        c?.name ?? 'Consumidor final',
        c ? `${c.docType} ${c.docNumber}` : '222222222222',
        s.branch,
        user(s.sellerId),
        cell(num(s.subtotal - s.tax)),
        cell(num(s.tax)),
        cell(num(s.surchargeTotal)),
        cell(num(s.total)),
        cell(num(s.cost)),
        s.payments.map(x => `${method(x.methodId)} ${num(x.amount + x.surcharge)}`).join(' + '),
        s.dianStatus,
        s.status,
      ]
    }),
  ]

  const notesSheet: SheetData = [
    head('Fecha', 'Número', 'Tipo', 'Factura', 'CUFE factura', 'CUDE nota', 'Cliente', 'Motivo', 'Valor', 'Devolución del dinero', 'Estado DIAN', 'Autorizó'),
    ...notes.map(({ s, c }) => [
      when(c.createdAt),
      c.number,
      c.dianStatus === 'no_aplica' ? 'Devolución interna (no va a la DIAN)' : 'Nota crédito electrónica',
      s.number,
      s.cufe ?? '',
      c.cude ?? '',
      customer(s.customerId)?.name ?? 'Consumidor final',
      c.reason,
      cell(num(c.amount)),
      (c.refund ?? []).map(r => `${r.method}${r.accountId ? ` (${account(r.accountId)})` : ''} ${num(r.amount)}`).join(' + '),
      c.dianStatus ?? '',
      user(c.approvedBy),
    ]),
  ]

  const purchasesSheet: SheetData = [
    head('Fecha', 'Proveedor', 'NIT', 'Factura', 'Sede', 'Unidades', 'Subtotal', 'IVA descontable', 'Flete', 'Flete pagado a', 'Total al proveedor', 'Pagado', 'Saldo', 'Vence', 'Estado'),
    ...purchases.map(x => [
      when(x.createdAt),
      x.supplier,
      x.supplierNit,
      x.invoiceNumber,
      x.branch,
      x.lines.reduce((a, l) => a + l.qty, 0),
      cell(num(x.subtotal)),
      cell(num(x.tax)),
      cell(num(x.freight?.amount)),
      x.freight ? (x.freight.paidTo === 'proveedor' ? 'En la factura' : `${x.freight.carrier || 'Transportadora'} desde ${account(x.freight.accountId)}`) : '',
      cell(num(x.total)),
      cell(num(x.paid ?? x.total)),
      cell(num(x.total - (x.paid ?? x.total))),
      when(x.dueDate),
      x.status ?? 'pagada',
    ]),
  ]

  const linesSheet: SheetData = [
    head('Fecha', 'Factura', 'Proveedor', 'Producto', 'Cantidad', 'Costo unitario', 'Flete por unidad', 'Costo real unitario', 'IVA %', 'Precio detal', 'Margen %'),
    ...purchases.flatMap(x =>
      x.lines.map(l => {
        const landed = l.unitCost + (l.freightUnit ?? 0)
        const base = l.priceRetail ? l.priceRetail / (1 + l.taxRate / 100) : 0
        return [
          when(x.createdAt),
          x.invoiceNumber,
          x.supplier,
          l.name,
          l.qty,
          cell(num(l.unitCost)),
          cell(num(l.freightUnit)),
          cell(num(landed)),
          l.taxRate,
          l.priceRetail ? cell(num(l.priceRetail)) : null,
          base ? Math.round(((base - landed) / base) * 1000) / 10 : null,
        ]
      }),
    ),
  ]

  const paymentsSheet: SheetData = [
    head('Fecha', 'Comprobante', 'Proveedor', 'NIT', 'Valor', 'Salió de', 'Facturas pagadas', 'Nota', 'Registró'),
    ...payments.map(x => [
      when(x.at),
      x.number,
      supplier(x.supplierId)?.name ?? '',
      supplier(x.supplierId)?.nit ?? '',
      cell(num(x.amount)),
      x.fromCustomer ? `Consignación directa del cliente ${x.fromCustomer.name} (${x.fromCustomer.ref})` : account(x.accountId),
      x.allocations.map(a => `${a.invoiceNumber} ${num(a.amount)}`).join(', '),
      x.note,
      user(x.userId),
    ]),
  ]

  const payables = p.suppliers
    .map(s => {
      const pending = p.purchases.filter(x => x.supplierId === s.id && x.total - (x.paid ?? x.total) > 0)
      return { s, owed: pending.reduce((a, x) => a + x.total - (x.paid ?? x.total), 0), n: pending.length }
    })
    .filter(x => x.owed > 0)
  const payablesSheet: SheetData = [head('Proveedor', 'NIT', 'Facturas pendientes', 'Saldo por pagar'), ...payables.map(x => [x.s.name, x.s.nit, x.n, cell(num(x.owed))])]

  const expensesSheet: SheetData = [
    head('Fecha', 'Categoría', 'Descripción', 'Valor', 'IVA', 'Pagado desde', 'Sede', 'Venta relacionada', 'Registró'),
    ...expenses.map(e => [when(e.at), e.category, e.description, cell(num(e.amount)), cell(num(e.tax)), account(e.accountId), e.branch, e.saleRef ?? '', user(e.userId)]),
  ]

  const ledgerSheet: SheetData = [
    head('Fecha', 'Cuenta', 'Movimiento', 'Detalle', 'Referencia', 'Entra', 'Sale'),
    ...ledger.map(l => [
      when(l.at === '0000' ? p.from : l.at),
      account(l.accountId),
      ledgerKindName[l.kind],
      l.detail,
      l.ref,
      l.amount > 0 ? cell(num(l.amount)) : null,
      l.amount < 0 ? cell(num(-l.amount)) : null,
    ]),
  ]

  const movesSheet: SheetData = [
    head('Fecha', 'Número', 'Tipo', 'De', 'A', 'Valor', 'Nota', 'Registró'),
    ...moves.map(m => [when(m.at), m.number, m.kind, m.from ? account(m.from) : 'Fuera del negocio', m.to ? account(m.to) : 'Fuera del negocio', cell(num(m.amount)), m.note, user(m.userId)]),
  ]

  const cashSheet: SheetData = [
    head(
      'Sede',
      'Abrió',
      'Apertura',
      'Base',
      'Cerró',
      'Cierre',
      'Ventas',
      'Efectivo ventas',
      'Abonos efectivo',
      'Recaudos',
      'Gastos y pagos',
      'Devoluciones',
      'Retiros',
      'Esperado',
      'Contado',
      'Diferencia',
      'Retiro al cierre',
      'Quedó de base',
      'Observaciones',
    ),
    ...sessions.map(s => [
      s.branch,
      user(s.openedBy),
      when(s.openedAt),
      cell(num(s.openingCash)),
      user(s.closedBy),
      when(s.closedAt),
      cell(num(s.summary?.salesTotal)),
      cell(num(s.summary?.cashSales)),
      cell(num(s.summary?.abonosCash)),
      cell(num(s.summary?.collectionsTotal)),
      cell(num(s.summary?.cashExpensesTotal)),
      cell(num(s.summary?.cashRefunds)),
      cell(num(s.summary?.withdrawals)),
      cell(num(s.expectedCash)),
      cell(num(s.countedCash)),
      cell(num(s.difference)),
      cell(num(s.closingWithdrawal)),
      cell(num(s.leftInDrawer ?? s.countedCash)),
      s.note ?? '',
    ]),
  ]

  const debts = new Map<string, number>()
  for (const m of p.credit.filter(x => x.at < p.to)) debts.set(m.customerId, (debts.get(m.customerId) ?? 0) + (m.type === 'cargo' ? m.amount : -m.amount))
  const creditSheet: SheetData = [
    head('Cliente', 'Documento', 'Teléfono', 'Saldo (positivo = debe, negativo = a favor)'),
    ...[...debts.entries()]
      .filter(([, v]) => Math.abs(v) > 0)
      .map(([id, v]) => {
        const c = customer(id)
        return [c?.name ?? id, c ? `${c.docType} ${c.docNumber}` : '', c?.phone ?? '', cell(num(v))]
      }),
    [],
    head('Fecha', 'Cliente', 'Tipo', 'Referencia', 'Valor', 'Medio', 'Facturas que cubrió'),
    ...p.credit
      .filter(m => inside(m.at))
      .map(m => [
        when(m.at),
        customer(m.customerId)?.name ?? '',
        movementLabel(m),
        m.number ?? m.ref,
        cell(num(m.amount)),
        m.methodId ? method(m.methodId) : '',
        (m.allocations ?? []).map(a => `${a.ref} ${num(a.amount)}`).join(', '),
      ]),
  ]

  const entitySheet: SheetData = [
    head('Entidad', 'Venta', 'Vence', 'Bruto', 'Comisión', 'IVA comisión', 'Neto', 'Estado', 'Cruce'),
    ...p.receivables
      .filter(r => r.status === 'pendiente' || inside(r.receivedAt))
      .map(r => [
        method(r.methodId),
        r.saleNumber,
        when(r.dueDate),
        cell(num(r.gross)),
        cell(num(r.commission)),
        cell(num(r.commissionTax)),
        cell(num(r.net)),
        r.status,
        p.settlements.find(s => s.id === r.settlementId)?.number ?? '',
      ]),
    [],
    head('Fecha', 'Recaudo de', 'Cliente', 'Cédula', 'Sede', 'Valor', 'Cruzado'),
    ...collections.map(c => [when(c.at), c.entity, c.customerName, c.customerDoc, c.branch, cell(num(c.amount)), c.verified ? 'Sí' : 'No']),
    [],
    head('Fecha', 'Cruce', 'Entidad', 'Ventas netas', 'Comisiones', 'Recaudos', 'Resultado', 'Cuenta'),
    ...settlements.map(s => [when(s.at), s.number, method(s.methodId), cell(num(s.receivablesNet)), cell(num(s.commissions)), cell(num(s.collectionsTotal)), cell(num(s.net)), account(s.accountId)]),
  ]

  const employees = p.payroll?.employees ?? []
  const payrollSheet: SheetData = [
    head('Periodo', 'Empleado', 'Documento', 'Cargo', 'Sede', 'Salario', 'Auxilio de transporte', 'Salud 4%', 'Pensión 4%', 'Devengado', 'Deducciones', 'Neto', 'Pagado desde', 'Estado DIAN', 'CUNE'),
    ...runs.map(r => {
      const e = employees.find(x => x.id === r.employeeId)
      return [
        r.period,
        e?.name ?? '',
        e ? `${e.docType ?? 'CC'} ${e.docNumber}` : '',
        e?.position ?? '',
        e?.branch ?? '',
        cell(num(r.detail?.salary ?? e?.salary)),
        cell(num(r.detail?.transportAid ?? e?.transportAid)),
        cell(num(r.detail?.health)),
        cell(num(r.detail?.pension)),
        cell(num(r.devengado)),
        cell(num(r.deducciones)),
        cell(num(r.neto)),
        account(r.accountId),
        r.status,
        r.cune ?? '',
      ]
    }),
  ]

  const code = new Map(p.puc.map(a => [a.key, a]))
  const journalSheet: SheetData = [
    head('Fecha', 'Documento', 'Tipo', 'Concepto', 'Código PUC', 'Cuenta', 'Tercero', 'Débito', 'Crédito'),
    ...journal.flatMap(e =>
      e.lines.map(l => [
        when(e.date),
        e.doc,
        e.kind,
        e.concept,
        code.get(l.account)?.code ?? l.account,
        code.get(l.account)?.name ?? l.account,
        l.third ?? '',
        l.debit ? cell(l.debit) : null,
        l.credit ? cell(l.credit) : null,
      ]),
    ),
  ]

  // "Cartera por edades" at the end of the period: what each customer owes and how old it is.
  const aging = agingReport(
    p.credit.filter(x => x.at < p.to),
    p.customers,
    new Date(new Date(p.to).getTime() - 1),
  )
  const agingSheet: SheetData = [
    head('Cliente', 'Documento', 'Teléfono', 'Facturas pendientes', ...AGING_BUCKETS, 'Total que debe', 'Saldo a favor', 'Saldo neto', 'Factura más antigua (días)', 'Último abono'),
    ...aging.map(r => [
      r.customer?.name ?? r.customerId,
      r.customer ? `${r.customer.docType} ${r.customer.docNumber}` : '',
      r.customer?.phone ?? '',
      r.openInvoices,
      ...r.buckets.map(v => cell(num(v))),
      cell(num(r.debt)),
      cell(num(r.inFavor)),
      cell(num(r.balance)),
      r.oldestDays,
      when(r.lastPayment?.at),
    ]),
    [],
    [
      { value: 'Total', fontWeight: 'bold' as const },
      null,
      null,
      aging.reduce((a, r) => a + r.openInvoices, 0),
      ...[0, 1, 2, 3].map(i => cell(num(aging.reduce((a, r) => a + r.buckets[i], 0)))),
      cell(num(aging.reduce((a, r) => a + r.debt, 0))),
      cell(num(aging.reduce((a, r) => a + r.inFavor, 0))),
      cell(num(aging.reduce((a, r) => a + r.balance, 0))),
      null,
      null,
    ],
  ]

  const trial = trialBalance(
    p.journal.filter(e => e.date < p.to),
    p.puc,
  )
  const trialSheet: SheetData = [
    head('Código', 'Cuenta', 'Débitos', 'Créditos', 'Saldo'),
    ...trial.map(r => [r.account.code, r.account.name, cell(num(r.debit)), cell(num(r.credit)), cell(num(r.balance))]),
  ]

  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  await writeXlsxFile(
    [
      sheet('Resumen', summary, [44, 22]),
      sheet('Ventas', salesSheet, [16, 12, 18, 30, 28, 18, 10, 14, 14, 12, 12, 14, 14, 36, 12, 16]),
      sheet('Devoluciones', notesSheet, [16, 12, 30, 12, 30, 30, 26, 30, 14, 34, 12, 14]),
      sheet('Compras', purchasesSheet, [16, 30, 14, 14, 10, 10, 14, 14, 12, 30, 16, 14, 14, 14, 12]),
      sheet('Compras detalle', linesSheet, [16, 14, 28, 40, 10, 14, 14, 16, 8, 14, 10]),
      sheet('Pagos a proveedores', paymentsSheet, [16, 12, 30, 14, 14, 40, 36, 30, 14]),
      sheet('Cuentas por pagar', payablesSheet, [32, 14, 18, 18]),
      sheet('Gastos', expensesSheet, [16, 18, 36, 14, 12, 22, 10, 14, 14]),
      sheet('Movimientos de cuentas', ledgerSheet, [16, 24, 22, 44, 16, 14, 14]),
      sheet('Traslados y retiros', movesSheet, [16, 10, 14, 24, 24, 14, 30, 14]),
      sheet('Cierres de caja', cashSheet, [10, 14, 16, 12, 14, 16, 14, 14, 14, 12, 14, 12, 12, 14, 14, 12, 14, 14, 30]),
      sheet('Clientes y fiados', creditSheet, [30, 26, 18, 30, 14, 18, 34]),
      sheet('Cartera por edades', agingSheet, [30, 18, 14, 12, 14, 14, 14, 16, 16, 14, 14, 16, 16]),
      sheet('Addi y Sistecrédito', entitySheet, [16, 14, 26, 16, 14, 14, 14, 14, 14]),
      sheet('Nómina', payrollSheet, [10, 28, 16, 16, 10, 14, 16, 12, 12, 14, 14, 14, 20, 12, 30]),
      sheet('Libro diario', journalSheet, [16, 14, 14, 40, 12, 36, 28, 14, 14]),
      sheet('Balance de prueba', trialSheet, [12, 44, 16, 16, 16]),
    ],
    { fontFamily: 'Calibri', fontSize: 11 },
  ).toFile(`Lila Store - paquete contable ${p.label}.xlsx`)
}
