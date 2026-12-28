import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { CloudOff, Eye, FileDown, FileSearch, MessageCircle, Printer, ReceiptText, RefreshCw, Undo2 } from 'lucide-react'
import { api, staticData } from '@/lib/backend'
import { qk, moneyKeys, useAction, useCustomers, useSales } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { branchName, dateTime, money } from '@/lib/format'
import type { RefundMethod, Sale } from '@/lib/types'
import { Badge, Button, Card, Empty, Input, Modal, PageHeader, Segmented, Select, SkeletonRows, Table } from '@/components/ui'
import { PinDialog } from '@/components/PinDialog'
import { Ticket } from '@/components/Ticket'
import { QtyInput } from '@/components/QtyInput'
import { ScanButton } from '@/components/CameraScanner'
import { accountOptions } from './Suppliers'
import { openExternal, printPage } from '@/lib/external'

const methodName = (id: string) => staticData.paymentMethods.find(m => m.id === id)?.name ?? id

export function SalesPage() {
  const { branch, isOwner } = useCurrentUser()
  const sales = useSales()
  const customers = useCustomers()
  const [scope, setScope] = useState<'branch' | 'all'>('branch')
  const [q, setQ] = useState('')
  const [view, setView] = useState<Sale | null>(null)
  const [ret, setRet] = useState<Sale | null>(null)
  const [finding, setFinding] = useState(false)
  const resend = useAction((v: { saleId: string; id: string }) => api.resendCreditNote(v.saleId, v.id), [qk.sales])

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase()
    return (sales.data ?? [])
      .filter(s => scope === 'all' || s.branch === branch)
      .filter(
        s =>
          !term ||
          s.number.toLowerCase().includes(term) ||
          (s.dianNumber ?? '').toLowerCase().includes(term) ||
          (customers.data?.find(c => c.id === s.customerId)?.name ?? '').toLowerCase().includes(term),
      )
      .slice(0, 120)
  }, [sales.data, scope, branch, q, customers.data])

  const pending = (sales.data ?? []).filter(s => s.dianStatus === 'pendiente').length

  return (
    <>
      <PageHeader
        title="Ventas"
        subtitle="Cada venta con su documento DIAN. Nada se borra: las anulaciones y devoluciones generan nota crédito."
        actions={
          <>
            {isOwner && (
              <Segmented
                value={scope}
                onChange={setScope}
                options={[
                  { value: 'branch', label: `Sede ${branchName[branch]}` },
                  { value: 'all', label: 'Todas las sedes' },
                ]}
              />
            )}
            <Button icon={<FileSearch className="size-4" />} onClick={() => setFinding(true)}>
              Hacer devolución
            </Button>
          </>
        }
      />
      {pending > 0 && (
        <div className="mb-4 flex items-center gap-2 rounded-2xl bg-warn-soft px-4 py-3 text-sm font-semibold text-warn">
          <CloudOff className="size-4" /> {pending} documento(s) esperando internet para enviarse a la DIAN. Se envían solos.
        </div>
      )}
      <Card>
        <div className="border-b border-line p-4">
          <Input placeholder="Buscar por número o cliente…" value={q} onChange={e => setQ(e.target.value)} className="max-w-sm" />
        </div>
        {sales.isLoading ? (
          <SkeletonRows rows={8} />
        ) : rows.length === 0 ? (
          <Empty icon={<ReceiptText className="size-6" />} title="Sin ventas" text="Las ventas que hagas en la caja aparecen aquí." />
        ) : (
          <Table head={['Documento', 'Fecha', 'Cliente', 'Sede', 'Pago', 'Total', 'DIAN', '']}>
            {rows.map(s => (
              <tr key={s.id} className="hover:bg-lila-50/50">
                <td className="px-4 py-3">
                  <div className="font-bold">{s.dianNumber ?? s.number}</div>
                  {s.dianNumber && <div className="text-xs text-ink-soft">Ref. {s.number}</div>}
                  <div className="text-xs text-ink-soft">
                    {s.docType === 'pos' ? 'Tiquete POS' : s.docType === 'interna' ? 'Sin doc. electrónico' : 'Factura'} · {s.priceList === 'detal' ? 'Detal' : 'Distribuidor'}
                  </div>
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-ink-soft">{dateTime(s.createdAt)}</td>
                <td className="px-4 py-3">{customers.data?.find(c => c.id === s.customerId)?.name ?? <span className="text-ink-soft">Consumidor final</span>}</td>
                <td className="px-4 py-3">{branchName[s.branch]}</td>
                <td className="px-4 py-3 text-xs">{s.payments.map(p => methodName(p.methodId)).join(' + ')}</td>
                <td className="px-4 py-3 text-right font-extrabold tabular">
                  {money(s.total)}
                  {s.creditNotes.length > 0 && <div className="text-xs font-semibold text-bad">−{money(s.creditNotes.reduce((a, c) => a + c.amount, 0))}</div>}
                </td>
                <td className="px-4 py-3">
                  {s.status === 'anulada' ? (
                    <Badge tone="bad">Anulada</Badge>
                  ) : s.status === 'devolucion_parcial' ? (
                    <Badge tone="warn">Devolución parcial</Badge>
                  ) : s.dianStatus === 'no_aplica' ? (
                    <Badge tone="gray">No se envía</Badge>
                  ) : s.dianStatus === 'aceptada' ? (
                    <Badge tone="ok">Aceptada</Badge>
                  ) : (
                    <Badge tone="warn">Pendiente</Badge>
                  )}
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant="ghost" icon={<Eye className="size-4" />} onClick={() => setView(s)} aria-label="Ver" />
                    <Button size="sm" variant="ghost" icon={<Printer className="size-4" />} onClick={() => setView(s)} className="whitespace-nowrap">
                      Imprimir
                    </Button>
                    <Button size="sm" variant="ghost" icon={<Undo2 className="size-4" />} disabled={s.status === 'anulada'} onClick={() => setRet(s)} className="whitespace-nowrap">
                      Devolver
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <Modal
        open={!!view}
        onClose={() => setView(null)}
        title={view?.dianNumber ?? view?.number ?? ''}
        size="md"
        footer={view && <ReprintActions sale={view} phone={customers.data?.find(c => c.id === view.customerId)?.phone} name={customers.data?.find(c => c.id === view.customerId)?.name} />}
      >
        {view && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-muted p-3">
              <Ticket sale={view} customer={customers.data?.find(c => c.id === view.customerId)} />
            </div>
            {view.creditNotes.map(c => (
              <div key={c.id} className="rounded-2xl border border-bad/30 bg-bad-soft p-3 text-sm">
                <div className="font-bold text-bad">
                  {c.dianStatus === 'no_aplica' ? 'Devolución interna' : 'Nota crédito electrónica'} {c.dianNumber ?? c.number} · {money(c.amount)}
                </div>
                <div className="text-ink-soft">
                  {dateTime(c.createdAt)} · {c.reason} · autorizó {staticData.users.find(u => u.id === c.approvedBy)?.name}
                </div>
                {c.refund && <div className="text-ink-soft">Dinero: {c.refund.map(r => `${refundLabel[r.method]} ${money(r.amount)}`).join(' + ')}</div>}
                <div className="mt-1 flex items-center gap-2">
                  {c.dianStatus === 'aceptada' ? (
                    <Badge tone="ok">Aceptada por la DIAN</Badge>
                  ) : c.dianStatus === 'no_aplica' ? (
                    <Badge>Interna · no va a la DIAN</Badge>
                  ) : c.dianStatus ? (
                    <>
                      <Badge tone="warn">{c.dianStatus === 'rechazada' ? 'Rechazada' : 'Pendiente de envío'}</Badge>
                      <Button size="sm" variant="secondary" icon={<RefreshCw className="size-3.5" />} loading={resend.isPending} onClick={() => resend.mutate({ saleId: view.id, id: c.id })}>
                        Reenviar
                      </Button>
                    </>
                  ) : null}
                  {c.dianMessage && <span className="text-xs text-ink-soft">{c.dianMessage}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>
      {ret && <ReturnFlow sale={ret} onClose={() => setRet(null)} />}
      {finding && (
        <FindInvoice
          onClose={() => setFinding(false)}
          onFound={s => {
            setFinding(false)
            setRet(s)
          }}
        />
      )}
    </>
  )
}

/**
 * A sale done earlier, again on paper: the customer said "no necesito factura" and comes back
 * for it. Prints the same ticket (with the CUFE and QR of the electronic document) or downloads
 * the PDF of the electronic invoice from Factus.
 */
function ReprintActions({ sale, phone, name }: { sale: Sale; phone?: string; name?: string }) {
  const [busy, setBusy] = useState(false)
  const pdf = async () => {
    setBusy(true)
    try {
      const { fileName, base64 } = await api.saleDianPdf(sale.id)
      const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
      const a = document.createElement('a')
      a.href = url
      a.download = fileName || `${sale.dianNumber ?? sale.number}.pdf`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {phone && (
        <Button
          variant="secondary"
          icon={<MessageCircle className="size-4" />}
          onClick={() =>
            openExternal(
              `https://wa.me/57${phone}?text=${encodeURIComponent(`Hola ${name ?? ''}, te compartimos tu ${sale.docType === 'pos' ? 'tiquete' : 'factura'} ${sale.dianNumber ?? sale.number} de Lila Store por ${money(sale.total)} 💜`)}`,
            )
          }
        >
          WhatsApp
        </Button>
      )}
      {sale.dianNumber && sale.dianStatus === 'aceptada' && (
        <Button variant="secondary" icon={<FileDown className="size-4" />} loading={busy} onClick={pdf}>
          PDF de la factura
        </Button>
      )}
      <Button icon={<Printer className="size-4" />} onClick={() => printPage()}>
        Imprimir tirilla
      </Button>
    </>
  )
}

const refundLabel: Record<RefundMethod, string> = {
  efectivo: 'Efectivo de la caja',
  cuenta: 'Transferencia',
  saldo: 'Saldo a favor',
  fiado: 'Descuenta del crédito',
  entidad: 'La entidad lo reversa',
}

/** The customer brings the invoice: type its number or scan the QR printed on it. */
function FindInvoice({ onClose, onFound }: { onClose: () => void; onFound: (s: Sale) => void }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const find = async (raw: string) => {
    // The DIAN QR is a link with the CUFE (documentkey=…); a barcode reader types the number.
    const text = raw.trim()
    const cufe = /documentkey=([0-9a-f]{40,})/i.exec(text)?.[1] ?? /CUFE[:=]\s*([0-9a-f]{40,})/i.exec(text)?.[1]
    const value = cufe ?? text
    if (!value) return
    setBusy(true)
    try {
      const sale = await api.findSale(value)
      if (!sale) toast.error('No encontramos esa factura. Revisa el número completo, con su prefijo.')
      else if (sale.status === 'anulada') toast.error(`${sale.number} ya está anulada por completo`)
      else onFound(sale)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title="Hacer una devolución"
      size="sm"
      footer={
        <Button loading={busy} disabled={!code.trim()} onClick={() => find(code)}>
          Buscar
        </Button>
      }
    >
      <p className="mb-3 text-sm text-ink-soft">
        Escribe el número de la factura, tiquete o comprobante interno (ej. LG1234) o escanea el código QR que trae impreso. El sistema sabe si la venta fue electrónica (hace nota crédito ante la
        DIAN) o interna (devolución interna).
      </p>
      <div className="flex items-end gap-2">
        <Input className="flex-1" label="Número de la factura" value={code} onChange={e => setCode(e.target.value.toUpperCase())} onKeyDown={e => e.key === 'Enter' && find(code)} autoFocus />
        <ScanButton
          className="h-10"
          onCode={c => {
            setCode(c)
            find(c)
          }}
        />
      </div>
    </Modal>
  )
}

/** One button for the whole process: credit note, stock back, cash reversed, audit entry. */
function ReturnFlow({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const { user, branch, isOwner } = useCurrentUser()
  const alreadyReturned = (variantId: string) =>
    sale.creditNotes
      .flatMap(c => c.lines)
      .filter(l => l.variantId === variantId)
      .reduce((a, l) => a + l.qty, 0)
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(sale.lines.map(l => [l.variantId, sale.lines.length === 1 ? l.qty - alreadyReturned(l.variantId) : 0])))
  const [reason, setReason] = useState('')
  const [pin, setPin] = useState(false)
  const customers = useCustomers()
  const action = useAction(api.returnSale, [...moneyKeys, qk.products, qk.customers])
  const amount = sale.lines.reduce((a, l) => a + l.unitPrice * (qty[l.variantId] ?? 0), 0)
  // Electronic invoice or POS → credit note to the DIAN; internal sale → internal return only.
  const electronic = sale.docType !== 'interna'
  const kinds = sale.payments.map(p => (p.methodId === 'efectivo' ? 'efectivo' : staticData.paymentMethods.find(m => m.id === p.methodId)?.kind))
  const options: { value: RefundMethod; label: string }[] = [
    { value: 'efectivo', label: 'Efectivo de la caja' },
    { value: 'cuenta', label: 'Transferencia' },
    { value: 'saldo', label: 'Saldo a favor (cambio)' },
    ...(kinds.includes('fiado') ? [{ value: 'fiado' as const, label: 'Descontar del crédito' }] : []),
    ...(kinds.includes('entidad') ? [{ value: 'entidad' as const, label: 'Addi / Sistecrédito lo reversa' }] : []),
  ]
  const [method, setMethod] = useState<RefundMethod>(kinds.includes('fiado') ? 'fiado' : kinds.includes('entidad') ? 'entidad' : kinds[0] === 'efectivo' ? 'efectivo' : 'cuenta')
  const [accountId, setAccountId] = useState<string | null>(sale.payments.find(p => p.accountId)?.accountId ?? null)
  const [customerId, setCustomerId] = useState<string | null>(sale.customerId)
  const missing =
    amount <= 0
      ? 'Elige qué se devuelve'
      : reason.trim().length < 4
        ? 'Escribe el motivo'
        : method === 'cuenta' && !accountId
          ? 'Elige la cuenta'
          : method === 'saldo' && !customerId
            ? 'Elige el cliente que queda con el saldo'
            : null
  const run = async (approvedBy: string) => {
    try {
      const nc = await action.mutateAsync({
        saleId: sale.id,
        lines: Object.entries(qty)
          .filter(([, n]) => n > 0)
          .map(([variantId, n]) => ({ variantId, qty: n })),
        reason,
        approvedBy,
        userId: user!.id,
        branch,
        refund: [{ method, amount, accountId: method === 'cuenta' ? (accountId ?? undefined) : undefined }],
        customerId,
      })
      toast.success(
        `${electronic ? 'Nota crédito' : 'Devolución interna'} ${nc} generada. ${method === 'saldo' ? 'El cliente queda con saldo a favor para el cambio.' : 'Inventario y dinero actualizados.'}`,
      )
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={`Anular o devolver · ${sale.dianNumber ?? sale.number}`}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            {missing && <span className="mr-auto self-center text-sm text-ink-soft">{missing}</span>}
            <Button variant="danger" disabled={!!missing} loading={action.isPending} onClick={() => (isOwner ? run(user!.id) : setPin(true))}>
              {electronic ? 'Generar nota crédito' : 'Hacer devolución interna'} por {money(amount)}
            </Button>
          </>
        }
      >
        {electronic ? (
          <div className="mb-4 rounded-xl border border-lila-200 bg-lila-50 p-3 text-sm">
            <div className="font-bold text-lila-700">
              Esta venta tiene {sale.docType === 'pos' ? 'documento POS electrónico' : 'factura electrónica'}: se hará nota crédito electrónica ante la DIAN.
            </div>
            <div className="mt-0.5 text-ink-soft">Los productos vuelven al inventario y el dinero se reversa. Elige cuánto se devuelve de cada producto (todo = anulación total).</div>
          </div>
        ) : (
          <div className="mb-4 rounded-xl border border-line bg-muted p-3 text-sm">
            <div className="font-bold">Venta interna: se hará una devolución interna. No se envía nada a la DIAN.</div>
            <div className="mt-0.5 text-ink-soft">Los productos vuelven al inventario y el dinero se reversa. Elige cuánto se devuelve de cada producto (todo = devolución total).</div>
          </div>
        )}
        <div className="space-y-2">
          {sale.lines.map(l => {
            const max = l.qty - alreadyReturned(l.variantId)
            return (
              <div key={l.variantId} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold">{l.name}</div>
                  <div className="text-xs text-ink-soft">
                    Vendidos {l.qty} · {money(l.unitPrice)} c/u
                  </div>
                </div>
                <QtyInput
                  min={0}
                  max={max}
                  value={qty[l.variantId] ?? 0}
                  onChange={n => setQty(q => ({ ...q, [l.variantId]: n }))}
                  className="w-20 rounded-lg border border-line px-2 py-1 text-center font-bold tabular"
                />
              </div>
            )
          })}
        </div>
        <div className="mt-4">
          <Input label="Motivo" placeholder="Ej: producto defectuoso, cambio de tono, error de digitación…" value={reason} onChange={e => setReason(e.target.value)} />
        </div>
        <div className="mt-4">
          <span className="mb-1 block text-xs font-bold text-ink-soft">¿Cómo se le devuelve el dinero?</span>
          <Segmented value={method} onChange={setMethod} options={options} />
          {method === 'efectivo' && <p className="mt-2 text-xs text-ink-soft">Sale de la caja de {branchName[branch]} y aparece en el cierre.</p>}
          {method === 'cuenta' && (
            <Select className="mt-2" label="¿Desde qué cuenta se transfiere?" value={accountId} onChange={setAccountId} options={accountOptions(a => a.type !== 'tarjeta' && a.type !== 'caja')} />
          )}
          {method === 'saldo' && (
            <div className="mt-2">
              {!sale.customerId && (
                <Select
                  label="Cliente que queda con el saldo"
                  value={customerId}
                  onChange={setCustomerId}
                  options={(customers.data ?? []).map(c => ({ value: c.id, label: `${c.name} · ${c.docNumber}` }))}
                  placeholder="Elige el cliente"
                />
              )}
              {sale.customerId && (
                <p className="mt-2 text-sm font-bold">Queda a favor de {customers.data?.find(c => c.id === sale.customerId)?.name ?? 'el cliente de la factura'}</p>
              )}
              <p className="mt-2 text-xs text-ink-soft">Para un cambio: el valor queda a favor del cliente y en la caja lo usa con el medio de pago “Saldo a favor del cliente”.</p>
            </div>
          )}
          {method === 'fiado' && <p className="mt-2 text-xs text-ink-soft">Baja lo que el cliente debe de esta factura.</p>}
          {method === 'entidad' && <p className="mt-2 text-xs text-ink-soft">Addi o Sistecrédito reversan el crédito del cliente: lo que te deben de esta venta baja en el cruce.</p>}
        </div>
        {electronic && (
          <p className="mt-4 rounded-xl bg-lila-50 p-3 text-xs text-ink-soft">La nota crédito electrónica se envía a la DIAN referenciando {sale.cufe ? 'el CUFE de esta factura' : 'esta factura'}.</p>
        )}
      </Modal>
      <PinDialog
        open={pin}
        onClose={() => setPin(false)}
        action={`${electronic ? 'Nota crédito' : 'Devolución interna'} de ${money(amount)} sobre ${sale.number}`}
        onApproved={ownerId => {
          setPin(false)
          run(ownerId)
        }}
      />
    </>
  )
}
