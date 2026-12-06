import { useMemo, useState, type ReactNode } from 'react'
import toast from 'react-hot-toast'
import { ScanBarcode } from 'lucide-react'
import { api } from '@/lib/backend'
import { variantLabel } from '@/lib/pricing'
import type { Product, Variant } from '@/lib/types'
import { ScanButton } from './CameraScanner'

export type Picked = { product: Product; variant: Variant }

/**
 * Find a product by name, by barcode reader (types the code + Enter) or with the phone camera.
 */
export function VariantSearch({
  products,
  onPick,
  placeholder = 'Escanea el código o busca por nombre…',
  right,
  includeServices = false,
  autoFocus,
}: {
  products: Product[]
  onPick: (p: Picked) => void
  placeholder?: string
  right?: (p: Picked) => ReactNode
  includeServices?: boolean
  autoFocus?: boolean
}) {
  const [q, setQ] = useState('')
  const matches = useMemo(() => {
    const term = q.trim().toLowerCase()
    if (term.length < 2) return []
    return products
      .filter(p => includeServices || !p.isService)
      .flatMap(p => p.variants.map(v => ({ product: p, variant: v })))
      .filter(({ product: p, variant: v }) => `${p.name} ${p.brand} ${v.name} ${v.barcodes.join(' ')}`.toLowerCase().includes(term))
      .slice(0, 8)
  }, [q, products, includeServices])

  const pick = (p: Picked) => {
    onPick(p)
    setQ('')
  }
  const byCode = async (code: string) => {
    const hit = await api.findByCode(code)
    if (hit) pick(hit)
    else toast.error(`El código ${code} no está registrado en ningún producto`)
  }

  return (
    <div>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <ScanBarcode className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-lila-500" />
          <input
            autoFocus={autoFocus}
            value={q}
            onChange={e => setQ(e.target.value)}
            onKeyDown={async e => {
              if (e.key !== 'Enter' || !q.trim()) return
              e.preventDefault()
              const hit = await api.findByCode(q.trim())
              if (hit) pick(hit)
              else if (matches.length === 1) pick(matches[0])
              else if (/^\d{8,}$/.test(q.trim())) toast.error('Código no registrado')
            }}
            placeholder={placeholder}
            className="h-11 w-full rounded-xl border-2 border-lila-200 pr-3 pl-11 font-semibold outline-none focus:border-lila-500"
          />
        </div>
        <ScanButton onCode={byCode} className="h-11" />
      </div>
      {matches.length > 0 && (
        <div className="mt-2 max-h-64 overflow-auto rounded-xl border border-line">
          {matches.map(m => (
            <button key={m.variant.id} type="button" onClick={() => pick(m)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-lila-50 cursor-pointer">
              <span className="font-semibold">{variantLabel(m.product, m.variant.name)}</span>
              <span className="shrink-0 text-xs text-ink-soft">{right?.(m)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
