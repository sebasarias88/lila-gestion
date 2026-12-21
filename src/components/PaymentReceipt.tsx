import type { BranchId, Customer } from '@/lib/types'
import { branchName, dateOnly, dateTime, money } from '@/lib/format'
import { staticData } from '@/lib/backend'
import { useOfficialNumber } from '@/lib/queries'

export type ReceiptData = {
  number: string
  at: string
  branch: BranchId
  userId: string
  methodId?: string
  supplierName?: string
  amount: number
  /** What the customer owed in total before and after this payment. */
  before: number
  after: number
  /** Invoices this payment covered; `left` = what is still owed on that invoice. */
  applied: { ref: string; amount: number; left?: number }[]
  /** Invoices still open after the payment (only on a fresh receipt). */
  pending?: { ref: string; at: string; balance: number }[]
}

/** "Recibo de caja" for a payment on credit, printed on the 80 mm POS printer for the customer. */
export function PaymentReceipt({ r, customer }: { r: ReceiptData; customer: Customer }) {
  const official = useOfficialNumber()
  const inv = staticData.invoicing
  const method =
    r.methodId === 'proveedor' ? `Consignó al proveedor${r.supplierName ? ` ${r.supplierName}` : ''}` : (staticData.paymentMethods.find(m => m.id === r.methodId)?.name ?? r.methodId ?? '')
  return (
    <div className="print-area mx-auto w-[302px] bg-white px-4 py-5 font-mono text-[11px] leading-snug text-black shadow-lg">
      <div className="text-center">
        <div className="text-base font-bold">{inv.companyName || 'LILA STORE'}</div>
        <div>NIT {inv.nit || '000.000.000-0'}</div>
        <div>Sede {branchName[r.branch]}</div>
        <div className="mt-2 font-bold">RECIBO DE CAJA · ABONO</div>
        <div className="font-bold">No. {r.number}</div>
        <div>{dateTime(r.at)}</div>
      </div>
      <Line />
      <div>Cliente: {customer.name}</div>
      <div>
        {customer.docType} {customer.docNumber}
      </div>
      <div>Recibió: {staticData.users.find(u => u.id === r.userId)?.name ?? ''}</div>
      <Line />
      <Row label="Debía en total" value={money(r.before)} />
      <div className="flex justify-between text-sm font-bold">
        <span>ABONO</span>
        <span>{money(r.amount)}</span>
      </div>
      <Row label="Medio de pago" value={method} />
      <Line />
      <div className="font-bold">Aplicado a:</div>
      {r.applied.length ? (
        r.applied.map(a => (
          <div key={a.ref} className="flex justify-between">
            <span>
              {official(a.ref)}
              {a.left !== undefined && <span>{a.left > 0 ? ` (queda ${money(a.left)})` : ' (pagada)'}</span>}
            </span>
            <span>{money(a.amount)}</span>
          </div>
        ))
      ) : (
        <div>Saldo a favor del cliente</div>
      )}
      <Line />
      <div className="flex justify-between text-sm font-bold">
        <span>{r.after < 0 ? 'SALDO A FAVOR' : 'QUEDA DEBIENDO'}</span>
        <span>{money(Math.abs(r.after))}</span>
      </div>
      {r.after <= 0 && r.after > -1 && <div className="mt-1 text-center font-bold">¡Cuenta a paz y salvo!</div>}
      {!!r.pending?.length && (
        <>
          <Line />
          <div className="font-bold">Facturas pendientes:</div>
          {r.pending.map(p => (
            <div key={p.ref} className="flex justify-between">
              <span>
                {official(p.ref)} · {dateOnly(p.at)}
              </span>
              <span>{money(p.balance)}</span>
            </div>
          ))}
        </>
      )}
      <Line />
      <div className="mt-6 border-t border-black pt-1 text-center">Firma de quien recibe</div>
      <div className="mt-3 text-center">¡Gracias por tu pago! 💜</div>
      <div className="text-center">lilastore.com.co</div>
    </div>
  )
}

function Line() {
  return <div className="my-2 border-t border-dashed border-black" />
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <span>{label}</span>
      <span className="text-right">{value}</span>
    </div>
  )
}
