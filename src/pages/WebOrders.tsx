import { useState } from 'react'
import toast from 'react-hot-toast'
import { CheckCircle2, Globe, Link2, PackageCheck, ReceiptText, Sparkles, Truck } from 'lucide-react'
import { api, mode } from '@/lib/backend'
import { qk, useAction, useProducts, useWebOrders } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { useOnline } from '@/lib/online'
import { branchName, dateTime, money } from '@/lib/format'
import type { BranchId, WebOrder } from '@/lib/types'
import { Badge, Button, Card, Empty, Modal, PageHeader, Segmented, SkeletonRows } from '@/components/ui'
import { VariantSearch } from '@/components/VariantSearch'

export function WebOrdersPage() {
  const { user, branch, isOwner } = useCurrentUser()
  const online = useOnline()
  const orders = useWebOrders()
  const [shipFrom, setShipFrom] = useState<BranchId>(branch)
  const simulate = useAction(api.simulateWebOrder, [qk.webOrders, qk.audit])
  const confirm = useAction((id: string) => api.confirmWebPayment(id, user!.id), [qk.webOrders, qk.audit])
  const invoice = useAction(api.invoiceWebOrder, [qk.webOrders, qk.sales, qk.products, qk.customers, qk.audit])
  const status = useAction((v: { id: string; status: WebOrder['status'] }) => api.setWebOrderStatus(v.id, v.status, user!.id), [qk.webOrders, qk.audit])

  const pending = (orders.data ?? []).filter(o => o.status === 'nuevo').length
  const [linking, setLinking] = useState<{ order: WebOrder; index: number } | null>(null)

  return (
    <>
      <PageHeader
        title="Pedidos de lilastore.com.co"
        subtitle="Los pedidos de la web llegan aquí solos. Los pagados con Wompi se facturan con un clic y descuentan el inventario de la sede que despacha."
        actions={
          isOwner && mode === 'demo' && (
            <Button
              variant="secondary"
              icon={<Sparkles className="size-4" />}
              loading={simulate.isPending}
              onClick={async () => {
                await simulate.mutateAsync(undefined)
                toast('Llegó un pedido nuevo de la web', { icon: '🛍️' })
              }}
            >
              Demo: simular pedido nuevo
            </Button>
          )
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <span className="text-sm font-bold text-ink-soft">Despachar desde:</span>
        <Segmented<BranchId>
          value={shipFrom}
          onChange={setShipFrom}
          options={[
            { value: 'armenia', label: 'Armenia' },
            { value: 'quimbaya', label: 'Quimbaya' },
          ]}
        />
        {pending > 0 && <Badge tone="lila">{pending} pedidos nuevos</Badge>}
      </div>
      <Card>
        {orders.isLoading ? (
          <SkeletonRows rows={4} />
        ) : !orders.data?.length ? (
          <Empty icon={<Globe className="size-6" />} title="Sin pedidos web" />
        ) : (
          <ul className="divide-y divide-line">
            {orders.data.map(o => (
              <li key={o.id} className="p-4">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-56 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-extrabold">Pedido #{o.number}</span>
                      {o.status === 'nuevo' && <Badge tone="lila">Nuevo</Badge>}
                      {o.status === 'preparando' && <Badge tone="warn">Preparando</Badge>}
                      {o.status === 'despachado' && <Badge tone="ok">Despachado</Badge>}
                      {o.paid ? <Badge tone="ok">Pagado · {o.paymentMethod}</Badge> : <Badge tone="bad">Pago pendiente · {o.paymentMethod}</Badge>}
                      {o.priceList === 'distribuidor' && <Badge tone="lila">Mayorista</Badge>}
                    </div>
                    <div className="mt-1 text-sm">
                      {o.customerName} · {o.city} · {o.phone}
                    </div>
                    {(o.address || o.email || o.delivery) && (
                      <div className="text-xs text-ink-soft">
                        {o.delivery === 'recogida' ? 'Recoge en tienda' : o.address ? `Envío a ${o.address}` : 'Envío'}
                        {o.email && ` · ${o.email}`}
                      </div>
                    )}
                    <div className="text-xs text-ink-soft">
                      {dateTime(o.createdAt)} · {o.wantsInvoice ? `Pidió factura electrónica (doc. ${o.customerDoc})` : 'Tiquete POS (no pidió factura)'}
                      {o.branch && ` · Sale de ${branchName[o.branch]}`}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {o.lines.map((l, i) =>
                        l.variantId ? (
                          <span key={i} className="rounded-lg bg-muted px-2 py-1 text-xs">
                            {l.qty} × {l.name}
                          </span>
                        ) : (
                          <button
                            key={i}
                            type="button"
                            disabled={!!o.saleId}
                            onClick={() => setLinking({ order: o, index: i })}
                            className="flex cursor-pointer items-center gap-1 rounded-lg border border-warn/40 bg-warn-soft px-2 py-1 text-xs font-semibold text-warn"
                            title="Este producto no se encontró por su código: toca para elegirlo en el inventario"
                          >
                            <Link2 className="size-3" /> {l.qty} × {l.name} · enlazar
                          </button>
                        ),
                      )}
                      {o.shipping > 0 && <span className="rounded-lg bg-muted px-2 py-1 text-xs">Envío {money(o.shipping)}</span>}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-extrabold tabular">{money(o.total)}</div>
                  </div>
                  <div className="flex w-full flex-wrap justify-end gap-2">
                    {!o.paid && (
                      <Button size="sm" variant="secondary" icon={<CheckCircle2 className="size-4" />} loading={confirm.isPending && confirm.variables === o.id} onClick={() => confirm.mutate(o.id)}>
                        Confirmar que pagó
                      </Button>
                    )}
                    {o.status === 'nuevo' && (
                      <Button
                        size="sm"
                        icon={<ReceiptText className="size-4" />}
                        disabled={!o.paid || o.lines.some(l => !l.variantId)}
                        loading={invoice.isPending && invoice.variables?.id === o.id}
                        onClick={async () => {
                          const sale = await invoice.mutateAsync({ id: o.id, branch: shipFrom, userId: user!.id, online })
                          toast.success(`${o.wantsInvoice ? 'Factura' : 'Tiquete'} ${sale.number} emitido. Inventario de ${branchName[shipFrom]} actualizado.`)
                        }}
                      >
                        Facturar y preparar
                      </Button>
                    )}
                    {o.status === 'preparando' && (
                      <Button size="sm" variant="success" icon={<Truck className="size-4" />} loading={status.isPending} onClick={() => status.mutate({ id: o.id, status: 'despachado' })}>
                        Marcar despachado
                      </Button>
                    )}
                    {o.status === 'despachado' && (
                      <span className="flex items-center gap-1 text-sm font-semibold text-ok">
                        <PackageCheck className="size-4" /> Listo
                      </span>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="mt-3 text-xs text-ink-soft">
        Cada producto de la web se reconoce por su SKU (el código de barras o referencia del producto aquí). Si alguno sale en amarillo, tócalo para elegirlo en el inventario y el sistema lo recordará
        para los próximos pedidos.
      </p>
      {linking && <LinkLine order={linking.order} index={linking.index} onClose={() => setLinking(null)} />}
    </>
  )
}

/** Picks the inventory product for a web line whose SKU was not found. */
function LinkLine({ order, index, onClose }: { order: WebOrder; index: number; onClose: () => void }) {
  const { user } = useCurrentUser()
  const products = useProducts()
  const line = order.lines[index]
  const sku = /SKU de la web: (.+)$/.exec(line.note ?? '')?.[1]
  const link = useAction((v: { variantId: string }) => api.linkWebOrderLine({ id: order.id, index, variantId: v.variantId, saveSku: !!sku }, user!.id), [qk.webOrders, qk.products, qk.audit])
  return (
    <Modal open onClose={onClose} title={`Enlazar producto del pedido #${order.number}`} size="md">
      <p className="mb-3 text-sm">
        En la web: <b>{line.name}</b> ({line.qty} × {money(line.unitPrice)}){sku ? ` · SKU ${sku}` : ' · sin SKU'}
      </p>
      {sku && <p className="mb-3 text-xs text-ink-soft">El SKU {sku} quedará guardado como código de este producto, así el próximo pedido se reconoce solo.</p>}
      {products.isLoading ? (
        <SkeletonRows rows={3} />
      ) : (
        <VariantSearch
          products={products.data ?? []}
          autoFocus
          placeholder="Busca el producto por nombre o escanéalo…"
          onPick={async p => {
            try {
              await link.mutateAsync({ variantId: p.variant.id })
              toast.success('Producto enlazado')
              onClose()
            } catch (e) {
              toast.error((e as Error).message)
            }
          }}
        />
      )}
    </Modal>
  )
}
