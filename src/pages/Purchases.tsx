import { useMemo, useRef, useState } from 'react'
import { QtyInput } from '@/components/QtyInput'
import toast from 'react-hot-toast'
import { FileCode2, FileUp, PackagePlus, Plus, Trash2, Truck, UserPlus } from 'lucide-react'
import { api, mode } from '@/lib/backend'
import { qk, moneyKeys, useAction, useProducts, usePurchases, useSuppliers } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { baseOf, branchName, dateOnly, daysFromNow, money } from '@/lib/format'
import { variantLabel } from '@/lib/pricing'
import type { BranchId, Product, PurchaseLine, Supplier } from '@/lib/types'
import { Badge, Button, Card, Empty, Input, Modal, MoneyInput, PageHeader, Segmented, Select, SkeletonRows, Stat, Table } from '@/components/ui'
import { VariantSearch } from '@/components/VariantSearch'
import { accountName, accountOptions, owedOf, SupplierModal, useSupplierBalances } from './Suppliers'
import { PurchaseDetail } from '@/features/purchases/PurchaseDetail'

type Parsed = { supplier: string; supplierNit: string; invoiceNumber: string; lines: (PurchaseLine & { code: string; matched: boolean })[] }

/**
 * Reads a DIAN electronic invoice (UBL 2.1 XML). Suppliers send it by email
 * with every invoice, so purchases never need to be typed by hand.
 */
function parseUbl(xml: string, products: Product[]): Parsed {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const byTag = (el: Element | Document, tag: string) => el.getElementsByTagNameNS('*', tag)
  const text = (el: Element | Document, tag: string) => byTag(el, tag)[0]?.textContent?.trim() ?? ''
  const party = byTag(doc, 'AccountingSupplierParty')[0]
  const lines = Array.from(byTag(doc, 'InvoiceLine')).map(line => {
    const code = text(line, 'StandardItemIdentification') || text(line, 'SellersItemIdentification')
    const qty = Number(text(line, 'InvoicedQuantity'))
    const unitCost = Number(text(line, 'PriceAmount'))
    const taxRate = Number(text(line, 'Percent') || 19)
    let match: { p: Product; v: Product['variants'][number] } | null = null
    for (const p of products) for (const v of p.variants) if (v.barcodes.includes(code)) match = { p, v }
    return {
      code,
      matched: !!match,
      variantId: match?.v.id ?? '',
      name: match ? variantLabel(match.p, match.v.name) : text(line, 'Description'),
      qty,
      unitCost,
      taxRate,
    }
  })
  return {
    supplier: party ? text(party, 'RegistrationName') : 'Proveedor',
    supplierNit: party ? text(party, 'CompanyID') : '',
    invoiceNumber: text(doc, 'ID'),
    lines,
  }
}

function sampleXml(products: Product[]) {
  const pick = products.filter(p => !p.isService).slice(0, 4)
  const lines = pick
    .map(
      (p, i) => `
  <cac:InvoiceLine>
    <cbc:ID>${i + 1}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="94">${12 + i * 6}</cbc:InvoicedQuantity>
    <cac:TaxTotal><cac:TaxSubtotal><cac:TaxCategory><cbc:Percent>${p.taxRate}</cbc:Percent></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>
    <cac:Item>
      <cbc:Description>${p.name.toUpperCase()} ${p.variants[0].name.toUpperCase()}</cbc:Description>
      <cac:StandardItemIdentification><cbc:ID schemeID="010">${p.variants[0].barcodes[0]}</cbc:ID></cac:StandardItemIdentification>
    </cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="COP">${p.variants[0].cost}</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>`,
    )
    .join('')
  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ID>FDIS-44871</cbc:ID>
  <cac:AccountingSupplierParty><cac:Party><cac:PartyTaxScheme><cbc:RegistrationName>Distribuidora Cosmética del Eje SAS</cbc:RegistrationName><cbc:CompanyID schemeID="7">900874512</cbc:CompanyID></cac:PartyTaxScheme></cac:Party></cac:AccountingSupplierParty>
  ${lines}
</Invoice>`
}

export function PurchasesPage() {
  const purchases = usePurchases()
  const products = useProducts()
  const { map } = useSupplierBalances()
  const [draft, setDraft] = useState<Parsed | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const opened = (purchases.data ?? []).find(p => p.id === openId)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = (xml: string) => {
    try {
      setDraft(parseUbl(xml, products.data ?? []))
    } catch {
      toast.error('No pudimos leer ese XML')
    }
  }

  const monthTax = (purchases.data ?? []).reduce((a, p) => a + p.tax, 0)
  const owed = [...map.values()].reduce((a, v) => a + v.owed, 0)
  const freight = (purchases.data ?? []).reduce((a, p) => a + (p.freight?.amount ?? 0), 0)

  return (
    <>
      <PageHeader
        title="Compras a proveedores"
        subtitle="Cada factura del proveedor suma al inventario, recalcula el costo (con el flete incluido) y queda como deuda hasta que se paga. Toca una factura para ver sus productos, el IVA y los pagos, o corregirla."
        actions={
          <>
            <input
              ref={fileRef}
              type="file"
              accept=".xml"
              hidden
              onChange={async e => {
                const f = e.target.files?.[0]
                if (f) load(await f.text())
                e.target.value = ''
              }}
            />
            <Button variant="secondary" icon={<FileUp className="size-4" />} onClick={() => fileRef.current?.click()}>
              Subir XML
            </Button>
            {mode === 'demo' && (
              <Button variant="secondary" icon={<FileCode2 className="size-4" />} disabled={!products.data} onClick={() => load(sampleXml(products.data ?? []))}>
                XML de ejemplo
              </Button>
            )}
            <Button icon={<Plus className="size-4" />} onClick={() => setDraft({ supplier: '', supplierNit: '', invoiceNumber: '', lines: [] })}>
              Nueva compra
            </Button>
          </>
        }
      />
      <div className="mb-4 stat-grid grid grid-cols-2 gap-2 sm:gap-3 sm:grid-cols-4">
        <Stat label="Compras registradas" value={purchases.data?.length ?? '—'} />
        <Stat label="IVA descontable" value={money(monthTax)} hint="Resta del IVA que se paga en la declaración" tone="ok" />
        <Stat label="Por pagar a proveedores" value={money(owed)} hint="Ver detalle en Proveedores" tone={owed ? 'warn' : 'ok'} />
        <Stat label="Fletes de compras" value={money(freight)} hint="Ya sumados al costo de los productos" />
      </div>
      <Card>
        {purchases.isLoading ? (
          <SkeletonRows rows={3} />
        ) : !purchases.data?.length ? (
          <Empty icon={<Truck className="size-6" />} title="Sin compras" text="Ingresa la primera factura de un proveedor con “Nueva compra” o subiendo su XML." />
        ) : (
          <Table head={['Proveedor', 'Factura', 'Sede', 'Fecha', 'Flete', 'IVA descontable', 'Total factura', 'Estado']}>
            {purchases.data.map(p => {
              const due = owedOf(p)
              const days = p.dueDate ? daysFromNow(p.dueDate) : 0
              return (
                <tr key={p.id} className="cursor-pointer hover:bg-lila-50/40" onClick={() => setOpenId(p.id)}>
                  <td className="px-4 py-3">
                    <div className="font-bold">{p.supplier}</div>
                    <div className="text-xs text-ink-soft">NIT {p.supplierNit || '—'}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-semibold text-lila-700 underline decoration-dotted">{p.invoiceNumber}</span>
                    {!!p.edits?.length && <Badge tone="warn">Corregida</Badge>}
                    <div className="text-xs text-ink-soft">
                      {p.source === 'xml' ? 'XML' : 'Manual'} · {p.lines.reduce((a, l) => a + l.qty, 0)} unidades
                    </div>
                  </td>
                  <td className="px-4 py-3">{branchName[p.branch]}</td>
                  <td className="px-4 py-3 text-ink-soft">{dateOnly(p.createdAt)}</td>
                  <td className="px-4 py-3 text-right tabular">
                    {p.freight ? (
                      <>
                        {money(p.freight.amount)}
                        {p.freight.paidTo === 'transportadora' ? (
                          <div className="mt-0.5">
                            <Badge tone="ok">Pagado</Badge>
                            <div className="text-xs text-ink-soft">{accountName(p.freight.accountId)}</div>
                          </div>
                        ) : (
                          <div className="text-xs text-ink-soft">En la factura</div>
                        )}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-bold text-ok tabular">{money(p.tax)}</td>
                  <td className="px-4 py-3 text-right font-extrabold tabular">{money(p.total)}</td>
                  <td className="px-4 py-3">
                    {due === 0 ? (
                      <Badge tone="ok">Pagada</Badge>
                    ) : (
                      <div>
                        <Badge tone={days < 0 ? 'bad' : 'warn'}>Debe {money(due)}</Badge>
                        {p.freight?.paidTo === 'transportadora' && <div className="mt-0.5 text-xs font-bold text-ok">Flete ya pagado</div>}
                        {p.dueDate && <div className="mt-0.5 text-xs text-ink-soft">{days < 0 ? `Vencida hace ${-days} días` : `Vence ${dateOnly(p.dueDate)}`}</div>}
                      </div>
                    )}
                  </td>
                </tr>
              )
            })}
          </Table>
        )}
      </Card>
      {draft && <PurchaseForm draft={draft} onClose={() => setDraft(null)} />}
      {opened && <PurchaseDetail purchase={opened} onClose={() => setOpenId(null)} />}
    </>
  )
}

type Line = PurchaseLine & { key: string; code?: string; matched: boolean }

/** Margin over the real cost (with freight), on the price without IVA. */
const marginOf = (price: number, taxRate: number, cost: number) => {
  const base = baseOf(price, taxRate)
  return base > 0 ? ((base - cost) / base) * 100 : 0
}

function PurchaseForm({ draft, onClose }: { draft: Parsed; onClose: () => void }) {
  const { user, branch: myBranch } = useCurrentUser()
  const products = useProducts()
  const suppliers = useSuppliers()
  const index = useMemo(() => {
    const m = new Map<string, { p: Product; v: Product['variants'][number] }>()
    for (const p of products.data ?? []) for (const v of p.variants) m.set(v.id, { p, v })
    return m
  }, [products.data])
  const nit = draft.supplierNit.replace(/\D/g, '')
  const known = (suppliers.data ?? []).find(s => nit && s.nit.replace(/\D/g, '') === nit)
  const [supplierId, setSupplierId] = useState<string | null>(known?.id ?? null)
  const [creating, setCreating] = useState(false)
  const [invoice, setInvoice] = useState(draft.invoiceNumber)
  const [branch, setBranch] = useState<BranchId>(myBranch)
  const [lines, setLines] = useState<Line[]>(() =>
    draft.lines.map((l, i) => {
      const found = l.variantId ? index.get(l.variantId) : undefined
      return { ...l, key: String(i), priceRetail: found?.v.priceRetail, priceWholesale: found?.v.priceWholesale }
    }),
  )
  const [freight, setFreight] = useState(0)
  const [freightTo, setFreightTo] = useState<'proveedor' | 'transportadora'>('transportadora')
  const [carrier, setCarrier] = useState('')
  const [freightAccount, setFreightAccount] = useState<string | null>(null)
  const [payType, setPayType] = useState<'credito' | 'contado'>('credito')
  const [payAccount, setPayAccount] = useState<string | null>(null)
  const supplier = (suppliers.data ?? []).find(s => s.id === supplierId) ?? null
  const create = useAction(api.createPurchase, [...moneyKeys, qk.products, qk.suppliers])

  const valid = lines.filter(l => l.matched && l.variantId)
  const units = valid.reduce((a, l) => a + l.qty, 0)
  const perUnit = units ? freight / units : 0
  const subtotal = valid.reduce((a, l) => a + l.unitCost * l.qty, 0)
  const tax = Math.round(valid.reduce((a, l) => a + (l.unitCost * l.qty * l.taxRate) / 100, 0))
  const owedToSupplier = subtotal + tax + (freightTo === 'proveedor' ? freight : 0)

  const setLine = (key: string, patch: Partial<Line>) => setLines(ls => ls.map(l => (l.key === key ? { ...l, ...patch } : l)))
  const addProduct = (p: Product, v: Product['variants'][number], key?: string) => {
    const line: Line = {
      key: key ?? crypto.randomUUID(),
      variantId: v.id,
      name: variantLabel(p, v.name),
      qty: 1,
      unitCost: v.cost,
      taxRate: p.taxRate,
      matched: true,
      priceRetail: v.priceRetail,
      priceWholesale: v.priceWholesale,
    }
    setLines(ls =>
      key
        ? ls.map(l => (l.key === key ? { ...line, qty: l.qty, unitCost: l.unitCost || v.cost, code: l.code } : l))
        : ls.some(l => l.variantId === v.id)
          ? ls.map(l => (l.variantId === v.id ? { ...l, qty: l.qty + 1 } : l))
          : [...ls, line],
    )
  }

  const missing = !supplierId
    ? 'Elige el proveedor'
    : !invoice.trim()
      ? 'Escribe el número de factura'
      : !valid.length
        ? 'Agrega productos'
        : lines.some(l => !l.matched)
          ? 'Asocia los productos nuevos o quítalos'
          : freight > 0 && freightTo === 'transportadora' && !freightAccount
            ? 'Elige de dónde salió el dinero del flete'
            : payType === 'contado' && !payAccount
              ? 'Elige de qué cuenta se pagó'
              : null

  return (
    <Modal
      open
      onClose={onClose}
      title={draft.invoiceNumber ? 'Revisar factura del proveedor' : 'Nueva compra'}
      size="xl"
      footer={
        <>
          {missing && <span className="mr-auto self-center text-sm text-ink-soft">{missing}</span>}
          <Button
            icon={<PackagePlus className="size-4" />}
            disabled={!!missing}
            loading={create.isPending}
            onClick={async () => {
              try {
                await create.mutateAsync({
                  supplierId: supplierId!,
                  invoiceNumber: invoice.trim(),
                  branch,
                  lines: valid.map(({ key: _k, code: _c, matched: _m, ...l }) => l),
                  source: draft.lines.length ? 'xml' : 'manual',
                  freight: freight > 0 ? { amount: freight, paidTo: freightTo, carrier, accountId: freightTo === 'transportadora' ? (freightAccount ?? undefined) : undefined } : undefined,
                  payment: { type: payType, accountId: payAccount, dueDays: supplier?.creditDays },
                  userId: user!.id,
                })
                toast.success('Compra ingresada: inventario, costos, precios y cuenta del proveedor actualizados.')
                onClose()
              } catch (e) {
                toast.error((e as Error).message)
              }
            }}
          >
            Ingresar compra de {money(owedToSupplier + (freightTo === 'transportadora' ? freight : 0))}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="sm:col-span-2">
          <div className="flex items-end gap-2">
            <Select
              className="flex-1"
              label="Proveedor"
              value={supplierId}
              onChange={setSupplierId}
              options={(suppliers.data ?? []).filter(s => s.active).map(s => ({ value: s.id, label: s.nit ? `${s.name} · ${s.nit}` : s.name }))}
              placeholder={suppliers.isLoading ? 'Cargando…' : 'Elige el proveedor'}
            />
            <Button variant="secondary" icon={<UserPlus className="size-4" />} onClick={() => setCreating(true)}>
              Nuevo
            </Button>
          </div>
          {!supplierId && draft.supplier && (
            <p className="mt-1 text-xs text-warn">
              El XML es de {draft.supplier} (NIT {draft.supplierNit}), que no está creado. Tócalo en “Nuevo”.
            </p>
          )}
        </div>
        <Input label="Número de factura" value={invoice} onChange={e => setInvoice(e.target.value)} />
        <Select<BranchId>
          label="Entra a la sede"
          value={branch}
          onChange={setBranch}
          options={[
            { value: 'armenia', label: 'Armenia' },
            { value: 'quimbaya', label: 'Quimbaya' },
          ]}
        />
      </div>

      <div className="mt-4">
        <VariantSearch
          products={products.data ?? []}
          onPick={({ product, variant }) => addProduct(product, variant)}
          placeholder="Agrega productos: escanea, usa la cámara o busca por nombre…"
          right={({ variant }) => `costo ${money(variant.cost)}`}
        />
      </div>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs uppercase text-ink-soft">
              <th className="px-2 py-2">Producto</th>
              <th className="px-2 py-2 w-20">Cant.</th>
              <th className="px-2 py-2 w-32">Costo unit. sin IVA</th>
              <th className="px-2 py-2 w-16">IVA</th>
              <th className="px-2 py-2 w-28 text-right">Costo real</th>
              <th className="px-2 py-2 w-32">Precio detal</th>
              <th className="px-2 py-2 w-20 text-right">Margen</th>
              <th className="px-2 py-2 w-32">Precio mayorista</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {lines.map(l => {
              const cur = l.variantId ? index.get(l.variantId) : undefined
              const landed = l.unitCost + perUnit
              const m = l.priceRetail ? marginOf(l.priceRetail, l.taxRate, landed) : 0
              return (
                <tr key={l.key}>
                  <td className="px-2 py-2">
                    {l.matched ? (
                      <>
                        <div className="font-semibold">{l.name}</div>
                        {cur && (
                          <div className="text-xs text-ink-soft">
                            Costo actual {money(cur.v.cost)} · stock {cur.v.stock.armenia + cur.v.stock.quimbaya}
                          </div>
                        )}
                      </>
                    ) : (
                      <div>
                        <div className="text-xs text-warn">
                          Nuevo en el XML: <b>{l.name}</b> {l.code && `(${l.code})`}
                        </div>
                        <VariantSearch products={products.data ?? []} onPick={({ product, variant }) => addProduct(product, variant, l.key)} placeholder="¿Cuál producto es?" />
                      </div>
                    )}
                  </td>
                  <td className="px-2 py-2">
                    <QtyInput
                      min={1}
                      value={l.qty}
                      onChange={n => setLine(l.key, { qty: n })}
                      className="h-9 w-full rounded-lg border border-line px-2 text-center tabular"
                    />
                  </td>
                  <td className="px-2 py-2">
                    <MoneyInput value={l.unitCost} onChange={n => setLine(l.key, { unitCost: n })} />
                  </td>
                  <td className="px-2 py-2">
                    <Segmented
                      size="sm"
                      value={String(l.taxRate) as '19' | '5' | '0'}
                      onChange={v => setLine(l.key, { taxRate: Number(v) })}
                      options={[
                        { value: '19', label: '19' },
                        { value: '5', label: '5' },
                        { value: '0', label: '0' },
                      ]}
                    />
                  </td>
                  <td className="px-2 py-2 text-right tabular">
                    <div className="font-bold">{money(landed)}</div>
                    {perUnit > 0 && <div className="text-xs text-ink-soft">+{money(perUnit)} flete</div>}
                  </td>
                  <td className="px-2 py-2">
                    <MoneyInput value={l.priceRetail ?? 0} onChange={n => setLine(l.key, { priceRetail: n })} />
                  </td>
                  <td className={`px-2 py-2 text-right font-bold tabular ${m < 20 ? 'text-bad' : m < 35 ? 'text-warn' : 'text-ok'}`}>{l.priceRetail ? `${m.toFixed(0)}%` : '—'}</td>
                  <td className="px-2 py-2">
                    <MoneyInput value={l.priceWholesale ?? 0} onChange={n => setLine(l.key, { priceWholesale: n })} />
                  </td>
                  <td className="px-1 py-2">
                    <button
                      onClick={() => setLines(ls => ls.filter(x => x.key !== l.key))}
                      className="rounded-lg p-1.5 text-ink-soft hover:bg-bad-soft hover:text-bad cursor-pointer"
                      aria-label="Quitar"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!lines.length && <p className="py-6 text-center text-sm text-ink-soft">Agrega los productos de la factura.</p>}
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <div className="mb-2 font-extrabold">Flete</div>
          <MoneyInput label="Valor del flete" value={freight} onChange={setFreight} hint={units ? `${money(perUnit)} por unidad (${units} unidades): se suma al costo de cada producto` : undefined} />
          {freight > 0 && (
            <div className="mt-3 grid gap-3">
              <Segmented
                value={freightTo}
                onChange={setFreightTo}
                options={[
                  { value: 'transportadora', label: 'Se pagó a la transportadora' },
                  { value: 'proveedor', label: 'Viene cobrado en la factura' },
                ]}
              />
              {freightTo === 'transportadora' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input label="Transportadora" value={carrier} onChange={e => setCarrier(e.target.value)} placeholder="Servientrega, Envía…" />
                  <Select label="¿De dónde salió el dinero?" value={freightAccount} onChange={setFreightAccount} options={accountOptions()} placeholder="Cuenta o caja" />
                </div>
              )}
            </div>
          )}
        </Card>
        <Card className="p-4">
          <div className="mb-2 font-extrabold">Pago al proveedor</div>
          <Segmented
            value={payType}
            onChange={setPayType}
            options={[
              { value: 'credito', label: supplier?.creditDays ? `A crédito (${supplier.creditDays} días)` : 'A crédito' },
              { value: 'contado', label: 'De contado' },
            ]}
          />
          {payType === 'contado' && (
            <Select className="mt-3" label="¿De dónde salió el dinero?" value={payAccount} onChange={setPayAccount} options={accountOptions()} placeholder="Cuenta, caja o tarjeta" />
          )}
          <dl className="mt-4 space-y-1 text-sm">
            <Row k="Subtotal" v={money(subtotal)} />
            <Row k="IVA descontable" v={money(tax)} />
            {freightTo === 'proveedor' && freight > 0 && <Row k="Flete en la factura" v={money(freight)} />}
            <Row k="Total a pagar al proveedor" v={money(owedToSupplier)} strong />
            {freightTo === 'transportadora' && freight > 0 && <Row k="Flete a la transportadora" v={money(freight)} />}
          </dl>
        </Card>
      </div>
      {creating && <SupplierModal supplier={null} initial={{ name: draft.supplier, nit: draft.supplierNit }} onClose={() => setCreating(false)} onSaved={(s: Supplier) => setSupplierId(s.id)} />}
    </Modal>
  )
}

const Row = ({ k, v, strong }: { k: string; v: string; strong?: boolean }) => (
  <div className={`flex justify-between ${strong ? 'border-t border-line pt-1 text-base font-extrabold' : ''}`}>
    <dt className={strong ? '' : 'text-ink-soft'}>{k}</dt>
    <dd className="tabular">{v}</dd>
  </div>
)
