import { useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { FileCode2, FileUp, PackagePlus, Truck } from 'lucide-react'
import { api } from '@/lib/backend'
import { qk, useAction, useProducts, usePurchases } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { branchName, dateTime, money } from '@/lib/format'
import { variantLabel } from '@/lib/pricing'
import type { BranchId, Product, PurchaseLine } from '@/lib/types'
import { Badge, Button, Card, Empty, Modal, PageHeader, Select, SkeletonRows, Stat, Table } from '@/components/ui'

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
  const { branch } = useCurrentUser()
  const [parsed, setParsed] = useState<Parsed | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = (xml: string) => {
    try {
      setParsed(parseUbl(xml, products.data ?? []))
    } catch {
      toast.error('No pudimos leer ese XML')
    }
  }

  const monthTax = (purchases.data ?? []).reduce((a, p) => a + p.tax, 0)

  return (
    <>
      <PageHeader
        title="Compras a proveedores"
        subtitle="Sube el XML de la factura electrónica del proveedor: los productos, cantidades, costos e IVA entran solos al inventario."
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
            <Button icon={<FileCode2 className="size-4" />} disabled={!products.data} onClick={() => load(sampleXml(products.data ?? []))}>
              Probar con un XML de ejemplo
            </Button>
          </>
        }
      />
      <div className="mb-4 stat-grid grid grid-cols-2 gap-2 sm:gap-3 sm:grid-cols-3">
        <Stat label="Compras registradas" value={purchases.data?.length ?? '—'} />
        <Stat label="IVA descontable" value={money(monthTax)} hint="Resta del IVA que se paga en la declaración" tone="ok" />
        <Stat label="Por pagar a proveedores" value={money(17131120)} hint="Saldo importado de Alegra" />
      </div>
      <Card>
        {purchases.isLoading ? (
          <SkeletonRows rows={3} />
        ) : !purchases.data?.length ? (
          <Empty icon={<Truck className="size-6" />} title="Sin compras" />
        ) : (
          <Table head={['Proveedor', 'Factura', 'Sede', 'Fecha', 'Origen', 'Subtotal', 'IVA descontable', 'Total']}>
            {purchases.data.map(p => (
              <tr key={p.id}>
                <td className="px-4 py-3">
                  <div className="font-bold">{p.supplier}</div>
                  <div className="text-xs text-ink-soft">NIT {p.supplierNit}</div>
                </td>
                <td className="px-4 py-3">{p.invoiceNumber}</td>
                <td className="px-4 py-3">{branchName[p.branch]}</td>
                <td className="px-4 py-3 text-ink-soft">{dateTime(p.createdAt)}</td>
                <td className="px-4 py-3">{p.source === 'xml' ? <Badge tone="lila">XML automático</Badge> : <Badge>Manual</Badge>}</td>
                <td className="px-4 py-3 text-right tabular">{money(p.subtotal)}</td>
                <td className="px-4 py-3 text-right font-bold text-ok tabular">{money(p.tax)}</td>
                <td className="px-4 py-3 text-right font-extrabold tabular">{money(p.total)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {parsed && <ReviewPurchase parsed={parsed} defaultBranch={branch} onClose={() => setParsed(null)} />}
    </>
  )
}

function ReviewPurchase({ parsed, defaultBranch, onClose }: { parsed: Parsed; defaultBranch: BranchId; onClose: () => void }) {
  const { user } = useCurrentUser()
  const [branch, setBranch] = useState<BranchId>(defaultBranch)
  const create = useAction(api.createPurchase, [qk.purchases, qk.products, qk.audit])
  const matched = parsed.lines.filter(l => l.matched)
  const subtotal = matched.reduce((a, l) => a + l.unitCost * l.qty, 0)
  const tax = Math.round(matched.reduce((a, l) => a + (l.unitCost * l.qty * l.taxRate) / 100, 0))
  return (
    <Modal
      open
      onClose={onClose}
      title="Revisar factura del proveedor"
      size="xl"
      footer={
        <>
          <Select<BranchId>
            className="w-48"
            value={branch}
            onChange={setBranch}
            options={[
              { value: 'armenia', label: 'Entra a Armenia' },
              { value: 'quimbaya', label: 'Entra a Quimbaya' },
            ]}
          />
          <Button
            icon={<PackagePlus className="size-4" />}
            disabled={!matched.length}
            loading={create.isPending}
            onClick={async () => {
              await create.mutateAsync({ supplier: parsed.supplier, supplierNit: parsed.supplierNit, invoiceNumber: parsed.invoiceNumber, branch, lines: matched, source: 'xml', userId: user!.id })
              toast.success('Compra ingresada: inventario, costo promedio e IVA descontable actualizados.')
              onClose()
            }}
          >
            Ingresar al inventario
          </Button>
        </>
      }
    >
      <div className="mb-4 flex flex-wrap gap-6 text-sm">
        <div>
          <div className="text-xs font-bold text-ink-soft uppercase">Proveedor</div>
          <div className="font-bold">{parsed.supplier}</div>
          <div className="text-ink-soft">NIT {parsed.supplierNit}</div>
        </div>
        <div>
          <div className="text-xs font-bold text-ink-soft uppercase">Factura</div>
          <div className="font-bold">{parsed.invoiceNumber}</div>
        </div>
        <div>
          <div className="text-xs font-bold text-ink-soft uppercase">IVA descontable</div>
          <div className="font-bold text-ok">{money(tax)}</div>
        </div>
        <div>
          <div className="text-xs font-bold text-ink-soft uppercase">Total</div>
          <div className="font-bold">{money(subtotal + tax)}</div>
        </div>
      </div>
      <Table head={['Código', 'Producto', 'Cantidad', 'Costo unitario', 'IVA', 'Estado']}>
        {parsed.lines.map((l, i) => (
          <tr key={i}>
            <td className="px-4 py-2 font-mono text-xs">{l.code}</td>
            <td className="px-4 py-2 font-semibold">{l.name}</td>
            <td className="px-4 py-2 text-center tabular">{l.qty}</td>
            <td className="px-4 py-2 text-right tabular">{money(l.unitCost)}</td>
            <td className="px-4 py-2 text-center">{l.taxRate}%</td>
            <td className="px-4 py-2">{l.matched ? <Badge tone="ok">Asociado por código</Badge> : <Badge tone="warn">Producto nuevo: asociar</Badge>}</td>
          </tr>
        ))}
      </Table>
    </Modal>
  )
}
