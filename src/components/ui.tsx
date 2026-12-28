import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { Check, ChevronDown, Loader2, X } from 'lucide-react'

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success'

export function Button({
  variant = 'primary',
  size = 'md',
  loading,
  icon,
  className,
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; loading?: boolean; icon?: ReactNode }) {
  const styles: Record<Variant, string> = {
    primary: 'bg-lila-600 text-white hover:bg-lila-700 shadow-sm shadow-lila-600/20',
    secondary: 'bg-white text-ink border border-line hover:border-lila-300 hover:bg-lila-50',
    ghost: 'text-ink-soft hover:bg-lila-50 hover:text-ink',
    danger: 'bg-bad text-white hover:brightness-95',
    success: 'bg-ok text-white hover:brightness-95',
  }
  const sizes = { sm: 'h-8 px-3 text-sm gap-1.5', md: 'h-10 px-4 text-sm gap-2', lg: 'h-12 px-5 text-base gap-2' }
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center whitespace-nowrap rounded-xl font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer',
        styles[variant],
        sizes[size],
        className,
      )}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  )
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('min-w-0 rounded-2xl border border-line bg-surface', className)}>{children}</div>
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('skeleton', className)} />
}

export function SkeletonRows({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-2 p-4">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  )
}

type Tone = 'lila' | 'ok' | 'warn' | 'bad' | 'gray'
export function Badge({ tone = 'gray', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  const tones: Record<Tone, string> = {
    lila: 'bg-lila-100 text-lila-700',
    ok: 'bg-ok-soft text-ok',
    warn: 'bg-warn-soft text-warn',
    bad: 'bg-bad-soft text-bad',
    gray: 'bg-muted text-ink-soft',
  }
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap', tones[tone], className)}>{children}</span>
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0 max-w-full">
        <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-ink-soft">{subtitle}</p>}
      </div>
      {actions && <div className="flex max-w-full min-w-0 flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

export function Input({ label, hint, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: string }) {
  return (
    <label className="block">
      {label && <span className="mb-1 block text-xs font-bold text-ink-soft">{label}</span>}
      <input {...rest} className={cx('h-10 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none transition focus:border-lila-400 focus:ring-4 focus:ring-lila-100', className)} />
      {hint && <span className="mt-1 block text-xs text-ink-soft">{hint}</span>}
    </label>
  )
}

/** COP input that shows thousands separators while typing. */
export function MoneyInput({ label, value, onChange, autoFocus, hint }: { label?: string; value: number; onChange: (n: number) => void; autoFocus?: boolean; hint?: string }) {
  return (
    <Input
      label={label}
      hint={hint}
      autoFocus={autoFocus}
      inputMode="numeric"
      value={value ? value.toLocaleString('es-CO') : ''}
      placeholder="$ 0"
      onChange={e => onChange(Number(e.target.value.replace(/\D/g, '')) || 0)}
      className="tabular text-right font-bold"
    />
  )
}

export type Option<T extends string> = { value: T; label: string; hint?: string }

/** Custom dropdown (no native select). */
export function Select<T extends string>({
  value,
  options,
  onChange,
  label,
  placeholder = 'Seleccionar',
  className,
}: {
  value: T | null
  options: Option<T>[]
  onChange: (v: T) => void
  label?: string
  placeholder?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  // Long lists (brands, suppliers, products) get a search box on top.
  const searchable = options.length > 10
  const term = search.trim().toLowerCase()
  const shown = term ? options.filter(o => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(term)) : options
  useEffect(() => {
    if (!open) setSearch('')
  }, [open])
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])
  const current = options.find(o => o.value === value)
  return (
    <div ref={ref} className={cx('relative', className)}>
      {label && <span className="mb-1 block text-xs font-bold text-ink-soft">{label}</span>}
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-line bg-white px-3 text-left text-sm transition hover:border-lila-300 cursor-pointer"
      >
        <span className={cx('truncate', !current && 'text-ink-soft')}>{current?.label ?? placeholder}</span>
        <ChevronDown className={cx('size-4 shrink-0 text-ink-soft transition', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="absolute z-30 mt-1 max-h-72 w-full min-w-56 overflow-auto rounded-xl border border-line bg-white p-1 shadow-xl shadow-lila-600/10">
          {searchable && (
            <input
              autoFocus
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar…"
              className="sticky top-0 mb-1 h-9 w-full rounded-lg border border-line bg-white px-3 text-sm outline-none focus:border-lila-400"
            />
          )}
          {searchable && !shown.length && <div className="px-3 py-2 text-sm text-ink-soft">Sin resultados</div>}
          {shown.map(o => (
            <button
              type="button"
              key={o.value}
              onClick={() => {
                onChange(o.value)
                setOpen(false)
              }}
              className={cx('flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-lila-50 cursor-pointer', o.value === value && 'bg-lila-50')}
            >
              <Check className={cx('mt-0.5 size-4 shrink-0 text-lila-600', o.value !== value && 'invisible')} />
              <span>
                <span className="block font-semibold">{o.label}</span>
                {o.hint && <span className="block text-xs text-ink-soft">{o.hint}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = 'md',
  className,
}: {
  value: T
  options: Option<T>[]
  onChange: (v: T) => void
  size?: 'sm' | 'md'
  className?: string
}) {
  return (
    <div className={cx('no-scrollbar inline-flex max-w-full overflow-x-auto rounded-xl bg-muted p-1', className)}>
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cx(
            'shrink-0 whitespace-nowrap rounded-lg font-bold transition cursor-pointer',
            size === 'sm' ? 'px-2.5 py-1 text-xs sm:px-3 sm:py-1.5 sm:text-sm' : 'px-3 py-1.5 text-sm',
            o.value === value ? 'bg-white text-lila-700 shadow-sm' : 'text-ink-soft hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'md',
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    if (open) document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  const widths = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={onClose}>
      <div onMouseDown={e => e.stopPropagation()} className={cx('flex max-h-[92vh] w-full flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl', widths[size])}>
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="text-lg font-extrabold">{title}</h2>
          <button onClick={onClose} className="rounded-lg p-1 text-ink-soft hover:bg-muted cursor-pointer" aria-label="Cerrar">
            <X className="size-5" />
          </button>
        </div>
        <div className="overflow-auto p-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-4">{footer}</div>}
      </div>
    </div>
  )
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'ok' | 'bad' | 'warn' }) {
  return (
    <Card className="min-w-0 p-3 sm:p-4">
      <div className="text-[11px] font-bold uppercase tracking-wide text-ink-soft sm:text-xs">{label}</div>
      <div className={cx('mt-1 text-xl font-extrabold tabular break-words sm:text-2xl', tone === 'ok' && 'text-ok', tone === 'bad' && 'text-bad', tone === 'warn' && 'text-warn')}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-ink-soft">{hint}</div>}
    </Card>
  )
}

export function Empty({ icon, title, text }: { icon: ReactNode; title: string; text?: string }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-3 rounded-2xl bg-lila-50 p-3 text-lila-500">{icon}</div>
      <div className="font-bold">{title}</div>
      {text && <div className="mt-1 max-w-sm text-sm text-ink-soft">{text}</div>}
    </div>
  )
}

/**
 * Data table. On phones it turns into a list of cards by default (each cell shows its column name);
 * use mobile="scroll" for tables that read better scrolling sideways.
 */
export function Table({ head, children, mobile = 'cards' }: { head: ReactNode[]; children: ReactNode; mobile?: 'cards' | 'scroll' }) {
  const ref = useRef<HTMLTableElement>(null)
  // Label every cell with its column name (for the phone layout) and keep short values
  // (dates, amounts, codes) on one line so they never break into a tall column.
  useLayoutEffect(() => {
    const table = ref.current
    if (!table) return
    const heads = [...table.querySelectorAll('thead th')]
    const labels = heads.map(th => th.textContent?.trim() ?? '')
    // A column whose cells are right-aligned (amounts) gets a right-aligned title too.
    const first = table.querySelector('tbody tr')
    heads.forEach((th, i) => {
      const td = first?.children[i]
      th.classList.toggle('text-right', !!td?.classList.contains('text-right'))
    })
    table.querySelectorAll('tbody tr').forEach(tr => {
      let col = 0
      for (const td of tr.children) {
        const label = labels[col] ?? ''
        if (td.getAttribute('data-label') !== label) td.setAttribute('data-label', label)
        const short = (td.textContent ?? '').trim().length <= 26
        td.classList.toggle('cell-short', short)
        col += (td as HTMLTableCellElement).colSpan || 1
      }
    })
  })
  return (
    <div className={cx('data-table overflow-x-auto', mobile === 'cards' && 'cards')}>
      <table ref={ref} className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-soft">
            {head.map((h, i) => (
              <th key={i} className="px-4 py-3 font-bold whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  )
}

export { cx }

/** Side panel that slides from the right (full screen on phones). */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: string
  children: ReactNode
  footer?: ReactNode
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    if (open) document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-ink/30 backdrop-blur-[1px]" onMouseDown={onClose}>
      <div onMouseDown={e => e.stopPropagation()} className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2 className="text-lg font-extrabold">{title}</h2>
            {description && <p className="text-sm text-ink-soft">{description}</p>}
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-ink-soft hover:bg-muted cursor-pointer" aria-label="Cerrar">
            <X className="size-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-5">{children}</div>
        {footer && <div className="border-t border-line p-4">{footer}</div>}
      </div>
    </div>
  )
}
