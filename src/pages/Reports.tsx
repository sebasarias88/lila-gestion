import { useMemo, useState } from 'react'
import { Download, FileSpreadsheet, Send, Trophy, UserX } from 'lucide-react'
import toast from 'react-hot-toast'
import { staticData } from '@/lib/backend'
import { useCreditMovements, useCustomers, useExpenses, usePurchases, useSales } from '@/lib/queries'
import { AGING_BUCKETS, agingReport } from '@/lib/customerAccounts'
import { branchName, dateOnly, docTypeName, money, taxOf } from '@/lib/format'
import { downloadCsv } from '@/lib/csv'
import { Badge, Button, Card, PageHeader, Skeleton, Stat, Table } from '@/components/ui'
import { PeriodPicker, periods, type DateRange, type PeriodPreset } from '@/components/PeriodPicker'

const PRESETS: PeriodPreset[] = [
  { key: '7', label: '7 días', range: () => periods.lastDays(7) },
  { key: '14', label: '14 días', range: () => periods.lastDays(14) },
  { key: 'mes', label: 'Este mes', range: periods.thisMonth },
  { key: 'ant', label: 'Mes anterior', range: periods.previousMonth },
  { key: 'anio', label: 'Este año', range: periods.thisYear },
]

export function ReportsPage() {
  const sales = useSales()
  const purchases = usePurchases()
  const expenses = useExpenses()
  const customers = useCustomers()
  const [period, setPeriod] = useState<DateRange>(() => periods.lastDays(14))
  const { from, to } = period

  const r = useMemo(() => {
    const ss = (sales.data ?? []).filter(s => s.createdAt >= from && s.createdAt < to)
    const notes = ss.flatMap(s => s.creditNotes)
    const gross = ss.reduce((a, s) => a + s.total, 0)
    const returns = notes.reduce((a, c) => a + c.amount, 0)
    const tax = ss.filter(s => s.status !== 'anulada').reduce((a, s) => a + s.tax, 0)
    const cost = ss.filter(s => s.status !== 'anulada').reduce((a, s) => a + s.cost, 0)
    const pp = (purchases.data ?? []).filter(p => p.createdAt >= from && p.createdAt < to)
    const ee = (expenses.data ?? []).filter(e => e.at >= from && e.at < to)
    const taxIn = pp.reduce((a, p) => a + p.tax, 0) + ee.reduce((a, e) => a + e.tax, 0)
    const exp = ee.reduce((a, e) => a + e.amount - e.tax, 0)
    const net = gross - returns
    const profit = net - tax - cost - exp

    const sellers = staticData.users
      .filter(u => u.role === 'seller')
      .map(u => {
        const mine = ss.filter(s => s.sellerId === u.id)
        const total = mine.reduce((a, s) => a + s.total, 0)
        return { u, count: mine.length, total, avg: mine.length ? total / mine.length : 0, returns: mine.flatMap(s => s.creditNotes).length }
      })
      .sort((a, b) => b.total - a.total)

    const byCustomer = new Map<string, { total: number; last: string; count: number }>()
    for (const s of sales.data ?? []) {
      if (!s.customerId) continue
      const c = byCustomer.get(s.customerId) ?? { total: 0, last: '', count: 0 }
      c.total += s.createdAt >= from && s.createdAt < to ? s.total : 0
      c.count += 1
      if (s.createdAt > c.last) c.last = s.createdAt
      byCustomer.set(s.customerId, c)
    }
    const top = [...byCustomer.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 5)
    const limit = new Date(Date.now() - 10 * 864e5).toISOString()
    const inactive = (customers.data ?? []).filter(c => {
      const info = byCustomer.get(c.id)
      return !info || info.last < limit
    })
    return { ss, gross, returns, net, tax, cost, taxIn, exp, profit, sellers, top, inactive, ee }
  }, [sales.data, purchases.data, expenses.data, customers.data, from, to])

  const customerName = (id: string) => customers.data?.find(c => c.id === id)?.name ?? ''

  if (sales.isLoading)
    return (
      <div className="space-y-3">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64" />
      </div>
    )

  const exportSales = () =>
    downloadCsv(
      `ventas-${period}.csv`,
      ['Fecha', 'Documento', 'Tipo', 'Sede', 'Cliente', 'Base sin IVA', 'IVA', 'Recargo', 'Total', 'CUFE', 'Estado'],
      r.ss.map(s => [
        dateOnly(s.createdAt),
        s.number,
        docTypeName[s.docType],
        branchName[s.branch],
        s.customerId ? customerName(s.customerId) : 'Consumidor final',
        Math.round(s.subtotal - s.tax),
        Math.round(s.tax),
        s.surchargeTotal,
        s.total,
        s.cufe ?? (s.docType === 'interna' ? 'no aplica' : 'pendiente'),
        s.status,
      ]),
    )
  const exportTax = () => {
    const rows: (string | number)[][] = []
    r.ss.forEach(s =>
      s.lines.forEach(l =>
        rows.push([
          dateOnly(s.createdAt),
          s.number,
          l.name,
          l.qty,
          l.taxRate,
          Math.round(l.unitPrice * l.qty - taxOf(l.unitPrice * l.qty, l.taxRate)),
          Math.round(taxOf(l.unitPrice * l.qty, l.taxRate)),
        ]),
      ),
    )
    downloadCsv(`iva-ventas-${period}.csv`, ['Fecha', 'Documento', 'Producto', 'Cantidad', 'Tarifa IVA %', 'Base', 'IVA'], rows)
  }
  const exportExpenses = () =>
    downloadCsv(
      `gastos-${period}.csv`,
      ['Fecha', 'Categoría', 'Descripción', 'Sede', 'Valor', 'IVA descontable'],
      r.ee.map(e => [dateOnly(e.at), e.category, e.description, branchName[e.branch], e.amount, e.tax]),
    )

  return (
    <>
      <PageHeader
        title="Reportes"
        subtitle="Cómo va el negocio y lo que necesita la contadora, listo para Excel."
        actions={
          <PeriodPicker value={period} onChange={setPeriod} presets={PRESETS} />
        }
      />
      <div className="stat-grid grid grid-cols-2 gap-2 sm:gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Ventas netas" value={money(r.net)} hint={`Brutas ${money(r.gross)} − devoluciones ${money(r.returns)}`} />
        <Stat label="Costo de lo vendido" value={money(r.cost)} hint="Al costo promedio" />
        <Stat label="Gastos" value={money(r.exp)} hint="Sin IVA" />
        <Stat label="Utilidad" value={money(r.profit)} tone={r.profit >= 0 ? 'ok' : 'bad'} hint="Ventas sin IVA − costo − gastos" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-3 font-extrabold">IVA del periodo</div>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span>IVA generado (ventas)</span>
              <b className="tabular">{money(r.tax)}</b>
            </div>
            <div className="flex justify-between text-ok">
              <span>IVA descontable (compras y gastos)</span>
              <b className="tabular">−{money(r.taxIn)}</b>
            </div>
            <div className="flex justify-between border-t border-line pt-2 text-base font-black">
              <span>Saldo estimado</span>
              <span className="tabular">{money(r.tax - r.taxIn)}</span>
            </div>
          </div>
          <p className="mt-3 text-xs text-ink-soft">Valor de referencia para la contadora; la declaración la hace ella.</p>
        </Card>
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2 font-extrabold">
            <FileSpreadsheet className="size-5 text-lila-600" /> Para la contadora
          </div>
          <div className="grid gap-2">
            <Button variant="secondary" icon={<Download className="size-4" />} onClick={exportSales}>
              Ventas con CUFE (Excel)
            </Button>
            <Button variant="secondary" icon={<Download className="size-4" />} onClick={exportTax}>
              IVA por producto (Excel)
            </Button>
            <Button variant="secondary" icon={<Download className="size-4" />} onClick={exportExpenses}>
              Gastos e IVA descontable (Excel)
            </Button>
            <Button icon={<Send className="size-4" />} onClick={() => toast('En el sistema real se le envían los 3 archivos al correo de la contadora cada mes, solos.', { icon: '📧' })}>
              Enviar a la contadora
            </Button>
          </div>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.5fr_1fr_1fr]">
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2 font-extrabold">
            <Trophy className="size-5 text-lila-600" /> Vendedoras
          </div>
          <Table head={['Vendedora', 'Ventas', 'Total', 'Ticket prom.', 'Devol.']}>
            {r.sellers.map(s => (
              <tr key={s.u.id}>
                <td className="px-3 py-2 font-bold">
                  {s.u.name}
                  <div className="text-xs font-normal text-ink-soft">{s.u.branch ? branchName[s.u.branch] : ''}</div>
                </td>
                <td className="px-3 py-2 text-center tabular">{s.count}</td>
                <td className="px-3 py-2 text-right tabular">{money(s.total)}</td>
                <td className="px-3 py-2 text-right tabular">{money(s.avg)}</td>
                <td className="px-3 py-2 text-center">{s.returns ? <Badge tone="warn">{s.returns}</Badge> : '0'}</td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card className="p-5">
          <div className="mb-3 font-extrabold">Mejores clientes</div>
          <ol className="space-y-2 text-sm">
            {r.top.map(([id, info], i) => (
              <li key={id} className="flex items-center gap-2">
                <span className="grid size-6 place-items-center rounded-full bg-lila-100 text-xs font-black text-lila-700">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate">{customerName(id)}</span>
                <b className="tabular">{money(info.total)}</b>
              </li>
            ))}
          </ol>
        </Card>
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2 font-extrabold">
            <UserX className="size-5 text-warn" /> Dejaron de comprar (10+ días)
          </div>
          <ul className="space-y-2 text-sm">
            {r.inactive.slice(0, 6).map(c => (
              <li key={c.id} className="flex items-center justify-between gap-2">
                <span className="truncate">{c.name}</span>
                <a
                  className="text-xs font-bold text-lila-700 hover:underline"
                  href={`https://wa.me/57${c.phone}?text=${encodeURIComponent(`Hola ${c.name.split(' ')[0]} 💜, te extrañamos en Lila Store. Llegaron novedades que te van a encantar.`)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Escribirle
                </a>
              </li>
            ))}
            {r.inactive.length === 0 && <li className="text-ink-soft">Todos los clientes compraron hace poco.</li>}
          </ul>
        </Card>
      </div>
      <AgingReport />
      <FreightReport from={from} to={to} />
    </>
  )
}

/**
 * "Cartera por edades" for the accountant: what every customer owes today, split by how old each
 * invoice is, with the oldest one and the last payment. Downloads to Excel.
 */
function AgingReport() {
  const movements = useCreditMovements()
  const customers = useCustomers()
  const rows = useMemo(() => agingReport(movements.data ?? [], customers.data ?? []), [movements.data, customers.data])
  const totals = [0, 1, 2, 3].map(i => rows.reduce((a, r) => a + r.buckets[i], 0))
  const total = rows.reduce((a, r) => a + r.debt, 0)
  const inFavor = rows.reduce((a, r) => a + r.inFavor, 0)
  const name = (r: (typeof rows)[number]) => r.customer?.name ?? 'Cliente eliminado'
  const exportExcel = () =>
    downloadCsv(
      `cartera-por-edades-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Cliente', 'Documento', 'Teléfono', 'Facturas pendientes', ...AGING_BUCKETS, 'Total que debe', 'Saldo a favor', 'Saldo neto', 'Factura más antigua (días)', 'Último abono'],
      rows.map(r => [
        name(r),
        r.customer ? `${r.customer.docType} ${r.customer.docNumber}` : '',
        r.customer?.phone ?? '',
        r.openInvoices,
        ...r.buckets.map(Math.round),
        Math.round(r.debt),
        Math.round(r.inFavor),
        Math.round(r.balance),
        r.oldestDays,
        r.lastPayment ? dateOnly(r.lastPayment.at) : '',
      ]),
    )
  return (
    <Card className="mt-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line p-4">
        <div>
          <div className="font-extrabold">Cartera de clientes por edades</div>
          <div className="text-sm text-ink-soft">Lo que debe cada cliente hoy, según cuántos días tiene cada factura.</div>
        </div>
        <Button size="sm" variant="secondary" icon={<Download className="size-4" />} disabled={!rows.length} onClick={exportExcel}>
          Descargar Excel
        </Button>
      </div>
      {movements.isLoading || customers.isLoading ? (
        <div className="p-4">
          <Skeleton className="h-32" />
        </div>
      ) : !rows.length ? (
        <p className="p-4 text-sm text-ink-soft">Ningún cliente debe nada.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 p-4 sm:grid-cols-5">
            {AGING_BUCKETS.map((b, i) => (
              <Stat key={b} label={b} value={money(totals[i])} tone={i >= 2 && totals[i] ? 'bad' : undefined} />
            ))}
            <Stat label="Total por cobrar" value={money(total)} tone={total ? 'warn' : 'ok'} hint={inFavor ? `Saldos a favor de clientes: ${money(inFavor)}` : undefined} />
          </div>
          <Table head={['Cliente', 'Facturas', ...AGING_BUCKETS, 'Total', 'Más antigua', 'Último abono']}>
            {rows.map(r => (
              <tr key={r.customerId}>
                <td className="px-4 py-2">
                  <div className="font-bold">{name(r)}</div>
                  <div className="text-xs text-ink-soft">{r.customer ? `${r.customer.docType} ${r.customer.docNumber}` : ''}</div>
                </td>
                <td className="px-4 py-2 text-right tabular">{r.openInvoices}</td>
                {r.buckets.map((v, i) => (
                  <td key={i} className={`px-4 py-2 text-right tabular ${v && i >= 2 ? 'font-bold text-bad' : ''}`}>
                    {v ? money(v) : '—'}
                  </td>
                ))}
                <td className="px-4 py-2 text-right font-extrabold tabular">
                  {r.debt ? money(r.debt) : '—'}
                  {r.inFavor > 0 && <div className="text-xs font-semibold text-ok">{money(r.inFavor)} a favor</div>}
                </td>
                <td className="px-4 py-2 text-right tabular">{r.openInvoices ? `${r.oldestDays} días` : '—'}</td>
                <td className="cell-short px-4 py-2 text-ink-soft">{r.lastPayment ? `${dateOnly(r.lastPayment.at)} · ${money(r.lastPayment.amount)}` : 'Nunca'}</td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </Card>
  )
}

/** Freight in both directions: what came with supplier purchases and what was charged to or paid for customers, with where the money came from. */
function FreightReport({ from, to }: { from: string; to: string }) {
  const sales = useSales()
  const purchases = usePurchases()
  const expenses = useExpenses()
  const accountName = (id?: string | null) => staticData.accounts.find(a => a.id === id)?.name ?? '—'
  const rows = useMemo(() => {
    const out: { at: string; kind: string; ref: string; detail: string; amount: number; source: string }[] = []
    for (const p of purchases.data ?? [])
      if (p.freight && p.createdAt >= from && p.createdAt < to)
        out.push({
          at: p.createdAt,
          kind: 'Compra a proveedor',
          ref: p.invoiceNumber,
          detail: `${p.supplier}${p.freight.carrier ? ` · ${p.freight.carrier}` : ''} · ${money(
            p.freight.amount /
              Math.max(
                1,
                p.lines.reduce((a, l) => a + l.qty, 0),
              ),
          )} por unidad`,
          amount: -p.freight.amount,
          source: p.freight.paidTo === 'proveedor' ? 'En la factura del proveedor' : accountName(p.freight.accountId),
        })
    for (const s of sales.data ?? [])
      for (const l of s.lines)
        if (l.variantId === 'p-fletes-v1' && s.createdAt >= from && s.createdAt < to)
          out.push({ at: s.createdAt, kind: 'Cobrado al cliente', ref: s.number, detail: l.note || 'Fletes y domicilios', amount: l.unitPrice * l.qty, source: 'En la venta' })
    for (const e of expenses.data ?? [])
      if (e.category === 'Fletes' && e.at >= from && e.at < to)
        out.push({ at: e.at, kind: 'Envío pagado por Lila', ref: e.saleRef ?? '', detail: e.description, amount: -e.amount, source: accountName(e.accountId) })
    return out.sort((a, b) => b.at.localeCompare(a.at))
  }, [sales.data, purchases.data, expenses.data, from, to])
  const sum = (k: string) => rows.filter(r => r.kind === k).reduce((a, r) => a + Math.abs(r.amount), 0)
  return (
    <Card className="mt-6">
      <div className="border-b border-line p-4">
        <div className="font-extrabold">Fletes</div>
        <div className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
          <div>
            Compras a proveedores: <b className="tabular">{money(sum('Compra a proveedor'))}</b> <span className="text-xs text-ink-soft">(ya sumado al costo)</span>
          </div>
          <div>
            Cobrado a clientes: <b className="tabular">{money(sum('Cobrado al cliente'))}</b>
          </div>
          <div>
            Envíos pagados por Lila: <b className="tabular">{money(sum('Envío pagado por Lila'))}</b>
          </div>
        </div>
      </div>
      <Table head={['Fecha', 'Tipo', 'Documento', 'Detalle', 'De dónde salió', 'Valor']}>
        {rows.slice(0, 150).map((r, i) => (
          <tr key={i}>
            <td className="px-4 py-2 text-ink-soft">{dateOnly(r.at)}</td>
            <td className="px-4 py-2">
              <Badge tone={r.amount > 0 ? 'ok' : 'gray'}>{r.kind}</Badge>
            </td>
            <td className="px-4 py-2">{r.ref}</td>
            <td className="px-4 py-2">{r.detail}</td>
            <td className="px-4 py-2">{r.source}</td>
            <td className={`px-4 py-2 text-right font-bold tabular ${r.amount > 0 ? 'text-ok' : ''}`}>{money(Math.abs(r.amount))}</td>
          </tr>
        ))}
      </Table>
      {!rows.length && <p className="p-4 text-sm text-ink-soft">Sin fletes en este periodo.</p>}
    </Card>
  )
}
