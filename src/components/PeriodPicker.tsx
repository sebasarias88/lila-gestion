import { useEffect, useRef, useState } from 'react'
import { CalendarRange, ChevronDown } from 'lucide-react'
import { Button, cx } from '@/components/ui'

/** A period to report on. ISO bounds, `to` exclusive; `from: ''` means since the opening. */
export type DateRange = { from: string; to: string; label: string }
export type PeriodPreset = { key: string; label: string; range: () => DateRange }

export const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
const FAR = '9999-12-31T00:00:00.000Z'

export function monthRange(year: number, month: number, size = 1): DateRange {
  const from = new Date(year, month, 1)
  const to = new Date(year, month + size, 1)
  const last = new Date(year, month + size - 1, 1)
  const label =
    size === 1 ? `${MONTHS[from.getMonth()]} ${from.getFullYear()}` : `${MONTHS[from.getMonth()]} a ${MONTHS[last.getMonth()]} ${last.getFullYear()}`
  return { from: from.toISOString(), to: to.toISOString(), label }
}

export const periods = {
  lastDays(n: number): DateRange {
    const from = new Date()
    from.setDate(from.getDate() - n)
    from.setHours(0, 0, 0, 0)
    return { from: from.toISOString(), to: FAR, label: `Últimos ${n} días` }
  },
  thisMonth(): DateRange {
    const now = new Date()
    return { ...monthRange(now.getFullYear(), now.getMonth()), to: FAR, label: 'Este mes' }
  },
  previousMonth(): DateRange {
    const now = new Date()
    return monthRange(now.getFullYear(), now.getMonth() - 1)
  },
  thisYear(): DateRange {
    const now = new Date()
    return { from: new Date(now.getFullYear(), 0, 1).toISOString(), to: FAR, label: `Año ${now.getFullYear()}` }
  },
  /** Calendar block containing today: bimonthly (Jan–Feb…) or four-monthly (Jan–Apr…) DIAN periods. */
  currentBlock(size: number): DateRange {
    const now = new Date()
    return monthRange(now.getFullYear(), Math.floor(now.getMonth() / size) * size, size)
  },
  previousBlock(size: number): DateRange {
    const now = new Date()
    return monthRange(now.getFullYear(), Math.floor(now.getMonth() / size) * size - size, size)
  },
  all(): DateRange {
    return { from: '', to: FAR, label: 'Desde la apertura' }
  },
}

const ymd = (iso: string) => {
  if (!iso || iso === FAR) return ''
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const fmt = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return `${d} ${MONTHS[m - 1].slice(0, 3).toLowerCase()} ${y}`
}

/**
 * Period chooser shared by Reportes, Impuestos and Contabilidad: quick presets, any of the
 * last 24 months, or a custom range of days, so the accountant can compare any period.
 */
export function PeriodPicker({ value, onChange, presets }: { value: DateRange; onChange: (r: DateRange) => void; presets: PeriodPreset[] }) {
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(ymd(value.from))
  const [to, setTo] = useState('')
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const now = new Date()
  const months = Array.from({ length: 24 }, (_, i) => new Date(now.getFullYear(), now.getMonth() - i, 1))
  const pick = (r: DateRange) => {
    onChange(r)
    setOpen(false)
  }
  const applyCustom = () => {
    if (!from || !to || to < from) return
    const [fy, fm, fd] = from.split('-').map(Number)
    const [ty, tm, td] = to.split('-').map(Number)
    pick({
      from: new Date(fy, fm - 1, fd).toISOString(),
      to: new Date(ty, tm - 1, td + 1).toISOString(),
      label: `${fmt(from)} a ${fmt(to)}`,
    })
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="flex h-10 items-center gap-2 rounded-xl border border-line bg-white px-3 text-sm font-bold transition hover:border-lila-300 cursor-pointer"
      >
        <CalendarRange className="size-4 text-lila-600" />
        <span className="max-w-60 truncate">{value.label}</span>
        <ChevronDown className={cx('size-4 text-ink-soft transition', open && 'rotate-180')} />
      </button>
      {open && (
          <div
            className="pop-in absolute right-0 z-40 mt-1 w-[min(92vw,22rem)] rounded-2xl border border-line bg-white p-3 shadow-xl shadow-lila-600/10"
          >
            <div className="mb-1 text-xs font-bold text-ink-soft">Rápido</div>
            <div className="mb-3 flex flex-wrap gap-1.5">
              {presets.map(p => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => pick(p.range())}
                  className={cx(
                    'rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer',
                    p.range().label === value.label ? 'border-lila-500 bg-lila-50 text-lila-700' : 'border-line hover:bg-lila-50',
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="mb-1 text-xs font-bold text-ink-soft">Un mes</div>
            <div className="mb-3 grid max-h-40 grid-cols-3 gap-1.5 overflow-auto pr-1">
              {months.map(d => {
                const r = monthRange(d.getFullYear(), d.getMonth())
                return (
                  <button
                    key={r.from}
                    type="button"
                    onClick={() => pick(r)}
                    className={cx(
                      'rounded-lg border px-2 py-1.5 text-xs font-semibold cursor-pointer',
                      r.label === value.label ? 'border-lila-500 bg-lila-50 text-lila-700' : 'border-line hover:bg-lila-50',
                    )}
                  >
                    {MONTHS[d.getMonth()].slice(0, 3)} {d.getFullYear()}
                  </button>
                )
              })}
            </div>
            <div className="mb-1 text-xs font-bold text-ink-soft">Rango de fechas</div>
            <div className="flex items-center gap-2">
              <input type="date" value={from} onChange={e => setFrom(e.target.value)} className="h-9 min-w-0 flex-1 rounded-lg border border-line px-2 text-sm" />
              <span className="text-xs text-ink-soft">a</span>
              <input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} className="h-9 min-w-0 flex-1 rounded-lg border border-line px-2 text-sm" />
            </div>
            <Button size="sm" className="mt-2 w-full" disabled={!from || !to || to < from} onClick={applyCustom}>
              Ver este rango
            </Button>
          </div>
        )}
    </div>
  )
}
