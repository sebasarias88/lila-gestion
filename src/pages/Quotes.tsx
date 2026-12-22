import { Link, useNavigate, useParams } from '@tanstack/react-router'
import toast from 'react-hot-toast'
import { ExternalLink, FileText, MessageCircle, Pencil, Printer, ShoppingCart } from 'lucide-react'
import { useCustomers, useQuote, useQuotes } from '@/lib/queries'
import { useCart, useSession } from '@/lib/session'
import { dateOnly, daysFromNow, money, priceListName, taxOf } from '@/lib/format'
import type { Quote } from '@/lib/types'
import { Badge, Button, Card, Empty, PageHeader, Skeleton, SkeletonRows } from '@/components/ui'
import { openExternal, printPage } from '@/lib/external'
import { staticData } from '@/lib/backend'
import { fillQuoteMessage } from '@/lib/quoteMessage'

const publicUrl = (q: Quote) => `${window.location.href.split('#')[0]}#/c/${q.id}`

/** The message Diana wrote in Configuración, filled with this quote. The link to see and download it goes at the end. */
export const quoteText = (q: Quote) =>
  `${fillQuoteMessage(staticData.invoicing.quoteMessage, {
    cliente: q.customerName.split(' ')[0] || 'cliente',
    numero: q.number,
    total: money(q.total),
    vigencia: dateOnly(q.validUntil),
    productos: q.lines.map(l => `• ${l.qty} × ${l.name} — ${money(l.unitPrice * l.qty)}`).join('\n'),
    tienda: staticData.invoicing.companyName || 'Lila Store',
  })}\n\n📄 Ver y descargar: ${publicUrl(q)}`

export function QuotesPage() {
  const quotes = useQuotes()
  const customers = useCustomers()
  const cart = useCart()
  const navigate = useNavigate()

  const toSale = (q: Quote) => {
    cart.loadQuote(q.id, q.priceList, q.customerId, q.lines)
    toast.success(`${q.number} cargada en la caja. Revisa y cobra.`)
    navigate({ to: '/caja' })
  }

  /** Opens the quote in the POS to change products, quantities, customer or validity; it keeps its number. */
  const edit = (q: Quote) => {
    if (cart.lines.length && !cart.editingQuote && !window.confirm('Hay una venta en curso en la caja. ¿Reemplazarla por esta cotización para editarla?')) return
    cart.editQuote(q)
    toast.success(`Editando ${q.number}: cambia lo que necesites y toca "Guardar cotización".`)
    navigate({ to: '/caja' })
  }

  const sendWhatsApp = (q: Quote) => {
    const phone = customers.data?.find(c => c.id === q.customerId)?.phone ?? ''
    openExternal(`https://wa.me/${phone ? '57' + phone : ''}?text=${encodeURIComponent(quoteText(q))}`)
  }

  return (
    <>
      <PageHeader title="Cotizaciones" subtitle="Créalas desde la caja con el botón Cotizar. Se pueden editar, se envían por WhatsApp y con un clic pasan a venta, con los mismos precios." />
      <Card>
        {quotes.isLoading ? (
          <SkeletonRows rows={4} />
        ) : !quotes.data?.length ? (
          <Empty icon={<FileText className="size-6" />} title="Sin cotizaciones" text="Agrega productos en la caja y presiona Cotizar." />
        ) : (
          <ul className="divide-y divide-line">
            {quotes.data.map(q => {
              const left = daysFromNow(q.validUntil)
              const status = q.status === 'convertida' ? 'convertida' : left < 0 ? 'vencida' : 'abierta'
              return (
                <li key={q.id} className="flex flex-wrap items-center gap-4 p-4">
                  <div className="grid size-11 place-items-center rounded-2xl bg-lila-50 text-lila-600">
                    <FileText className="size-5" />
                  </div>
                  <div className="min-w-48 flex-1">
                    <div className="font-bold">
                      {q.number} · {q.customerName}
                    </div>
                    <div className="text-sm text-ink-soft">
                      {q.lines.length} productos · lista {priceListName[q.priceList]} · creada {dateOnly(q.createdAt)}
                      {q.updatedAt ? ` · editada ${dateOnly(q.updatedAt)}` : ''}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-extrabold tabular">{money(q.total)}</div>
                    {status === 'abierta' && <Badge tone="lila">Vence en {left} días</Badge>}
                    {status === 'vencida' && <Badge tone="gray">Vencida</Badge>}
                    {status === 'convertida' && <Badge tone="ok">Convertida en venta</Badge>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" icon={<ExternalLink className="size-4" />} onClick={() => navigate({ to: '/c/$quoteId', params: { quoteId: q.id } })}>
                      Ver / PDF
                    </Button>
                    <Button size="sm" variant="secondary" icon={<Pencil className="size-4" />} disabled={status === 'convertida'} onClick={() => edit(q)}>
                      Editar
                    </Button>
                    <Button size="sm" variant="secondary" icon={<MessageCircle className="size-4" />} onClick={() => sendWhatsApp(q)}>
                      WhatsApp
                    </Button>
                    <Button size="sm" icon={<ShoppingCart className="size-4" />} disabled={status === 'convertida'} onClick={() => toSale(q)}>
                      Pasar a venta
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </>
  )
}

/** What the customer sees when they open the WhatsApp link. Printable as PDF. */
export function PublicQuotePage() {
  const { quoteId } = useParams({ strict: false }) as { quoteId: string }
  const quote = useQuote(quoteId)
  const loggedIn = useSession(s => !!s.userId)
  if (quote.isLoading)
    return (
      <div className="mx-auto max-w-2xl space-y-3 p-6">
        <Skeleton className="h-24" />
        <Skeleton className="h-64" />
      </div>
    )
  const q = quote.data
  if (!q) return <div className="p-10 text-center text-ink-soft">Esta cotización no existe o ya no está disponible.</div>
  const tax = q.lines.reduce((a, l) => a + taxOf(l.unitPrice * l.qty, l.taxRate), 0)
  return (
    <div className="min-h-full bg-gradient-to-b from-lila-100 to-bg px-4 py-8 print:bg-white">
      {loggedIn && (
        <div className="mx-auto mb-3 max-w-2xl print:hidden">
          <Link to="/cotizaciones" className="text-sm font-bold text-lila-700 hover:underline">
            ← Volver al sistema (el cliente no ve este enlace)
          </Link>
        </div>
      )}
      <div className="print-quote mx-auto max-w-2xl rounded-3xl bg-white p-6 shadow-xl shadow-lila-600/10 sm:p-10">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-3xl font-black tracking-tight text-lila-700">Lila Store</div>
            <div className="text-sm text-ink-soft">Cosméticos · Armenia y Quimbaya · lilastore.com.co</div>
          </div>
          <div className="text-right">
            <div className="text-xs font-bold uppercase text-ink-soft">Cotización</div>
            <div className="text-xl font-extrabold">{q.number}</div>
            <div className="text-sm text-ink-soft">Válida hasta {dateOnly(q.validUntil)}</div>
          </div>
        </div>
        <div className="mt-6 rounded-2xl bg-lila-50 p-4">
          <div className="text-xs font-bold uppercase text-ink-soft">Para</div>
          <div className="font-bold">{q.customerName}</div>
          <div className="text-sm text-ink-soft">Precios {priceListName[q.priceList].toLowerCase()} · IVA incluido</div>
        </div>
        <table className="mt-6 w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs uppercase text-ink-soft">
              <th className="py-2">Producto</th>
              <th className="py-2 text-center">Cant.</th>
              <th className="py-2 text-right">Precio</th>
              <th className="py-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {q.lines.map(l => (
              <tr key={l.variantId}>
                <td className="py-2 pr-2">{l.name}</td>
                <td className="py-2 text-center tabular">{l.qty}</td>
                <td className="py-2 text-right tabular">{money(l.unitPrice)}</td>
                <td className="py-2 text-right font-bold tabular">{money(l.unitPrice * l.qty)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-4 ml-auto w-64 space-y-1 text-sm">
          <div className="flex justify-between text-ink-soft">
            <span>Subtotal sin IVA</span>
            <span className="tabular">{money(q.total - tax)}</span>
          </div>
          <div className="flex justify-between text-ink-soft">
            <span>IVA</span>
            <span className="tabular">{money(tax)}</span>
          </div>
          <div className="flex justify-between border-t border-line pt-2 text-lg font-black">
            <span>Total</span>
            <span className="tabular">{money(q.total)}</span>
          </div>
        </div>
        <p className="mt-6 text-xs text-ink-soft">Pagos con Addi, Sistecrédito o tarjeta de crédito en compras al por mayor tienen un recargo según el medio de pago.</p>
        <div className="mt-6 flex flex-wrap gap-2 print:hidden">
          <Button icon={<Printer className="size-4" />} onClick={() => printPage()}>
            Descargar PDF
          </Button>
          <Button
            variant="secondary"
            icon={<MessageCircle className="size-4" />}
            onClick={() => openExternal(`https://wa.me/?text=${encodeURIComponent(`Hola Lila Store, quiero confirmar la cotización ${q.number}`)}`)}
          >
            Confirmar por WhatsApp
          </Button>
        </div>
      </div>
    </div>
  )
}
