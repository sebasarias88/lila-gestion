import { useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Banknote, FileText, History, Minus, Pencil, X, PackagePlus, Percent, Plus, ScanBarcode, Search, Trash2, Truck, UserPlus, Vault } from 'lucide-react'
import { api, mode, staticData } from '@/lib/backend'
import { qk, useAction, useCustomers, useProducts } from '@/lib/queries'
import { useCart, useCurrentUser } from '@/lib/session'
import { activePromo, cartTotals, priceCart, variantLabel } from '@/lib/pricing'
import { money, priceListName } from '@/lib/format'
import type { DocType, PriceList, Product, SaleLine } from '@/lib/types'
import { Badge, Button, Card, Input, Modal, MoneyInput, Segmented, Select, Skeleton, cx } from '@/components/ui'
import { CustomerForm } from '@/components/CustomerForm'
import { PinDialog } from '@/components/PinDialog'
import { ScanButton } from '@/components/CameraScanner'
import { Checkout } from './pos/Checkout'
import { RecentSales } from './pos/RecentSales'

export function PosPage() {
  const { user, branch } = useCurrentUser()
  const products = useProducts()
  const customers = useCustomers()
  const cart = useCart()
  const [query, setQuery] = useState('')
  const inv = staticData.invoicing
  const [docType, setDocType] = useState<DocType>(inv.posEnabled ? 'pos' : 'factura')
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [customerOpen, setCustomerOpen] = useState(false)
  const [freightOpen, setFreightOpen] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [recentOpen, setRecentOpen] = useState(false)
  const [quoteOpen, setQuoteOpen] = useState(false)
  const [discountFor, setDiscountFor] = useState<string | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const scanRef = useRef<HTMLInputElement>(null)

  const lines = useMemo(() => priceCart(cart.lines, products.data ?? [], cart.priceList), [cart.lines, products.data, cart.priceList])
  const totals = cartTotals(lines)
  const customer = customers.data?.find(c => c.id === cart.customerId) ?? null

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    const all = (products.data ?? []).filter(p => !p.isService)
    if (!q) return all.slice(0, 12)
    return all.filter(p => `${p.name} ${p.brand} ${p.category} ${p.variants.map(v => v.name + ' ' + v.barcodes.join(' ')).join(' ')}`.toLowerCase().includes(q))
  }, [query, products.data])

  const addVariant = (variantId: string, label: string) => {
    cart.add(variantId)
    setFlash(variantId)
    setTimeout(() => setFlash(null), 600)
    toast.success(label, { duration: 1200, icon: '🛍️' })
  }

  /** Barcode readers type the code and press Enter. */
  const onScan = async (scanned?: string) => {
    const code = (scanned ?? query).trim()
    if (!code) return
    const hit = await api.findByCode(code)
    if (hit) {
      addVariant(hit.variant.id, variantLabel(hit.product, hit.variant.name))
      setQuery('')
      return
    }
    if (results.length === 1 && results[0].variants.length === 1) {
      addVariant(results[0].variants[0].id, results[0].name)
      setQuery('')
      return
    }
    if (/^\d{8,}$/.test(code)) toast.error('Código no registrado. La dueña lo puede asociar a un producto desde Inventario.')
  }

  /** Switching the price list never clears the sale: it reprices every line. */
  const switchList = (next: PriceList) => {
    if (next === cart.priceList) return
    const after = cartTotals(priceCart(cart.lines, products.data ?? [], next)).total
    cart.setPriceList(next)
    if (cart.lines.length) {
      const diff = after - totals.total
      toast(`Precios de ${priceListName[next]} aplicados a ${cart.lines.length} productos · ${diff < 0 ? '−' : '+'}${money(Math.abs(diff))}`, { icon: '✨' })
    }
  }

  const sampleCodes = useMemo(
    () =>
      (products.data ?? [])
        .filter(p => !p.isService)
        .slice(0, 6)
        .map(p => ({ code: p.variants[0].barcodes[0], label: p.name })),
    [products.data],
  )

  if (!user) return null

  return (
    <div className="grid gap-4 xl:h-full xl:grid-cols-[1fr_420px]">
      {/* ── Left: scan + catalog ── */}
      <div className="flex flex-col gap-4 xl:min-h-0">
        <Card className="p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[min(16rem,100%)] flex-1">
              <ScanBarcode className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-lila-500" />
              <input
                ref={scanRef}
                autoFocus
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && onScan()}
                placeholder="Escanea el código de barras o escribe el nombre…"
                className="h-12 w-full rounded-2xl border-2 border-lila-200 bg-white pr-4 pl-11 text-base font-semibold outline-none transition focus:border-lila-500 focus:ring-4 focus:ring-lila-100"
              />
            </div>
            <ScanButton className="h-12" onCode={c => onScan(c)} label="Cámara" />
            <Button variant="secondary" icon={<History className="size-4" />} onClick={() => setRecentOpen(true)}>
              Ventas recientes
            </Button>
            <Button variant="secondary" icon={<Vault className="size-4" />} onClick={() => setDrawerOpen(true)}>
              Abrir cajón
            </Button>
          </div>
          {mode === 'demo' && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-ink-soft">
              <span className="font-bold">Prueba el lector:</span>
              {sampleCodes.map(s => (
                <button
                  key={s.code}
                  onClick={async () => {
                    const hit = await api.findByCode(s.code)
                    if (hit) addVariant(hit.variant.id, variantLabel(hit.product, hit.variant.name))
                    scanRef.current?.focus()
                  }}
                  className="rounded-lg bg-muted px-2 py-1 font-mono hover:bg-lila-100 cursor-pointer"
                  title={s.label}
                >
                  {s.code}
                </button>
              ))}
            </div>
          )}
        </Card>

        <div className="grid auto-rows-min grid-cols-2 gap-3 pb-2 sm:grid-cols-3 xl:min-h-0 xl:flex-1 xl:overflow-auto 2xl:grid-cols-4">
          {products.isLoading && Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-40" />)}
          {results.map(p => (
            <ProductCard key={p.id} product={p} priceList={cart.priceList} branch={branch} flash={flash} onAdd={addVariant} />
          ))}
          {!products.isLoading && results.length === 0 && (
            <div className="col-span-full py-10 text-center text-ink-soft">
              <Search className="mx-auto mb-2 size-6" />
              Ningún producto coincide con “{query}”.
            </div>
          )}
        </div>
      </div>

      {/* ── Right: the sale ── */}
      <Card className="flex min-h-[480px] scroll-mt-3 flex-col overflow-hidden xl:min-h-[560px]">
        <div id="pos-cart" />
        <div className="space-y-3 border-b border-line p-4">
          <div className="flex items-center justify-between gap-2">
            <Segmented<PriceList>
              value={cart.priceList}
              onChange={switchList}
              options={[
                { value: 'detal', label: 'Detal' },
                { value: 'distribuidor', label: 'Distribuidor' },
              ]}
            />
            {cart.quoteId && <Badge tone="lila">Desde cotización</Badge>}
          </div>
          {cart.editingQuote && (
            <div className="flex items-center gap-2 rounded-xl border border-lila-200 bg-lila-50 px-3 py-2 text-sm">
              <Pencil className="size-4 shrink-0 text-lila-600" />
              <span className="flex-1">
                Editando la cotización <b>{cart.editingQuote.number}</b>. Cambia lo que necesites y toca <b>Guardar cotización</b>.
              </span>
              <button
                type="button"
                onClick={() => {
                  cart.clear()
                  toast('Edición cancelada: la cotización quedó como estaba.')
                }}
                className="cursor-pointer rounded-lg p-1 text-ink-soft hover:bg-white hover:text-ink"
                aria-label="Cancelar edición"
                title="Cancelar edición"
              >
                <X className="size-4" />
              </button>
            </div>
          )}
          <div className="flex gap-2">
            <Select
              className="flex-1"
              value={cart.customerId ?? '__cf'}
              onChange={v => cart.setCustomer(v === '__cf' ? null : v)}
              options={[
                { value: '__cf', label: 'Consumidor final', hint: 'Sin datos del cliente' },
                ...(customers.data ?? []).map(c => ({ value: c.id, label: c.name, hint: `${c.docType} ${c.docNumber} · ${c.kind === 'mayorista' ? 'Mayorista' : 'Detal'}` })),
              ]}
            />
            <Button variant="secondary" icon={<UserPlus className="size-4" />} onClick={() => setCustomerOpen(true)} aria-label="Nuevo cliente" />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          {lines.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center p-8 text-center text-ink-soft">
              <ScanBarcode className="mb-3 size-10 text-lila-300" />
              <div className="font-bold text-ink">Escanea el primer producto</div>
              <div className="text-sm">Cambia entre Detal y Distribuidor cuando quieras: la venta no se borra.</div>
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {lines.map(l => (
                <li key={l.variantId} className={cx('flex gap-2 px-3 py-3 transition sm:gap-3 sm:px-4', flash === l.variantId && 'bg-lila-50')}>
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 text-sm font-bold leading-snug">{l.name}</div>
                    <div className="text-xs text-ink-soft tabular">
                      {user?.role === 'owner' && l.variantId !== 'p-fletes-v1' ? (
                        <InlinePrice line={l} />
                      ) : (
                        money(l.unitPrice)
                      )}{' '}
                      c/u {l.taxRate > 0 ? `· IVA ${l.taxRate}%` : '· sin IVA'}
                    </div>
                    {l.note && <div className="text-xs text-lila-700">{l.note}</div>}
                    {l.variantId !== 'p-fletes-v1' && (
                      <div className="mt-0.5 flex flex-wrap gap-x-3">
                        <button onClick={() => setDiscountFor(l.variantId)} className="inline-flex items-center gap-0.5 text-xs font-bold text-ink-soft hover:text-lila-700 cursor-pointer">
                          <Percent className="size-3" /> {l.discountPct ? 'Cambiar descuento' : 'Descuento'}
                        </button>

                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      className="rounded-lg border border-line p-1 hover:bg-muted cursor-pointer"
                      onClick={() => (l.qty > 1 ? cart.setQty(l.variantId, l.qty - 1) : cart.remove(l.variantId))}
                      aria-label="Restar"
                    >
                      <Minus className="size-3.5" />
                    </button>
                    <input
                      value={l.qty}
                      onChange={e => cart.setQty(l.variantId, Number(e.target.value.replace(/\D/g, '')) || 1)}
                      className="w-10 rounded-lg border border-line py-0.5 text-center text-sm font-bold tabular"
                    />
                    <button className="rounded-lg border border-line p-1 hover:bg-muted cursor-pointer" onClick={() => cart.setQty(l.variantId, l.qty + 1)} aria-label="Sumar">
                      <Plus className="size-3.5" />
                    </button>
                  </div>
                  <div className="w-20 shrink-0 text-right sm:w-24">
                    <div className="text-sm font-extrabold tabular">{money(l.unitPrice * l.qty)}</div>
                    <button className="mt-1 text-ink-soft hover:text-bad cursor-pointer" onClick={() => cart.remove(l.variantId)} aria-label="Quitar">
                      <Trash2 className="ml-auto size-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-3 border-t border-line bg-lila-50/40 p-4">
          <button onClick={() => setFreightOpen(true)} className="flex items-center gap-1.5 text-sm font-bold text-lila-700 hover:underline cursor-pointer">
            <Truck className="size-4" /> Agregar fletes / domicilio
          </button>
          <div className="space-y-1 text-sm">
            <div className="flex justify-between text-ink-soft">
              <span>Subtotal sin IVA</span>
              <span className="tabular">{money(totals.base)}</span>
            </div>
            <div className="flex justify-between text-ink-soft">
              <span>IVA (calculado solo)</span>
              <span className="tabular">{money(totals.tax)}</span>
            </div>
            <div className="flex items-end justify-between pt-1">
              <span className="font-bold">Total · {totals.units} und</span>
              <span className="text-3xl font-black tracking-tight tabular">{money(totals.total)}</span>
            </div>
          </div>
          <Segmented<DocType>
            value={docType}
            onChange={setDocType}
            options={[
              ...(inv.posEnabled ? [{ value: 'pos' as const, label: 'Tiquete POS' }] : []),
              { value: 'factura' as const, label: 'Factura electrónica' },
              ...(inv.internalEnabled ? [{ value: 'interna' as const, label: 'Sin doc. electrónico' }] : []),
            ]}
          />
          {docType === 'factura' && !customer && <p className="text-xs text-ink-soft">Sin cliente elegido, la factura sale a consumidor final.</p>}
          {docType === 'interna' && <p className="text-xs text-ink-soft">No se envía a la DIAN. Igual cuenta en la caja, el inventario y los reportes de IVA.</p>}
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <Button variant="secondary" size="lg" icon={<FileText className="size-4" />} disabled={!lines.length} onClick={() => setQuoteOpen(true)}>
              {cart.editingQuote ? 'Guardar cotización' : 'Cotizar'}
            </Button>
            <Button size="lg" icon={<Banknote className="size-5" />} disabled={!lines.length} onClick={() => setCheckoutOpen(true)}>
              Cobrar {lines.length ? money(totals.total) : ''}
            </Button>
          </div>
        </div>
      </Card>

      {/* Phones and tablets: the sale is below the catalog, so its total and Cobrar stay at hand. */}
      {lines.length > 0 && (
        <div className="sticky bottom-0 z-20 -mx-3 -mb-3 flex items-center gap-2 border-t border-line bg-white/95 px-3 py-2.5 shadow-[0_-8px_24px_rgba(42,34,64,0.08)] backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 xl:hidden">
          <button type="button" onClick={() => document.getElementById('pos-cart')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className="min-w-0 flex-1 cursor-pointer text-left">
            <div className="text-xs font-bold text-ink-soft">{totals.units} und · Ver la venta</div>
            <div className="truncate text-xl font-black tabular">{money(totals.total)}</div>
          </button>
          <Button size="lg" icon={<Banknote className="size-5" />} onClick={() => setCheckoutOpen(true)}>
            Cobrar
          </Button>
        </div>
      )}

      <Checkout open={checkoutOpen} onClose={() => setCheckoutOpen(false)} lines={lines} docType={docType} customer={customer} />
      <CustomerForm open={customerOpen} onClose={() => setCustomerOpen(false)} onCreated={c => cart.setCustomer(c.id)} />
      <FreightModal open={freightOpen} onClose={() => setFreightOpen(false)} />
      <DrawerModal open={drawerOpen} onClose={() => setDrawerOpen(false)} />
      {recentOpen && <RecentSales branch={branch} onClose={() => setRecentOpen(false)} />}
      {discountFor && <DiscountModal variantId={discountFor} label={lines.find(l => l.variantId === discountFor)?.name ?? ''} onClose={() => setDiscountFor(null)} />}
      <QuoteModal open={quoteOpen} onClose={() => setQuoteOpen(false)} lines={lines} customerName={customer?.name ?? ''} />
    </div>
  )
}

function ProductCard({
  product,
  priceList,
  branch,
  flash,
  onAdd,
}: {
  product: Product
  priceList: PriceList
  branch: 'armenia' | 'quimbaya'
  flash: string | null
  onAdd: (variantId: string, label: string) => void
}) {
  const other = branch === 'armenia' ? 'quimbaya' : 'armenia'
  const v0 = product.variants[0]
  const list = priceList === 'distribuidor' ? v0.priceWholesale : v0.priceRetail
  const promo = activePromo(v0)
  const price = Math.round(list * (1 - promo / 100))
  return (
    <Card className={cx('flex flex-col p-3 transition', product.variants.some(v => v.id === flash) && 'ring-2 ring-lila-400')}>
      <div className="text-[11px] font-bold uppercase tracking-wide text-lila-600">{product.brand}</div>
      <div className="line-clamp-2 min-h-10 text-sm font-bold leading-tight">{product.name}</div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="text-lg font-black tabular">{money(price)}</span>
        {promo > 0 && (
          <>
            <span className="text-xs text-ink-soft line-through tabular">{money(list)}</span>
            <Badge tone="bad">−{promo}%</Badge>
          </>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {product.variants.map(v => {
          const here = v.stock[branch]
          return (
            <button
              key={v.id}
              onClick={() => onAdd(v.id, variantLabel(product, v.name))}
              title={`${here} aquí · ${v.stock[other]} en la otra sede`}
              className={cx(
                'rounded-lg border px-2 py-1 text-xs font-semibold transition cursor-pointer',
                here > 0 ? 'border-line bg-white hover:border-lila-400 hover:bg-lila-50' : 'border-dashed border-warn/50 bg-warn-soft text-warn',
              )}
            >
              {v.name === 'Única' ? 'Agregar' : v.name}
              <span className="ml-1 text-ink-soft tabular">{here}</span>
            </button>
          )
        })}
      </div>
      {product.variants.every(v => v.stock[branch] === 0) && <div className="mt-1 text-xs text-warn">Sin stock aquí · hay en la otra sede</div>}
    </Card>
  )
}

function FreightModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const cart = useCart()
  const [value, setValue] = useState(4000)
  const [note, setNote] = useState('')
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Fletes y domicilios"
      size="sm"
      footer={
        <Button
          icon={<PackagePlus className="size-4" />}
          disabled={!value}
          onClick={() => {
            cart.add('p-fletes-v1')
            cart.setCustomPrice('p-fletes-v1', value, note || undefined)
            onClose()
          }}
        >
          Agregar a la venta
        </Button>
      }
    >
      <div className="space-y-3">
        <MoneyInput label="Valor" value={value} onChange={setValue} autoFocus />
        <Input label="Observación" placeholder="Ej: domicilio barrio La Castellana" value={note} onChange={e => setNote(e.target.value)} />
      </div>
    </Modal>
  )
}

function DrawerModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, branch } = useCurrentUser()
  const [reason, setReason] = useState('')
  const action = useAction(api.openDrawer, [qk.audit])
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Abrir cajón sin venta"
      size="sm"
      footer={
        <Button
          disabled={reason.trim().length < 4}
          loading={action.isPending}
          onClick={async () => {
            await action.mutateAsync({ branch, userId: user!.id, reason })
            toast('Cajón abierto. Quedó registrado y la dueña recibe la alerta.', { icon: '🔔' })
            setReason('')
            onClose()
          }}
        >
          Abrir cajón
        </Button>
      }
    >
      <p className="mb-3 text-sm text-ink-soft">Cada apertura sin venta queda en auditoría con la hora, la persona y el motivo.</p>
      <Input label="Motivo" placeholder="Ej: cambio de billete" value={reason} onChange={e => setReason(e.target.value)} autoFocus />
    </Modal>
  )
}

function QuoteModal({ open, onClose, lines, customerName }: { open: boolean; onClose: () => void; lines: ReturnType<typeof priceCart>; customerName: string }) {
  const { user } = useCurrentUser()
  const cart = useCart()
  const qc = useQueryClient()
  const editing = cart.editingQuote
  const [name, setName] = useState('')
  const [days, setDays] = useState<'3' | '8' | '15'>('8')
  const create = useAction(api.createQuote, [qk.quotes])
  const update = useAction(api.updateQuote, [qk.quotes])
  // Editing keeps the quote's customer name unless the sale has a different customer chosen.
  const shownName = name || customerName || editing?.customerName || ''
  const save = async () => {
    const input = { customerId: cart.customerId, customerName: shownName, priceList: cart.priceList, lines, validDays: Number(days), userId: user!.id }
    try {
      const q = editing ? await update.mutateAsync({ ...input, id: editing.id }) : await create.mutateAsync(input)
      await qc.invalidateQueries({ queryKey: qk.quotes })
      cart.clear()
      setName('')
      onClose()
      toast.success(editing ? `Cotización ${q.number} actualizada. Puedes volver a enviarla por WhatsApp desde Cotizaciones.` : `Cotización ${q.number} creada. Ya la puedes enviar por WhatsApp desde Cotizaciones.`)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? `Guardar cambios en ${editing.number}` : 'Guardar como cotización'}
      size="sm"
      footer={
        <Button loading={create.isPending || update.isPending} onClick={save}>
          {editing ? 'Guardar cambios' : 'Crear cotización'}
        </Button>
      }
    >
      <div className="space-y-3">
        <Input label="Cliente" placeholder="Nombre del cliente" value={shownName} onChange={e => setName(e.target.value)} />
        <Select
          label={editing ? 'Vigencia (se cuenta desde hoy)' : 'Vigencia'}
          value={days}
          onChange={setDays}
          options={[
            { value: '3', label: '3 días' },
            { value: '8', label: '8 días' },
            { value: '15', label: '15 días' },
          ]}
        />
        <p className="text-sm text-ink-soft">
          {lines.length} productos · lista {priceListName[cart.priceList]} · {money(cartTotals(lines).total)}
        </p>
      </div>
    </Modal>
  )
}

/** Line discount: up to the seller's limit freely; above it, the owner's PIN. */
function DiscountModal({ variantId, label, onClose }: { variantId: string; label: string; onClose: () => void }) {
  const { user, branch } = useCurrentUser()
  const cart = useCart()
  const current = cart.lines.find(l => l.variantId === variantId)?.discountPct ?? 0
  const [pct, setPct] = useState(current)
  const [pin, setPin] = useState(false)
  const limit = user?.maxDiscountPct ?? 0
  const apply = (approvedBy: string | null) => {
    cart.setDiscount(variantId, pct)
    if (pct > 0) void api.logDiscount({ userId: user!.id, branch, product: label, pct, approvedBy })
    toast.success(pct ? `Descuento de ${pct}% aplicado` : 'Descuento quitado')
    onClose()
  }
  return (
    <>
      <Modal
        open
        onClose={onClose}
        title="Descuento"
        size="sm"
        footer={
          <Button onClick={() => (pct > limit ? setPin(true) : apply(null))} disabled={pct < 0 || pct > 90}>
            {pct > limit ? 'Pedir autorización' : 'Aplicar'}
          </Button>
        }
      >
        <div className="mb-3 font-bold">{label}</div>
        <div className="mb-3 flex flex-wrap gap-2">
          {[0, 5, 10, 15, 20, 30].map(n => (
            <button key={n} onClick={() => setPct(n)} className={cx('rounded-xl px-3 py-2 text-sm font-bold cursor-pointer', pct === n ? 'bg-lila-600 text-white' : 'bg-muted hover:bg-lila-100')}>
              {n === 0 ? 'Sin descuento' : `${n}%`}
            </button>
          ))}
        </div>
        <Input label="Otro porcentaje" inputMode="numeric" value={pct || ''} onChange={e => setPct(Math.min(90, Number(e.target.value.replace(/\D/g, '')) || 0))} />
        <p className="mt-2 text-xs text-ink-soft">
          {user?.role === 'owner' ? 'Como dueña puedes dar cualquier descuento.' : `Puedes dar hasta ${limit}% sola. Más que eso necesita el PIN de Diana y queda en auditoría.`}
        </p>
      </Modal>
      <PinDialog
        open={pin}
        onClose={() => setPin(false)}
        action={`Descuento de ${pct}% en ${label}`}
        onApproved={ownerId => {
          setPin(false)
          apply(ownerId)
        }}
      />
    </>
  )
}

/**
 * The owner taps the unit price of a line and types the price she gives this customer (for
 * example $2.000 less): Enter or tapping outside applies it, Esc cancels. Only for this sale.
 */
function InlinePrice({ line }: { line: SaleLine }) {
  const { user, branch } = useCurrentUser()
  const cart = useCart()
  const products = useProducts()
  const [draft, setDraft] = useState<string | null>(null)
  const cartLine = cart.lines.find(l => l.variantId === line.variantId)
  const variant = products.data?.flatMap(p => p.variants).find(v => v.id === line.variantId)
  const listPrice = cart.priceList === 'distribuidor' ? (variant?.priceWholesale ?? 0) : (variant?.priceRetail ?? 0)
  const changed = cartLine?.customPrice !== undefined
  const apply = () => {
    const price = Number((draft ?? '').replace(/\D/g, ''))
    setDraft(null)
    if (!(price > 0) || price === line.unitPrice) return
    cart.setCustomPrice(line.variantId, price, cartLine?.note)
    if (price < listPrice && user) void api.logDiscount({ userId: user.id, branch, product: `${line.name} (precio ${money(listPrice)} → ${money(price)})`, pct: Math.round((1 - price / listPrice) * 100), approvedBy: null })
  }
  if (draft !== null)
    return (
      <input
        autoFocus
        inputMode="numeric"
        value={draft ? Number(draft.replace(/\D/g, '') || 0).toLocaleString('es-CO') : ''}
        onFocus={e => e.target.select()}
        onChange={e => setDraft(e.target.value.replace(/\D/g, ''))}
        onKeyDown={e => {
          if (e.key === 'Enter') apply()
          if (e.key === 'Escape') setDraft(null)
        }}
        onBlur={apply}
        aria-label="Nuevo precio por unidad"
        className="w-24 rounded-md border border-lila-400 bg-white px-1.5 py-0.5 text-xs font-bold text-ink outline-none ring-2 ring-lila-100"
      />
    )
  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        title="Toca para cambiar el precio de esta venta"
        onClick={() => setDraft(String(line.unitPrice))}
        className="inline-flex items-center gap-0.5 rounded-md border border-dashed border-lila-300 px-1 font-bold text-lila-700 hover:bg-lila-50 cursor-pointer"
      >
        {money(line.unitPrice)} <Pencil className="size-3" />
      </button>
      {changed && (
        <button type="button" title={`Volver al precio de lista (${money(listPrice)})`} onClick={() => cart.clearCustomPrice(line.variantId)} className="text-ink-soft hover:text-lila-700 cursor-pointer">
          ↺ {money(listPrice)}
        </button>
      )}
    </span>
  )
}
