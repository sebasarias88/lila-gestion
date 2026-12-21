import { useMemo } from 'react'
import { Link } from '@tanstack/react-router'
import { AlertOctagon, CalendarClock, CalendarX2, Landmark, ShieldAlert, TrendingUp } from 'lucide-react'
import { useAudit, useExpenses, useProducts, usePurchases, useReceivables, useSales } from '@/lib/queries'
import { daysFromNow, money } from '@/lib/format'
import { variantLabel } from '@/lib/pricing'
import type { Sale } from '@/lib/types'
import { Badge, Card, PageHeader, Skeleton, Stat } from '@/components/ui'
import { useTransfers } from '@/features/transfers/TransferChecks'

/** Local calendar day (YYYY-MM-DD), so evening sales don't jump to tomorrow in UTC. */
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA')
const net = (s: Sale) => s.subtotal - s.creditNotes.reduce((a, c) => a + c.amount, 0)

export function DashboardPage() {
  const sales = useSales()
  const purchases = usePurchases()
  const expenses = useExpenses()
  const receivables = useReceivables()
  const products = useProducts()
  const audit = useAudit()

  const data = useMemo(() => {
    const all = (sales.data ?? []).filter(s => s.status !== 'anulada')
    const today = dayKey(new Date().toISOString())
    const todaySales = all.filter(s => dayKey(s.createdAt) === today)
    const revenue = all.reduce((a, s) => a + net(s), 0)
    const tax = all.reduce((a, s) => a + s.tax, 0)
    const cost = all.reduce((a, s) => a + s.cost, 0)
    const gross = revenue - tax - cost
    const exp = (expenses.data ?? []).reduce((a, e) => a + e.amount - e.tax, 0)
    const taxDeductible = (purchases.data ?? []).reduce((a, p) => a + p.tax, 0) + (expenses.data ?? []).reduce((a, e) => a + e.tax, 0)

    const days: { key: string; label: string; armenia: number; quimbaya: number }[] = []
    for (let i = 13; i >= 0; i--) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      const key = dayKey(d.toISOString())
      days.push({ key, label: d.toLocaleDateString('es-CO', { day: 'numeric', month: 'short' }), armenia: 0, quimbaya: 0 })
    }
    for (const s of all) {
      const day = days.find(d => d.key === dayKey(s.createdAt))
      if (day) day[s.branch] += net(s)
    }

    const units = new Map<string, { name: string; units: number; revenue: number }>()
    for (const s of all)
      for (const l of s.lines) {
        if (l.variantId === 'p-fletes-v1') continue
        const cur = units.get(l.variantId) ?? { name: l.name, units: 0, revenue: 0 }
        cur.units += l.qty
        cur.revenue += l.unitPrice * l.qty
        units.set(l.variantId, cur)
      }
    const top = [...units.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 6)

    const expiring = (products.data ?? []).flatMap(p =>
      p.variants.flatMap(v => v.lots.filter(l => daysFromNow(l.expiresAt) <= 45).map(l => ({ name: variantLabel(p, v.name), days: daysFromNow(l.expiresAt), qty: l.qty }))),
    )
    expiring.sort((a, b) => a.days - b.days)

    return {
      todayTotal: todaySales.reduce((a, s) => a + net(s), 0),
      todayCount: todaySales.length,
      revenue,
      gross,
      exp,
      netProfit: gross - exp,
      tax,
      taxDeductible,
      days,
      top,
      expiring,
      byBranch: { armenia: all.filter(s => s.branch === 'armenia').reduce((a, s) => a + net(s), 0), quimbaya: all.filter(s => s.branch === 'quimbaya').reduce((a, s) => a + net(s), 0) },
    }
  }, [sales.data, purchases.data, expenses.data, products.data])

  const loading = sales.isLoading || purchases.isLoading || expenses.isLoading
  const upcoming = (receivables.data ?? []).filter(r => r.status === 'pendiente' && daysFromNow(r.dueDate) <= 10)
  const alerts = (audit.data ?? []).filter(a => a.severity !== 'info').slice(0, 5)
  const transfers = useTransfers()
  const toCheck = transfers.pending.reduce((a, i) => a + i.amount, 0)

  if (loading)
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-full max-w-72" />
        <div className="grid gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-72" />
      </div>
    )

  return (
    <>
      <PageHeader title="Hola, Diana 💜" subtitle="Así va el negocio en las dos sedes, últimos 14 días." />
      {transfers.pending.length > 0 && (
        <Link to="/bancos" className="mb-4 flex items-center gap-3 rounded-2xl border border-warn/30 bg-warn-soft p-3 text-sm hover:brightness-95">
          <ShieldAlert className="size-5 shrink-0 text-warn" />
          <span className="flex-1">
            <b>{transfers.pending.length} transferencias por verificar</b> por <b className="tabular">{money(toCheck)}</b>. Revisa en el banco que sí entraron.
          </span>
          <span className="font-bold text-lila-700">Verificar →</span>
        </Link>
      )}
      <div className="stat-grid grid grid-cols-2 gap-2 sm:gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Vendido hoy" value={money(data.todayTotal)} hint={`${data.todayCount} ventas en las dos sedes`} />
        <Stat label="Ventas 14 días" value={money(data.revenue)} hint={`Armenia ${money(data.byBranch.armenia)} · Quimbaya ${money(data.byBranch.quimbaya)}`} />
        <Stat label="Ganancia bruta" value={money(data.gross)} hint="Ventas sin IVA menos el costo de lo vendido" tone="ok" />
        <Stat label="Ganancia neta" value={money(data.netProfit)} hint={`Después de ${money(data.exp)} en gastos`} tone={data.netProfit >= 0 ? 'ok' : 'bad'} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_360px]">
        <Card className="p-5">
          <div className="mb-1 flex items-center gap-2 font-extrabold">
            <TrendingUp className="size-5 text-lila-600" /> Ventas por día y sede
          </div>
          <SalesChart days={data.days} />
        </Card>
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2 font-extrabold">
            <Landmark className="size-5 text-lila-600" /> IVA del periodo
          </div>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span>IVA generado en ventas</span>
              <span className="font-bold tabular">{money(data.tax)}</span>
            </div>
            <div className="flex justify-between text-ok">
              <span>IVA descontable (compras y comisiones)</span>
              <span className="font-bold tabular">−{money(data.taxDeductible)}</span>
            </div>
            <div className="flex justify-between border-t border-line pt-2 text-base font-black">
              <span>IVA a pagar estimado</span>
              <span className="tabular">{money(data.tax - data.taxDeductible)}</span>
            </div>
          </div>
          <p className="mt-3 rounded-xl bg-lila-50 p-3 text-xs text-ink-soft">Cada compra que ingresas con factura electrónica del proveedor baja este valor. La contadora ve el mismo número.</p>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="p-5">
          <div className="mb-3 font-extrabold">Lo más vendido</div>
          <ol className="space-y-2 text-sm">
            {data.top.map((t, i) => (
              <li key={t.name} className="flex items-center gap-2">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-lila-100 text-xs font-black text-lila-700">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate">{t.name}</span>
                <span className="text-xs text-ink-soft">{t.units} und</span>
                <span className="font-bold tabular">{money(t.revenue)}</span>
              </li>
            ))}
          </ol>
        </Card>
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between font-extrabold">
            <span className="flex items-center gap-2">
              <CalendarClock className="size-5 text-lila-600" /> Te consignan pronto
            </span>
            <Link to="/por-cobrar" className="text-xs font-bold text-lila-600 hover:underline">
              Ver todo
            </Link>
          </div>
          <ul className="space-y-2 text-sm">
            {upcoming.slice(0, 6).map(r => (
              <li key={r.id} className="flex items-center justify-between gap-2">
                <span>
                  {r.methodId === 'addi' ? 'Addi' : 'Sistecrédito'} · {r.saleNumber}
                </span>
                <span className="flex items-center gap-2">
                  <span className="font-bold tabular">{money(r.net)}</span>
                  {daysFromNow(r.dueDate) < 0 ? <Badge tone="bad">Atrasado</Badge> : <Badge tone="ok">{daysFromNow(r.dueDate)} d</Badge>}
                </span>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2 font-extrabold">
            <CalendarX2 className="size-5 text-bad" /> Por vencer: ponlos en promoción
          </div>
          <ul className="space-y-2 text-sm">
            {data.expiring.slice(0, 6).map(e => (
              <li key={e.name} className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate">{e.name}</span>
                <Badge tone={e.days <= 20 ? 'bad' : 'warn'}>
                  {e.days} días · {e.qty} und
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card className="mt-4 p-5">
        <div className="mb-3 flex items-center justify-between font-extrabold">
          <span className="flex items-center gap-2">
            <AlertOctagon className="size-5 text-bad" /> Alertas recientes
          </span>
          <Link to="/auditoria" className="text-xs font-bold text-lila-600 hover:underline">
            Ver auditoría
          </Link>
        </div>
        <ul className="divide-y divide-line text-sm">
          {alerts.map(a => (
            <li key={a.id} className="flex justify-between gap-3 py-2">
              <span>
                <b>{a.action}</b> · {a.detail}
              </span>
              <Badge tone={a.severity === 'critical' ? 'bad' : 'warn'}>{new Date(a.at).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })}</Badge>
            </li>
          ))}
        </ul>
      </Card>
    </>
  )
}

/** Grouped bars per day: Armenia and Quimbaya side by side. */
function SalesChart({ days }: { days: { key: string; label: string; armenia: number; quimbaya: number }[] }) {
  const W = 720
  const H = 240
  const pad = { l: 56, r: 8, t: 16, b: 28 }
  const max = Math.max(1, ...days.flatMap(d => [d.armenia, d.quimbaya]))
  // Nice round steps (1, 2, 2.5 or 5 × 10ⁿ) so the axis reads 0, 1 M, 2 M…
  const raw = max / 4
  const mag = Math.pow(10, Math.floor(Math.log10(raw)))
  const step = ([1, 2, 2.5, 5, 10].find(m => m * mag >= raw) ?? 10) * mag
  const top = Math.ceil(max / step) * step
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step)
  const bw = (W - pad.l - pad.r) / days.length
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / top)
  const short = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1).replace('.0', '')} M` : `${Math.round(v / 1e3)} mil`)
  return (
    <div>
      <div className="mb-2 flex gap-4 text-xs font-bold">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-lila-600" /> Armenia
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-rosa" /> Quimbaya
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Ventas por día y sede">
        {ticks.map(t => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#ece4f8" />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#6b6080">
              {short(t)}
            </text>
          </g>
        ))}
        {days.map((d, i) => {
          const x = pad.l + i * bw
          const w = (bw - 8) / 2
          return (
            <g key={d.key}>
              <rect x={x + 4} y={y(d.armenia)} width={w} height={H - pad.b - y(d.armenia)} rx="3" fill="#6e4fa8">
                <title>{`Armenia ${d.label}: ${money(d.armenia)}`}</title>
              </rect>
              <rect x={x + 4 + w} y={y(d.quimbaya)} width={w} height={H - pad.b - y(d.quimbaya)} rx="3" fill="#e8a0c8">
                <title>{`Quimbaya ${d.label}: ${money(d.quimbaya)}`}</title>
              </rect>
              {i % 2 === 1 && (
                <text x={x + bw / 2} y={H - 8} textAnchor="middle" fontSize="11" fill="#6b6080">
                  {d.label}
                </text>
              )}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
