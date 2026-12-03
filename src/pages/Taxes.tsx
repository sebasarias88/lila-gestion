import { useMemo, useState } from 'react'
import { Download, Info, Landmark } from 'lucide-react'
import { useBooks } from '@/features/accounting/useBooks'
import { ScopeBanner, ScopeToggle } from '@/features/accounting/ScopeToggle'
import { dateOnly, docTypeName, money, taxOf } from '@/lib/format'
import { downloadCsv } from '@/lib/csv'
import { staticData } from '@/lib/backend'
import { Badge, Button, Card, PageHeader, Segmented, SkeletonRows, Stat, Table } from '@/components/ui'

type Period = 'mes' | 'bimestre' | 'cuatrimestre'

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']

/** DIAN periods: monthly view, bimonthly (Jan–Feb…) or four-monthly (Jan–Apr…) IVA returns. */
function range(period: Period) {
  const now = new Date()
  const m = now.getMonth()
  const size = period === 'mes' ? 1 : period === 'bimestre' ? 2 : 4
  const start = Math.floor(m / size) * size
  const from = new Date(now.getFullYear(), start, 1)
  const to = new Date(now.getFullYear(), start + size, 1)
  const label = size === 1 ? `${MONTHS.at(start)} ${now.getFullYear()}` : `${MONTHS.at(start)} a ${MONTHS.at(start + size - 1)} ${now.getFullYear()}`
  return { from: from.toISOString(), to: to.toISOString(), label }
}

export function TaxesPage() {
  const books = useBooks()
  const [period, setPeriod] = useState<Period>('bimestre')
  const { from, to, label } = range(period)
  const [tab, setTab] = useState<'ventas' | 'compras'>('ventas')

  const data = useMemo(() => {
    const inRange = (iso: string) => iso >= from && iso < to
    const customerOf = (id: string | null) => books.customers.find(c => c.id === id)
    const salesRows = books.sales
      .filter(s => inRange(s.createdAt))
      .map(s => {
        const returns = s.creditNotes.reduce(
          (a, cn) => {
            for (const l of cn.lines) {
              const sl = s.lines.find(x => x.variantId === l.variantId)
              if (!sl) continue
              a.gross += sl.unitPrice * l.qty
              a.tax += taxOf(sl.unitPrice * l.qty, sl.taxRate)
            }
            return a
          },
          { gross: 0, tax: 0 },
        )
        const c = customerOf(s.customerId)
        return {
          s,
          c,
          base: s.subtotal - s.tax + s.surchargeTotal - (returns.gross - returns.tax),
          tax: s.tax - returns.tax,
          total: s.total - returns.gross,
        }
      })
    const byRate = new Map<string, { base: number; tax: number }>()
    for (const { s } of salesRows)
      for (const l of s.lines) {
        const key = `${l.taxRate}%`
        const cur = byRate.get(key) ?? { base: 0, tax: 0 }
        const t = taxOf(l.unitPrice * l.qty, l.taxRate)
        cur.base += l.unitPrice * l.qty - t
        cur.tax += t
        byRate.set(key, cur)
      }
    const byDoc = new Map<string, { count: number; tax: number }>()
    for (const row of salesRows) {
      const cur = byDoc.get(row.s.docType) ?? { count: 0, tax: 0 }
      cur.count += 1
      cur.tax += row.tax
      byDoc.set(row.s.docType, cur)
    }
    const purchases = books.purchases
      .filter(p => inRange(p.createdAt))
      .map(p => ({
        date: p.createdAt,
        who: p.supplier,
        nit: p.supplierNit,
        doc: p.invoiceNumber,
        base: p.subtotal,
        tax: p.tax,
        origin: 'Compra de mercancía',
      }))
    const expenses = books.expenses
      .filter(e => inRange(e.at) && e.tax > 0)
      .map(e => ({
        date: e.at,
        who: e.description,
        nit: '—',
        doc: 'Gasto',
        base: e.amount - e.tax,
        tax: e.tax,
        origin: e.category,
      }))
    const commissions = books.receivables
      .filter(x => x.status === 'recibido' && x.receivedAt && inRange(x.receivedAt) && x.commissionTax > 0)
      .map(x => ({
        date: x.receivedAt!,
        who: staticData.paymentMethods.find(m => m.id === x.methodId)?.name ?? '',
        nit: '—',
        doc: x.saleNumber,
        base: x.commission,
        tax: x.commissionTax,
        origin: 'Comisión',
      }))
    const deductible = [...purchases, ...expenses, ...commissions].sort((a, b) => b.date.localeCompare(a.date))
    const generated = salesRows.reduce((a, x) => a + x.tax, 0)
    const deductibleTotal = deductible.reduce((a, x) => a + x.tax, 0)
    return { salesRows, byRate, byDoc, deductible, generated, deductibleTotal }
  }, [books.sales, books.purchases, books.expenses, books.receivables, books.customers, from, to])

  const exportSalesBook = () =>
    downloadCsv(
      `libro-ventas-${label}.csv`,
      ['Fecha', 'Documento', 'Tipo', 'Cliente', 'Identificación', 'Base', 'IVA', 'Total', 'CUFE'],
      data.salesRows.map(({ s, c, base, tax, total }) => [
        dateOnly(s.createdAt),
        s.number,
        docTypeName[s.docType],
        c?.name ?? 'Consumidor final',
        c ? `${c.docType} ${c.docNumber}` : '222222222222',
        Math.round(base),
        Math.round(tax),
        Math.round(total),
        s.cufe ?? '',
      ]),
    )
  const exportPurchasesBook = () =>
    downloadCsv(
      `iva-descontable-${label}.csv`,
      ['Fecha', 'Origen', 'Tercero', 'NIT', 'Documento', 'Base', 'IVA'],
      data.deductible.map(x => [dateOnly(x.date), x.origin, x.who, x.nit, x.doc, Math.round(x.base), Math.round(x.tax)]),
    )

  return (
    <>
      <PageHeader
        title="Impuestos (IVA)"
        subtitle="De dónde sale cada peso de IVA: el generado sale de las ventas y el descontable de las compras, los gastos con factura y las comisiones."
        actions={
          <div className="flex flex-wrap gap-2">
            <ScopeToggle />
            <Segmented<Period>
              value={period}
              onChange={setPeriod}
              options={[
                { value: 'mes', label: 'Mes' },
                { value: 'bimestre', label: 'Bimestre' },
                { value: 'cuatrimestre', label: 'Cuatrimestre' },
              ]}
            />
          </div>
        }
      />
      <p className="mb-4 text-sm font-bold text-ink-soft">Periodo: {label}</p>
      <ScopeBanner hidden={books.hiddenInternal} />
      {books.loading ? (
        <SkeletonRows rows={8} />
      ) : (
        <>
          <div className="stat-grid grid grid-cols-2 gap-2 sm:gap-3 sm:grid-cols-3">
            <Stat label="IVA generado" value={money(data.generated)} hint="De las ventas, menos las devoluciones" />
            <Stat label="IVA descontable" value={money(data.deductibleTotal)} tone="ok" hint="De compras, gastos y comisiones con factura" />
            <Stat
              label="Saldo estimado a pagar"
              value={money(data.generated - data.deductibleTotal)}
              tone={data.generated - data.deductibleTotal > 0 ? 'warn' : 'ok'}
              hint="Antes de retenciones y ajustes de la contadora"
            />
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card className="p-5">
              <div className="mb-3 font-extrabold">IVA generado por tarifa</div>
              <Table head={['Tarifa', 'Base', 'IVA']}>
                {[...data.byRate.entries()].map(([rate, v]) => (
                  <tr key={rate}>
                    <td className="px-4 py-2 font-bold">{rate}</td>
                    <td className="px-4 py-2 text-right tabular">{money(v.base)}</td>
                    <td className="px-4 py-2 text-right font-bold tabular">{money(v.tax)}</td>
                  </tr>
                ))}
              </Table>
            </Card>
            <Card className="p-5">
              <div className="mb-3 font-extrabold">Por tipo de documento</div>
              <Table head={['Documento', 'Cantidad', 'IVA']}>
                {[...data.byDoc.entries()].map(([doc, v]) => (
                  <tr key={doc}>
                    <td className="px-4 py-2 font-bold">
                      {docTypeName[doc as keyof typeof docTypeName]}
                      {doc === 'interna' && <div className="text-xs font-normal text-ink-soft">No se transmitió a la DIAN; igual suma al IVA generado</div>}
                    </td>
                    <td className="px-4 py-2 text-center tabular">{v.count}</td>
                    <td className="px-4 py-2 text-right font-bold tabular">{money(v.tax)}</td>
                  </tr>
                ))}
              </Table>
            </Card>
          </div>
          <Card className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
              <Segmented
                value={tab}
                onChange={setTab}
                options={[
                  {
                    value: 'ventas',
                    label: `Libro de ventas (${data.salesRows.length})`,
                  },
                  {
                    value: 'compras',
                    label: `IVA descontable (${data.deductible.length})`,
                  },
                ]}
              />
              <Button variant="secondary" icon={<Download className="size-4" />} onClick={tab === 'ventas' ? exportSalesBook : exportPurchasesBook}>
                Excel
              </Button>
            </div>
            {tab === 'ventas' ? (
              <Table head={['Fecha', 'Documento', 'Cliente', 'Base', 'IVA', 'Total']}>
                {data.salesRows.slice(0, 80).map(({ s, c, base, tax, total }) => (
                  <tr key={s.id}>
                    <td className="px-4 py-2 text-ink-soft">{dateOnly(s.createdAt)}</td>
                    <td className="px-4 py-2">
                      <b>{s.number}</b> {s.docType === 'interna' && <Badge>Sin doc. electrónico</Badge>}
                    </td>
                    <td className="px-4 py-2">{c ? `${c.name} · ${c.docType} ${c.docNumber}` : 'Consumidor final'}</td>
                    <td className="px-4 py-2 text-right tabular">{money(base)}</td>
                    <td className="px-4 py-2 text-right font-bold tabular">{money(tax)}</td>
                    <td className="px-4 py-2 text-right tabular">{money(total)}</td>
                  </tr>
                ))}
              </Table>
            ) : (
              <Table head={['Fecha', 'Origen', 'Tercero', 'NIT', 'Documento', 'Base', 'IVA']}>
                {data.deductible.map((x, i) => (
                  <tr key={i}>
                    <td className="px-4 py-2 text-ink-soft">{dateOnly(x.date)}</td>
                    <td className="px-4 py-2">
                      <Badge tone="lila">{x.origin}</Badge>
                    </td>
                    <td className="px-4 py-2 font-semibold">{x.who}</td>
                    <td className="px-4 py-2">{x.nit}</td>
                    <td className="px-4 py-2">{x.doc}</td>
                    <td className="px-4 py-2 text-right tabular">{money(x.base)}</td>
                    <td className="px-4 py-2 text-right font-bold text-ok tabular">{money(x.tax)}</td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
          <div className="mt-4 flex items-start gap-2 rounded-2xl bg-lila-50 p-4 text-sm">
            <Info className="mt-0.5 size-4 shrink-0 text-lila-600" />
            <div>
              Todo lo que se ve aquí también queda como asiento contable en las cuentas 240805 (IVA generado) y 240810 (IVA descontable). Ver <b>Contabilidad</b>. La declaración y las retenciones las
              define la contadora.
              <Landmark className="ml-1 inline size-4 text-lila-600" />
            </div>
          </div>
        </>
      )}
    </>
  )
}
