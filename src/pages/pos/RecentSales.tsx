import { useEffect, useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Printer } from 'lucide-react'
import { useCustomers, useSales } from '@/lib/queries'
import { dateTime, money } from '@/lib/format'
import { printPage } from '@/lib/external'
import type { BranchId, Sale } from '@/lib/types'
import { Ticket } from '@/components/Ticket'
import { Badge, Modal, SkeletonRows } from '@/components/ui'

const docName = (s: Sale) => (s.docType === 'pos' ? 'POS' : s.docType === 'interna' ? 'Sin doc.' : 'Factura')

/**
 * The last sales of this branch, right from the register, each with its printer button: when a
 * customer who didn't want the receipt comes back for it, it prints again in one click.
 */
export function RecentSales({ branch, onClose }: { branch: BranchId; onClose: () => void }) {
  const sales = useSales()
  const customers = useCustomers()
  const [printing, setPrinting] = useState<Sale | null>(null)
  const rows = useMemo(
    () =>
      (sales.data ?? [])
        .filter(s => s.branch === branch)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 30),
    [sales.data, branch],
  )

  // Render the ticket, then print it once it is on the page.
  useEffect(() => {
    if (!printing) return
    const done = () => setPrinting(null)
    window.addEventListener('afterprint', done, { once: true })
    const id = requestAnimationFrame(() => printPage())
    return () => {
      cancelAnimationFrame(id)
      window.removeEventListener('afterprint', done)
    }
  }, [printing])

  return (
    <Modal open onClose={onClose} title="Ventas recientes" size="lg">
      {sales.isLoading ? (
        <SkeletonRows rows={6} />
      ) : !rows.length ? (
        <p className="py-6 text-center text-sm text-ink-soft">Todavía no hay ventas en esta sede.</p>
      ) : (
        <div className="divide-y divide-line">
          {rows.map(s => (
            <div key={s.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="font-bold">
                  {docName(s)} {s.dianNumber ?? s.number}
                </div>
                <div className="truncate text-xs text-ink-soft">
                  {dateTime(s.createdAt)} · {customers.data?.find(c => c.id === s.customerId)?.name ?? 'Consumidor final'}
                </div>
              </div>
              <div className="text-right font-extrabold tabular">{money(s.total)}</div>
              <div className="hidden w-28 sm:block">
                {s.status === 'anulada' ? (
                  <Badge tone="bad">Anulada</Badge>
                ) : s.dianStatus === 'no_aplica' ? (
                  <Badge tone="gray">No electrónica</Badge>
                ) : s.dianStatus === 'aceptada' ? (
                  <Badge tone="ok">Aceptada</Badge>
                ) : (
                  <Badge tone="warn">Pendiente</Badge>
                )}
              </div>
              <button
                type="button"
                aria-label={`Imprimir ${s.dianNumber ?? s.number}`}
                title="Imprimir"
                onClick={() => setPrinting(s)}
                className="rounded-xl border border-line p-2.5 text-lila-700 hover:border-lila-300 hover:bg-lila-50 cursor-pointer"
              >
                <Printer className="size-5" />
              </button>
            </div>
          ))}
        </div>
      )}
      <Link to="/ventas" onClick={onClose} className="mt-4 flex items-center justify-end gap-1 text-sm font-bold text-lila-600 hover:underline">
        Ir al historial de ventas <ArrowRight className="size-4" />
      </Link>
      {printing && (
        <div className="pointer-events-none fixed inset-0 -z-10 opacity-0 print:z-50 print:opacity-100" aria-hidden>
          <Ticket sale={printing} customer={customers.data?.find(c => c.id === printing.customerId)} />
        </div>
      )}
    </Modal>
  )
}
