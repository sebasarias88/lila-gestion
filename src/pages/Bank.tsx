import { useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { CheckCircle2, Landmark, Link2, Upload } from 'lucide-react'
import { api, mode, staticData } from '@/lib/backend'
import { qk, useAction, useBankLines, useExpenses, useReceivables, useSales } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { dateOnly, money } from '@/lib/format'
import { Badge, Button, Card, PageHeader, SkeletonRows, Stat, Table } from '@/components/ui'
import { TransferChecks } from '@/features/transfers/TransferChecks'

type Candidate = { ref: string; label: string }

/**
 * Bank reconciliation: each line of the statement is matched with what the
 * system expected (Addi/Sistecrédito deposits, transfers, expenses).
 */
export function BankPage() {
  const { user } = useCurrentUser()
  const lines = useBankLines()
  const receivables = useReceivables()
  const sales = useSales()
  const expenses = useExpenses()
  const match = useAction((v: { id: string; ref: string }) => api.matchBankLine(v.id, v.ref, user!.id), [qk.bank, qk.audit])
  const fileRef = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState(false)
  const importLines = useAction((rows: { accountId: string; date: string; description: string; amount: number }[]) => api.importBankLines(rows, user!.id), [qk.bank, qk.audit])
  const onFile = async (file: File) => {
    setImporting(true)
    try {
      const rows = await readStatement(file)
      if (!rows.length) throw new Error('No encontré movimientos. El archivo debe tener columnas de fecha, descripción y valor.')
      await importLines.mutateAsync(rows)
      toast.success(`${rows.length} movimientos cargados`)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setImporting(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const candidates = useMemo(() => {
    const out = new Map<string, Candidate | null>()
    for (const l of lines.data ?? []) {
      let c: Candidate | null = null
      if (l.amount > 0) {
        // Addi / Sistecrédito deposit: sum of nets close to the amount.
        const received = (receivables.data ?? []).filter(r => r.status === 'recibido')
        const r = received.find(x => Math.abs(x.net - l.amount) < 2000)
        if (r) c = { ref: r.saleNumber, label: `Consignación ${staticData.paymentMethods.find(m => m.id === r.methodId)?.name} · ${r.saleNumber}` }
        if (!c) {
          const direct = ['llave', 'transferencia', 'debito', 'credito', 'wompi']
          const s = (sales.data ?? []).find(x => x.payments.some(p => direct.includes(p.methodId) && Math.abs(p.amount + p.surcharge - l.amount) < 1))
          if (s) c = { ref: s.number, label: `Venta ${s.number} (${s.payments.map(p => staticData.paymentMethods.find(m => m.id === p.methodId)?.name).join(' + ')})` }
        }
      } else {
        const e = (expenses.data ?? []).find(x => x.accountId === 'bancolombia' && x.amount === -l.amount)
        if (e) c = { ref: e.description, label: `Gasto: ${e.description}` }
      }
      out.set(l.id, c)
    }
    return out
  }, [lines.data, receivables.data, sales.data, expenses.data])

  const all = lines.data ?? []
  const done = all.filter(l => l.matchedWith).length

  return (
    <>
      <input ref={fileRef} type="file" accept=".xlsx,.csv" className="hidden" onChange={e => e.target.files?.[0] && onFile(e.target.files[0])} />
      <PageHeader
        title="Bancos y transferencias"
        subtitle="Verifica que cada transferencia sí entró y sube el extracto de Bancolombia: el sistema encuentra a qué venta, consignación o gasto corresponde cada movimiento."
        actions={
          <Button
            variant="secondary"
            icon={<Upload className="size-4" />}
            loading={importing}
            onClick={() => (mode === 'demo' ? toast('En el sistema real subes el extracto en Excel de Bancolombia. Aquí ya hay uno de ejemplo cargado.', { icon: '🏦' }) : fileRef.current?.click())}
          >
            Subir extracto
          </Button>
        }
      />
      <TransferChecks />
      <h2 className="mb-3 font-extrabold">Conciliación con el extracto</h2>
      <div className="mb-4 stat-grid grid grid-cols-2 gap-2 sm:gap-3 sm:grid-cols-3">
        <Stat label="Movimientos del extracto" value={all.length} />
        <Stat label="Conciliados" value={`${done} de ${all.length}`} tone={done === all.length ? 'ok' : undefined} />
        <Stat
          label="Sin explicar"
          value={money(all.filter(l => !l.matchedWith && !candidates.get(l.id)).reduce((a, l) => a + l.amount, 0))}
          tone="warn"
          hint="Revísalos: pueden ser cobros del banco o pagos sin registrar"
        />
      </div>
      <Card>
        {lines.isLoading ? (
          <SkeletonRows rows={6} />
        ) : (
          <Table head={['Fecha', 'Descripción del banco', 'Valor', 'En el sistema', '']}>
            {all.map(l => {
              const c = candidates.get(l.id)
              return (
                <tr key={l.id}>
                  <td className="px-4 py-3 text-ink-soft">{dateOnly(l.date)}</td>
                  <td className="px-4 py-3 font-mono text-xs">{l.description}</td>
                  <td className={`px-4 py-3 text-right font-bold tabular ${l.amount < 0 ? 'text-bad' : 'text-ok'}`}>{money(l.amount)}</td>
                  <td className="px-4 py-3 text-sm">
                    {l.matchedWith ? (
                      <Badge tone="ok">
                        <CheckCircle2 className="size-3" /> {l.matchedWith}
                      </Badge>
                    ) : c ? (
                      <span>
                        <Badge tone="lila">Sugerido</Badge> {c.label}
                      </span>
                    ) : (
                      <Badge tone="warn">No encontrado</Badge>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {!l.matchedWith && c && (
                      <Button size="sm" icon={<Link2 className="size-4" />} loading={match.isPending && match.variables?.id === l.id} onClick={() => match.mutate({ id: l.id, ref: c.ref })}>
                        Conciliar
                      </Button>
                    )}
                    {!l.matchedWith && !c && (
                      <Button size="sm" variant="ghost" icon={<Landmark className="size-4" />} onClick={() => match.mutate({ id: l.id, ref: 'Gasto bancario registrado' })}>
                        Registrar como gasto
                      </Button>
                    )}
                  </td>
                </tr>
              )
            })}
          </Table>
        )}
      </Card>
    </>
  )
}

/**
 * Bank statement (Bancolombia Excel or CSV): finds the date, description and amount
 * columns by their names, whatever order the bank uses.
 */
async function readStatement(file: File) {
  let rows: unknown[][]
  if (file.name.toLowerCase().endsWith('.csv')) {
    const text = await file.text()
    const sep = (text.split('\n')[0].match(/;/g)?.length ?? 0) > (text.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ','
    rows = text.split(/\r?\n/).map(l => l.split(sep).map(c => c.replace(/^"|"$/g, '').trim()))
  } else {
    const { readSheet } = await import('read-excel-file/browser')
    rows = (await readSheet(file)) as unknown[][]
  }
  const headerAt = rows.findIndex(r => r.some(c => /fecha/i.test(String(c ?? ''))) && r.some(c => /valor|monto|importe/i.test(String(c ?? ''))))
  if (headerAt < 0) return []
  const head = rows[headerAt].map(c => String(c ?? '').toLowerCase())
  const col = (re: RegExp) => head.findIndex(h => re.test(h))
  const iDate = col(/fecha/), iDesc = col(/descrip|concepto|detalle/), iValue = col(/valor|monto|importe/)
  const toNumber = (v: unknown) => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/[$\s]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')) || 0)
  const toDate = (v: unknown) => {
    if (v instanceof Date) return v.toISOString()
    const m = String(v ?? '').match(/(\d{1,4})[/-](\d{1,2})[/-](\d{1,4})/)
    if (!m) return ''
    const [a, b, c] = [m[1], m[2], m[3]]
    const [y, mo, d] = a.length === 4 ? [a, b, c] : [c.length === 2 ? `20${c}` : c, b, a]
    return new Date(`${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}T12:00:00-05:00`).toISOString()
  }
  return rows
    .slice(headerAt + 1)
    .map(r => ({ accountId: 'bancolombia', date: toDate(r[iDate]), description: String(r[iDesc] ?? '').trim(), amount: Math.round(toNumber(r[iValue])) }))
    .filter(r => r.date && r.amount)
}
