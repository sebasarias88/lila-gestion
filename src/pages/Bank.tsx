import { useMemo } from 'react'
import toast from 'react-hot-toast'
import { CheckCircle2, Landmark, Link2, Upload } from 'lucide-react'
import { api, staticData } from '@/lib/backend'
import { qk, useAction, useBankLines, useExpenses, useReceivables, useSales } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { dateOnly, money } from '@/lib/format'
import { Badge, Button, Card, PageHeader, SkeletonRows, Stat, Table } from '@/components/ui'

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
      <PageHeader
        title="Bancos y conciliación"
        subtitle="Sube el extracto de Bancolombia: el sistema encuentra a qué venta, consignación o gasto corresponde cada movimiento."
        actions={
          <Button
            variant="secondary"
            icon={<Upload className="size-4" />}
            onClick={() => toast('En el sistema real subes el extracto en Excel o PDF de Bancolombia. Aquí ya hay uno de ejemplo cargado.', { icon: '🏦' })}
          >
            Subir extracto
          </Button>
        }
      />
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
