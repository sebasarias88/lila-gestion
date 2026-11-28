import { useMemo, useState } from 'react'
import { Download, PackageSearch } from 'lucide-react'
import { useProducts, useSales } from '@/lib/queries'
import { money } from '@/lib/format'
import { variantLabel } from '@/lib/pricing'
import { downloadCsv } from '@/lib/csv'
import { Badge, Button, Card, PageHeader, Segmented, SkeletonRows, Table } from '@/components/ui'

/**
 * Purchase suggestion: daily sales of the last 14 days per variant, and how
 * many units are needed to cover the chosen number of days in both branches.
 */
export function SuggestionsPage() {
  const products = useProducts()
  const sales = useSales()
  const [days, setDays] = useState<'15' | '30' | '45'>('30')

  const groups = useMemo(() => {
    const since = new Date(Date.now() - 14 * 864e5).toISOString()
    const sold = new Map<string, number>()
    for (const s of sales.data ?? []) if (s.createdAt >= since && s.status !== 'anulada') for (const l of s.lines) sold.set(l.variantId, (sold.get(l.variantId) ?? 0) + l.qty)
    const rows = (products.data ?? [])
      .filter(p => !p.isService)
      .flatMap(p =>
        p.variants.map(v => {
          const perDay = (sold.get(v.id) ?? 0) / 14
          const stock = v.stock.armenia + v.stock.quimbaya
          const cover = perDay ? stock / perDay : Infinity
          const need = Math.max(0, Math.ceil(perDay * Number(days) + v.minStock * 2 - stock))
          return { p, v, perDay, stock, cover, need }
        }),
      )
      .filter(r => r.need > 0)
      .sort((a, b) => a.cover - b.cover)
    const byBrand = new Map<string, typeof rows>()
    rows.forEach(r => byBrand.set(r.p.brand, [...(byBrand.get(r.p.brand) ?? []), r]))
    return [...byBrand.entries()].sort((a, b) => b[1].reduce((x, r) => x + r.need * r.v.cost, 0) - a[1].reduce((x, r) => x + r.need * r.v.cost, 0))
  }, [products.data, sales.data, days])

  const total = groups.reduce((a, [, rs]) => a + rs.reduce((x, r) => x + r.need * r.v.cost, 0), 0)

  return (
    <>
      <PageHeader
        title="Sugerido de compra"
        subtitle="Qué pedirle a cada proveedor según lo que se vende de verdad en las dos sedes y el stock mínimo."
        actions={
          <>
            <Segmented
              value={days}
              onChange={setDays}
              options={[
                { value: '15', label: '15 días' },
                { value: '30', label: '30 días' },
                { value: '45', label: '45 días' },
              ]}
            />
            <Button
              variant="secondary"
              icon={<Download className="size-4" />}
              onClick={() =>
                downloadCsv(
                  'sugerido-de-compra.csv',
                  ['Marca', 'Producto', 'Vende por día', 'Stock total', 'Pedir', 'Costo unitario', 'Total'],
                  groups.flatMap(([brand, rs]) => rs.map(r => [brand, variantLabel(r.p, r.v.name), r.perDay.toFixed(1), r.stock, r.need, r.v.cost, r.need * r.v.cost])),
                )
              }
            >
              Excel
            </Button>
          </>
        }
      />
      <p className="mb-4 text-sm">
        Inversión sugerida para {days} días: <b className="tabular">{money(total)}</b> (al costo, sin IVA).
      </p>
      {products.isLoading || sales.isLoading ? (
        <SkeletonRows rows={8} />
      ) : groups.length === 0 ? (
        <Card className="p-10 text-center text-ink-soft">
          <PackageSearch className="mx-auto mb-2 size-6" /> Con el stock actual alcanza para {days} días.
        </Card>
      ) : (
        <div className="space-y-4">
          {groups.map(([brand, rs]) => (
            <Card key={brand}>
              <div className="flex items-center justify-between border-b border-line px-4 py-3">
                <div className="font-extrabold">{brand}</div>
                <div className="text-sm font-bold tabular">{money(rs.reduce((x, r) => x + r.need * r.v.cost, 0))}</div>
              </div>
              <Table head={['Producto', 'Vende por día', 'Stock (2 sedes)', 'Le alcanza', 'Pedir', 'Costo']}>
                {rs.map(r => (
                  <tr key={r.v.id}>
                    <td className="px-4 py-2 font-semibold">{variantLabel(r.p, r.v.name)}</td>
                    <td className="px-4 py-2 text-center tabular">{r.perDay.toFixed(1)}</td>
                    <td className="px-4 py-2 text-center tabular">{r.stock}</td>
                    <td className="px-4 py-2 text-center">
                      {r.cover === Infinity ? <Badge>Sin ventas</Badge> : r.cover < 7 ? <Badge tone="bad">{Math.floor(r.cover)} días</Badge> : <Badge tone="warn">{Math.floor(r.cover)} días</Badge>}
                    </td>
                    <td className="px-4 py-2 text-center text-base font-black tabular">{r.need}</td>
                    <td className="px-4 py-2 text-right tabular">{money(r.need * r.v.cost)}</td>
                  </tr>
                ))}
              </Table>
            </Card>
          ))}
        </div>
      )}
    </>
  )
}
