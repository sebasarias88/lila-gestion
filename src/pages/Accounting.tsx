import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { Check, Download, FileSpreadsheet, Info, RotateCcw } from 'lucide-react'
import { useBooks } from '@/features/accounting/useBooks'
import { useLedger } from '@/features/accounting/useLedger'
import { buildPackage } from '@/features/accounting/exportPackage'
import { usePayroll } from '@/lib/queries'
import { ScopeBanner, ScopeToggle } from '@/features/accounting/ScopeToggle'
import { statements, trialBalance, usePucOverrides, type AccountKey, type JournalEntry } from '@/lib/accounting'
import { dateOnly, money } from '@/lib/format'
import { downloadCsv } from '@/lib/csv'
import { Badge, Button, Card, Input, PageHeader, Segmented, Select, SkeletonRows, Stat, Table, cx } from '@/components/ui'

type Tab = 'diario' | 'prueba' | 'auxiliar' | 'estados' | 'puc'
type Period = 'mes' | 'anio' | 'todo'

function periodRange(p: Period) {
  const now = new Date()
  if (p === 'mes')
    return {
      from: new Date(now.getFullYear(), now.getMonth(), 1).toISOString(),
      label: 'Este mes',
    }
  if (p === 'anio')
    return {
      from: new Date(now.getFullYear(), 0, 1).toISOString(),
      label: `Año ${now.getFullYear()}`,
    }
  return { from: '', label: 'Desde la apertura' }
}

const GROUP_NAME: Record<number, string> = {
  1: 'Activo',
  2: 'Pasivo',
  3: 'Patrimonio',
  4: 'Ingresos',
  5: 'Gastos',
  6: 'Costos de venta',
}

export function AccountingPage() {
  const { loading, journal, puc, hiddenInternal } = useBooks()
  const [tab, setTab] = useState<Tab>('diario')
  const [period, setPeriod] = useState<Period>('mes')
  const { from, label } = periodRange(period)
  const [account, setAccount] = useState<AccountKey>('cajaArmenia')

  const nameOf = useMemo(() => new Map(puc.map(a => [a.key, a])), [puc])
  const inPeriod = useMemo(() => journal.filter(e => e.date >= from), [journal, from])
  // Balance sheet is cumulative (since opening); income statement only the period.
  const trialAll = useMemo(() => trialBalance(journal, puc), [journal, puc])
  const trialPeriod = useMemo(() => trialBalance(inPeriod, puc), [inPeriod, puc])
  const balanceSheet = statements(trialAll)
  const income = statements(trialPeriod)
  const opening = useMemo(
    () =>
      new Map(
        trialBalance(
          journal.filter(e => e.date < from),
          puc,
        ).map(r => [r.account.key, r.balance]),
      ),
    [journal, from, puc],
  )
  const periodMap = useMemo(() => new Map(trialPeriod.map(r => [r.account.key, r])), [trialPeriod])
  // Classic trial balance: opening balance + period movements = closing balance.
  const trialRows = trialAll.map(r => ({
    account: r.account,
    opening: opening.get(r.account.key) ?? 0,
    debit: periodMap.get(r.account.key)?.debit ?? 0,
    credit: periodMap.get(r.account.key)?.credit ?? 0,
    closing: r.balance,
  }))
  const totals = trialPeriod.reduce((a, r) => ({ debit: a.debit + r.debit, credit: a.credit + r.credit }), { debit: 0, credit: 0 })
  const unbalanced = journal.filter(e => Math.abs(e.lines.reduce((a, l) => a + l.debit - l.credit, 0)) > 1)

  return (
    <>
      <PageHeader
        title="Contabilidad"
        subtitle="Cada venta, compra, gasto, abono, consignación de Addi y recaudo genera solo su asiento con cuentas del PUC. La contadora puede revisar y exportar todo."
        actions={
          <div className="flex flex-wrap gap-2">
            <ExportPackageButton />
            <ScopeToggle />
            <Segmented<Period>
              value={period}
              onChange={setPeriod}
              options={[
                { value: 'mes', label: 'Mes' },
                { value: 'anio', label: 'Año' },
                { value: 'todo', label: 'Todo' },
              ]}
            />
          </div>
        }
      />
      <ScopeBanner hidden={hiddenInternal} />
      {loading ? (
        <SkeletonRows rows={10} />
      ) : (
        <>
          <div className="stat-grid grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            <Stat label="Asientos del periodo" value={inPeriod.length} hint={label} />
            <Stat
              label="Débitos = Créditos"
              value={money(totals.debit)}
              tone={Math.round(totals.debit) === Math.round(totals.credit) ? 'ok' : 'bad'}
              hint={Math.round(totals.debit) === Math.round(totals.credit) ? 'Partida doble cuadrada' : 'Descuadre'}
            />
            <Stat label="Utilidad del periodo" value={money(income.profit)} tone={income.profit >= 0 ? 'ok' : 'bad'} hint="Ingresos − costo − gastos" />
            <Stat label="Patrimonio a hoy" value={money(balanceSheet.assets - balanceSheet.liabilities)} hint="Activo − pasivo" />
          </div>
          <div className="mt-4 overflow-x-auto">
            <Segmented<Tab>
              value={tab}
              onChange={setTab}
              options={[
                { value: 'diario', label: 'Libro diario' },
                { value: 'prueba', label: 'Balance de prueba' },
                { value: 'auxiliar', label: 'Auxiliar por cuenta' },
                { value: 'estados', label: 'Estados financieros' },
                { value: 'puc', label: 'Plan de cuentas' },
              ]}
            />
          </div>
          <div className="mt-4">
            {tab === 'diario' && <Journal entries={inPeriod} nameOf={nameOf} label={label} />}
            {tab === 'prueba' && (
              <Card>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4">
                  <div className="font-extrabold">Balance de prueba · {label}</div>
                  <Button
                    variant="secondary"
                    icon={<Download className="size-4" />}
                    onClick={() =>
                      downloadCsv(
                        `balance-prueba-${label}.csv`,
                        ['Cuenta', 'Nombre', 'Saldo anterior', 'Débitos', 'Créditos', 'Saldo final'],
                        trialRows.map(r => [r.account.code, r.account.name, Math.round(r.opening), Math.round(r.debit), Math.round(r.credit), Math.round(r.closing)]),
                      )
                    }
                  >
                    Excel
                  </Button>
                </div>
                <Table head={['Cuenta', 'Nombre', 'Saldo anterior', 'Débitos', 'Créditos', 'Saldo final']}>
                  {trialRows.map(r => (
                    <tr key={r.account.key} className="cursor-pointer hover:bg-lila-50" onClick={() => (setAccount(r.account.key), setTab('auxiliar'))}>
                      <td className="px-4 py-2 font-mono text-sm">{r.account.code}</td>
                      <td className="px-4 py-2 font-semibold">{r.account.name}</td>
                      <td className="px-4 py-2 text-right text-ink-soft tabular">{money(r.opening)}</td>
                      <td className="px-4 py-2 text-right tabular">{money(r.debit)}</td>
                      <td className="px-4 py-2 text-right tabular">{money(r.credit)}</td>
                      <td className="px-4 py-2 text-right font-bold tabular">{money(r.closing)}</td>
                    </tr>
                  ))}
                  <tr className="bg-lila-50 font-extrabold">
                    <td className="px-4 py-2" colSpan={3}>
                      Movimientos del periodo
                    </td>
                    <td className="px-4 py-2 text-right tabular">{money(totals.debit)}</td>
                    <td className="px-4 py-2 text-right tabular">{money(totals.credit)}</td>
                    <td />
                  </tr>
                </Table>
              </Card>
            )}
            {tab === 'auxiliar' && <Ledger entries={inPeriod} account={account} setAccount={setAccount} puc={puc} label={label} />}
            {tab === 'estados' && (
              <div className="grid gap-4 lg:grid-cols-2">
                <Card className="p-5">
                  <div className="font-extrabold">Estado de resultados · {label}</div>
                  <Statement
                    rows={[
                      ['Ingresos por ventas (neto de devoluciones)', income.income],
                      ['Costo de la mercancía vendida', -income.cost],
                      ['Utilidad bruta', income.income - income.cost, true],
                      ...trialPeriod.filter(r => r.account.group === 5).map(r => [r.account.name, -r.balance] as [string, number]),
                      ['Utilidad del periodo (antes de impuestos)', income.profit, true],
                    ]}
                  />
                </Card>
                <Card className="p-5">
                  <div className="font-extrabold">Balance general · a hoy</div>
                  <Statement
                    rows={[
                      ...trialAll.filter(r => r.account.group === 1).map(r => [r.account.name, r.balance] as [string, number]),
                      ['Total activo', balanceSheet.assets, true],
                      ...trialAll.filter(r => r.account.group === 2).map(r => [r.account.name, r.balance] as [string, number]),
                      ['Total pasivo', balanceSheet.liabilities, true],
                      ['Capital', balanceSheet.equity],
                      ['Utilidad acumulada', balanceSheet.profit],
                      ['Total patrimonio', balanceSheet.equity + balanceSheet.profit, true],
                      ['Pasivo + patrimonio', balanceSheet.liabilities + balanceSheet.equity + balanceSheet.profit, true],
                    ]}
                  />
                </Card>
              </div>
            )}
            {tab === 'puc' && <PucEditor />}
          </div>
          <div className="mt-4 flex items-start gap-2 rounded-2xl bg-lila-50 p-4 text-sm">
            <Info className="mt-0.5 size-4 shrink-0 text-lila-600" />
            <div>
              Las cuentas son sugeridas según el PUC para comerciantes. La contadora puede cambiar cualquier código en <b>Plan de cuentas</b> y todo se recalcula. Depreciaciones, provisiones,
              retenciones y ajustes de cierre los registra ella.
              {unbalanced.length > 0 && <span className="ml-1 font-bold text-bad">Hay {unbalanced.length} asientos descuadrados.</span>}
            </div>
          </div>
        </>
      )}
    </>
  )
}

function Journal({ entries, nameOf, label }: { entries: JournalEntry[]; nameOf: Map<AccountKey, { code: string; name: string }>; label: string }) {
  const [shown, setShown] = useState(25)
  const list = [...entries].reverse()
  const exportCsv = () =>
    downloadCsv(
      `libro-diario-${label}.csv`,
      ['Fecha', 'Comprobante', 'Tipo', 'Concepto', 'Cuenta', 'Nombre cuenta', 'Tercero', 'Débito', 'Crédito'],
      entries.flatMap(e =>
        e.lines.map(l => [dateOnly(e.date), e.doc, e.kind, e.concept, nameOf.get(l.account)?.code ?? '', nameOf.get(l.account)?.name ?? '', l.third ?? '', Math.round(l.debit), Math.round(l.credit)]),
      ),
    )
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4">
        <div className="font-extrabold">
          Libro diario · {label} <span className="font-normal text-ink-soft">({entries.length} asientos)</span>
        </div>
        <Button variant="secondary" icon={<Download className="size-4" />} onClick={exportCsv}>
          Excel
        </Button>
      </div>
      <div className="divide-y divide-line">
        {list.slice(0, shown).map(e => (
          <div key={e.id} className="p-4">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-ink-soft">{dateOnly(e.date)}</span>
              <Badge tone="lila">{e.kind}</Badge>
              <b>{e.doc}</b>
              <span className="text-ink-soft">{e.concept}</span>
            </div>
            <table className="w-full text-xs sm:text-sm">
              <tbody>
                {e.lines.map((l, i) => (
                  <tr key={i}>
                    <td className={cx('hidden w-28 py-0.5 font-mono sm:table-cell', l.credit > 0 && 'sm:pl-6')}>{nameOf.get(l.account)?.code}</td>
                    <td className={cx('py-0.5 pr-2', l.credit > 0 && 'pl-4 sm:pl-6')}>
                      <span className="block font-mono text-[11px] text-ink-soft sm:hidden">{nameOf.get(l.account)?.code}</span>
                      {nameOf.get(l.account)?.name}
                      {l.third && <span className="text-ink-soft"> · {l.third}</span>}
                    </td>
                    <td className="w-24 py-0.5 text-right tabular sm:w-32">{l.debit ? money(l.debit) : ''}</td>
                    <td className="w-24 py-0.5 text-right tabular sm:w-32">{l.credit ? money(l.credit) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
      {shown < list.length && (
        <div className="p-4 text-center">
          <Button variant="ghost" onClick={() => setShown(s => s + 50)}>
            Ver más asientos
          </Button>
        </div>
      )}
    </Card>
  )
}

function Ledger({
  entries,
  account,
  setAccount,
  puc,
  label,
}: {
  entries: JournalEntry[]
  account: AccountKey
  setAccount: (k: AccountKey) => void
  puc: { key: AccountKey; code: string; name: string; group: number }[]
  label: string
}) {
  const acc = puc.find(a => a.key === account)!
  const debitNature = acc.group === 1 || acc.group === 5 || acc.group === 6
  let running = 0
  const rows = entries.flatMap(e =>
    e.lines
      .filter(l => l.account === account)
      .map(l => {
        running += debitNature ? l.debit - l.credit : l.credit - l.debit
        return { e, l, balance: running }
      }),
  )
  return (
    <Card>
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line p-4">
        <Select<AccountKey>
          label="Cuenta"
          className="w-full sm:w-80"
          value={account}
          onChange={setAccount}
          options={puc.map(a => ({
            value: a.key,
            label: `${a.code} · ${a.name}`,
          }))}
        />
        <Button
          variant="secondary"
          icon={<Download className="size-4" />}
          onClick={() =>
            downloadCsv(
              `auxiliar-${acc.code}-${label}.csv`,
              ['Fecha', 'Comprobante', 'Concepto', 'Tercero', 'Débito', 'Crédito', 'Saldo'],
              rows.map(({ e, l, balance }) => [dateOnly(e.date), e.doc, e.concept, l.third ?? '', Math.round(l.debit), Math.round(l.credit), Math.round(balance)]),
            )
          }
        >
          Excel
        </Button>
      </div>
      <Table head={['Fecha', 'Comprobante', 'Concepto', 'Tercero', 'Débito', 'Crédito', 'Saldo']}>
        {rows
          .slice(-120)
          .reverse()
          .map(({ e, l, balance }, i) => (
            <tr key={i}>
              <td className="px-4 py-2 text-ink-soft">{dateOnly(e.date)}</td>
              <td className="px-4 py-2 font-bold">{e.doc}</td>
              <td className="px-4 py-2">{e.concept}</td>
              <td className="px-4 py-2">{l.third ?? '—'}</td>
              <td className="px-4 py-2 text-right tabular">{l.debit ? money(l.debit) : ''}</td>
              <td className="px-4 py-2 text-right tabular">{l.credit ? money(l.credit) : ''}</td>
              <td className="px-4 py-2 text-right font-bold tabular">{money(balance)}</td>
            </tr>
          ))}
      </Table>
      {rows.length === 0 && <div className="p-6 text-center text-ink-soft">Sin movimientos en {label.toLowerCase()}.</div>}
    </Card>
  )
}

function Statement({ rows }: { rows: [string, number, boolean?][] }) {
  return (
    <div className="mt-3 divide-y divide-line text-sm">
      {rows.map(([name, value, strong], i) => (
        <div key={i} className={cx('flex justify-between gap-4 py-1.5', strong && 'font-extrabold')}>
          <span>{name}</span>
          <span className={cx('tabular', value < 0 && 'text-bad')}>{money(value)}</span>
        </div>
      ))}
    </div>
  )
}

function PucEditor() {
  const { overrides, setCode, reset } = usePucOverrides()
  const { puc } = useBooks()
  const [draft, setDraft] = useState<Partial<Record<AccountKey, string>>>({})
  const save = () => {
    for (const [k, v] of Object.entries(draft)) if (v && /^\d{4,10}$/.test(v)) setCode(k as AccountKey, v)
    setDraft({})
    toast.success('Plan de cuentas actualizado. Todos los informes se recalcularon.')
  }
  const groups = [1, 2, 3, 4, 5, 6] as const
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
        <div>
          <div className="font-extrabold">Plan de cuentas</div>
          <div className="text-sm text-ink-soft">Cambie el código de cualquier cuenta para que coincida con el plan de la contadora.</div>
        </div>
        <div className="flex gap-2">
          {Object.keys(overrides).length > 0 && (
            <Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={() => (reset(), toast.success('Volvió al PUC sugerido'))}>
              Restaurar sugerido
            </Button>
          )}
          <Button icon={<Check className="size-4" />} disabled={Object.keys(draft).length === 0} onClick={save}>
            Guardar cambios
          </Button>
        </div>
      </div>
      <div className="grid gap-x-8 gap-y-6 p-4 lg:grid-cols-2">
        {groups.map(g => (
          <div key={g}>
            <div className="mb-2 text-xs font-extrabold tracking-wide text-ink-soft uppercase">
              {g} · {GROUP_NAME[g]}
            </div>
            <div className="space-y-2">
              {puc
                .filter(a => a.group === g)
                .map(a => (
                  <div key={a.key} className="flex items-center gap-3">
                    <Input
                      className="w-32 font-mono"
                      inputMode="numeric"
                      value={draft[a.key] ?? a.code}
                      onChange={e =>
                        setDraft(d => ({
                          ...d,
                          [a.key]: e.target.value.replace(/\D/g, ''),
                        }))
                      }
                    />
                    <span className="text-sm font-semibold">{a.name}</span>
                    {overrides[a.key] && <Badge tone="lila">Editada</Badge>}
                  </div>
                ))}
            </div>
          </div>
        ))}
      </div>
    </Card>
  )
}

/** One Excel with everything of a month for the accountant: sales, notes, purchases, payments, accounts, closings, payroll, journal. */
function ExportPackageButton() {
  const books = useBooks()
  const ledger = useLedger()
  const payroll = usePayroll()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const now = new Date()
  const months = Array.from({ length: 6 }, (_, i) => new Date(now.getFullYear(), now.getMonth() - i, 1))
  const [month, setMonth] = useState(months[0].toISOString())
  const label = (d: Date) => d.toLocaleDateString('es-CO', { month: 'long', year: 'numeric' }).replace(' de ', ' ')
  const loading = books.loading || ledger.loading || payroll.isLoading
  const run = async () => {
    const start = new Date(month)
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 1)
    setBusy(true)
    try {
      await buildPackage({
        from: start.toISOString(),
        to: end.toISOString(),
        label: label(start),
        sales: books.sales,
        purchases: books.purchases,
        expenses: books.expenses,
        supplierPayments: books.supplierPayments,
        suppliers: books.suppliers,
        customers: books.customers,
        credit: books.credit,
        collections: books.collections,
        receivables: books.receivables,
        settlements: books.settlements,
        moneyMoves: books.moneyMoves,
        sessions: books.sessions,
        payroll: payroll.data,
        ledger: ledger.lines,
        journal: books.journal,
        puc: books.puc,
      })
      toast.success('Paquete descargado: un Excel con una hoja por tema')
      setOpen(false)
    } catch (e) {
      toast.error(`No se pudo generar el Excel: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Button variant="secondary" icon={<FileSpreadsheet className="size-4" />} onClick={() => setOpen(true)}>
        Paquete para la contadora
      </Button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center" onMouseDown={() => setOpen(false)}>
          <div onMouseDown={e => e.stopPropagation()} className="w-full max-w-md space-y-4 rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="text-lg font-extrabold">Paquete contable del mes</div>
            <p className="text-sm text-ink-soft">
              Un Excel con todo el mes: ventas, notas crédito, compras con fletes, pagos a proveedores y de dónde salió el dinero, gastos, movimientos de cada cuenta, cierres de caja, fiados, Addi y
              Sistecrédito, nómina, libro diario y balance de prueba.
            </p>
            <Select value={month} onChange={setMonth} options={months.map(m => ({ value: m.toISOString(), label: label(m) }))} />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button icon={<Download className="size-4" />} loading={busy || loading} onClick={run}>
                Descargar Excel
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
