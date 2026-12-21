import qrcode from 'qrcode-generator'
import type { Customer, Sale } from '@/lib/types'
import { branchName, dateTime, money, taxOf } from '@/lib/format'
import { staticData } from '@/lib/backend'

/** Simple deterministic pattern standing in for the DIAN QR code. */
function FakeQr({ seed }: { seed: string }) {
  const cells = 21
  const bits = Array.from({ length: cells * cells }, (_, i) => (seed.charCodeAt(i % seed.length) * (i + 7)) % 3 === 0)
  const finder = (x: number, y: number) => (x < 7 && y < 7) || (x > cells - 8 && y < 7) || (x < 7 && y > cells - 8)
  return (
    <svg viewBox={`0 0 ${cells} ${cells}`} className="mx-auto size-24" shapeRendering="crispEdges">
      {bits.map((b, i) => {
        const x = i % cells
        const y = Math.floor(i / cells)
        const on = finder(x, y) ? (x % 6 === 0 || y % 6 === 0 || (x % 6 > 1 && x % 6 < 5 && y % 6 > 1 && y % 6 < 5) ? true : false) : b
        return on ? <rect key={i} x={x} y={y} width="1" height="1" fill="#000" /> : null
      })}
    </svg>
  )
}

/** Real QR of the electronic invoice (the DIAN lookup link that Factus returns). */
function DianQr({ value }: { value: string }) {
  const qr = qrcode(0, 'M')
  qr.addData(value)
  qr.make()
  const n = qr.getModuleCount()
  const cells: string[] = []
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) cells.push(`M${x} ${y}h1v1h-1z`)
  return (
    <svg viewBox={`-2 -2 ${n + 4} ${n + 4}`} className="mx-auto size-28" shapeRendering="crispEdges" role="img" aria-label="Código QR de la factura electrónica">
      <path d={cells.join('')} fill="#000" />
    </svg>
  )
}

export function Ticket({ sale, customer }: { sale: Sale; customer?: Customer | null }) {
  const taxByRate = new Map<number, number>()
  sale.lines.forEach(l => taxByRate.set(l.taxRate, (taxByRate.get(l.taxRate) ?? 0) + taxOf(l.unitPrice * l.qty, l.taxRate)))
  const inv = staticData.invoicing
  const docTitle = sale.docType === 'pos' ? 'DOCUMENTO EQUIVALENTE ELECTRÓNICO\nTIQUETE POS' : sale.docType === 'interna' ? 'COMPROBANTE INTERNO DE VENTA' : 'FACTURA ELECTRÓNICA DE VENTA'
  return (
    <div className="print-area mx-auto w-[302px] bg-white px-4 py-5 font-mono text-[11px] leading-snug text-black shadow-lg">
      <div className="text-center">
        <div className="text-base font-bold">{inv.companyName || 'LILA STORE'}</div>
        <div>NIT {inv.nit || '000.000.000-0 (demo)'}</div>
        <div>{inv.taxRegime || 'Responsable de IVA'}</div>
        <div>Sede {branchName[sale.branch]}</div>
        <div className="mt-2 font-bold whitespace-pre-line">{docTitle}</div>
        <div className="font-bold">No. {sale.dianNumber ?? sale.number}</div>
        {sale.dianNumber && <div>Ref. interna {sale.number}</div>}
        <div>{dateTime(sale.createdAt)}</div>
        {sale.docType !== 'interna' && (
          <div className="mt-1">
            Res. DIAN {inv.resolution || '18764000000000 (demo)'}
            {inv.validUntil && sale.docType === 'factura' && ` · ${inv.fePrefix}${inv.rangeFrom} a ${inv.fePrefix}${inv.rangeTo}`}
          </div>
        )}
      </div>
      <div className="my-2 border-t border-dashed border-black" />
      <div>Cliente: {customer ? customer.name : 'Consumidor final'}</div>
      <div>{customer ? `${customer.docType} ${customer.docNumber}` : 'CC 222222222222'}</div>
      <div>Lista: {sale.priceList === 'detal' ? 'Detal' : 'Distribuidor'}</div>
      <div className="my-2 border-t border-dashed border-black" />
      {sale.lines.map(l => (
        <div key={l.variantId} className="mb-1">
          <div>{l.name}</div>
          {l.note && <div className="italic">{l.note}</div>}
          <div className="flex justify-between">
            <span>
              {l.qty} x {money(l.unitPrice)}
            </span>
            <span>{money(l.unitPrice * l.qty)}</span>
          </div>
        </div>
      ))}
      <div className="my-2 border-t border-dashed border-black" />
      <Row label="Subtotal" value={money(sale.subtotal - sale.tax)} />
      {[...taxByRate.entries()]
        .filter(([rate]) => rate > 0)
        .map(([rate, t]) => (
          <Row key={rate} label={`IVA ${rate}%`} value={money(t)} />
        ))}
      {sale.surchargeTotal > 0 && <Row label="Recargo medio de pago" value={money(sale.surchargeTotal)} />}
      <div className="flex justify-between text-sm font-bold">
        <span>TOTAL</span>
        <span>{money(sale.total)}</span>
      </div>
      <div className="my-2 border-t border-dashed border-black" />
      {sale.payments.map((p, i) => (
        <Row key={i} label={staticData.paymentMethods.find(m => m.id === p.methodId)?.name ?? p.methodId} value={money(p.amount + p.surcharge)} />
      ))}
      <div className="my-2 border-t border-dashed border-black" />
      {sale.docType === 'interna' ? (
        <div className="text-center font-bold">Comprobante interno. No es factura electrónica.</div>
      ) : sale.cufe ? (
        <>
          {sale.dianQr ? <DianQr value={sale.dianQr} /> : <FakeQr seed={sale.cufe} />}
          <div className="mt-1 break-all text-[9px]">CUFE: {sale.cufe}</div>
          <div className="mt-1 text-center">Validado por la DIAN</div>
        </>
      ) : (
        <div className="text-center font-bold">
          {sale.dianStatus === 'rechazada' ? 'Documento en revisión con la DIAN. Se corrige y se reenvía.' : 'Pendiente de envío a la DIAN. Se enviará automáticamente.'}
        </div>
      )}
      <div className="mt-3 text-center">¡Gracias por tu compra! 💜</div>
      <div className="text-center">lilastore.com.co</div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  )
}
