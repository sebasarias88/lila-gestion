import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { CheckCircle2, ShieldAlert, XCircle } from 'lucide-react'
import { api, staticData } from '@/lib/backend'
import { qk, useAction, useCreditMovements, useCustomers, useSales } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { branchName, dateTime, money } from '@/lib/format'
import { transferItems, type TransferItem } from '@/lib/transfers'
import { Badge, Button, Card, Input, Modal, Segmented, SkeletonRows, Table } from '@/components/ui'

/** Every transfer of a sale or a payment on credit, with its verification state. */
export function useTransfers() {
  const sales = useSales()
  const credit = useCreditMovements()
  const items = useMemo(() => transferItems(sales.data ?? [], credit.data ?? [], staticData.paymentMethods), [sales.data, credit.data])
  return { items, pending: items.filter(i => !i.check), isLoading: sales.isLoading || credit.isLoading }
}

const methodName = (id: string) => staticData.paymentMethods.find(m => m.id === id)?.name ?? id
const accountName = (id: string | null) => staticData.accounts.find(a => a.id === id)?.name ?? ''
const userName = (id: string | undefined) => staticData.users.find(u => u.id === id)?.name ?? ''

/**
 * "Transferencias por verificar": nothing paid by Nequi, Daviplata, Bre-B key or bank transfer counts as
 * received until the owner or the accountant sees it in the bank. A screenshot is never proof.
 */
export function TransferChecks() {
  const { user } = useCurrentUser()
  const customers = useCustomers()
  const { items, pending, isLoading } = useTransfers()
  const [show, setShow] = useState<'pendientes' | 'no_recibidas' | 'verificadas'>('pendientes')
  const [rejecting, setRejecting] = useState<TransferItem | null>(null)
  const [note, setNote] = useState('')
  const verify = useAction(
    (v: { item: TransferItem; status: 'verificada' | 'no_recibida'; note?: string }) =>
      api.verifyTransfer({ kind: v.item.kind, id: v.item.id, index: v.item.index, status: v.status, note: v.note }, user!.id),
    [qk.sales, qk.credit, qk.audit],
  )
  const missing = items.filter(i => i.check?.status === 'no_recibida')
  const rows = show === 'pendientes' ? pending : show === 'no_recibidas' ? missing : items.filter(i => i.check?.status === 'verificada').slice(0, 100)
  const customerName = (id: string | null) => (id ? (customers.data?.find(c => c.id === id)?.name ?? '') : 'Consumidor final')
  const keyOf = (i: TransferItem) => `${i.kind}-${i.id}-${i.index}`

  const confirm = async (item: TransferItem) => {
    try {
      await verify.mutateAsync({ item, status: 'verificada' })
      toast.success(`${item.ref}: transferencia de ${money(item.amount)} verificada`)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <Card className="mb-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line p-4">
        <div>
          <div className="flex items-center gap-2 font-extrabold">
            <ShieldAlert className="size-5 text-lila-600" /> Transferencias por verificar
          </div>
          <div className="text-sm text-ink-soft">Revisa en el banco o la app que cada transferencia sí entró. Un pantallazo no es prueba: solo cuenta cuando aparece en la cuenta.</div>
        </div>
        <Segmented
          value={show}
          onChange={setShow}
          options={[
            { value: 'pendientes', label: `Por verificar (${pending.length})` },
            { value: 'no_recibidas', label: `No entraron (${missing.length})` },
            { value: 'verificadas', label: 'Verificadas' },
          ]}
        />
      </div>
      {pending.length > 0 && show === 'pendientes' && (
        <div className="border-b border-line bg-warn-soft px-4 py-2 text-sm">
          Falta verificar <b className="tabular">{money(pending.reduce((a, i) => a + i.amount, 0))}</b> en {pending.length} transferencias.
        </div>
      )}
      {isLoading ? (
        <SkeletonRows rows={4} />
      ) : !rows.length ? (
        <p className="p-4 text-sm text-ink-soft">
          {show === 'pendientes' ? 'Todo verificado. 🎉' : show === 'no_recibidas' ? 'Ninguna transferencia quedó sin entrar.' : 'Todavía no hay transferencias verificadas.'}
        </p>
      ) : (
        <Table head={['Fecha', 'Documento', 'Cliente', 'Medio', 'Recibió', 'Valor', show === 'pendientes' ? '' : 'Revisión']}>
          {rows.map(i => (
            <tr key={keyOf(i)}>
              <td className="cell-short px-4 py-3 text-ink-soft">{dateTime(i.at)}</td>
              <td className="px-4 py-3">
                <div className="font-bold">{i.ref}</div>
                <div className="text-xs text-ink-soft">
                  {i.kind === 'venta' ? 'Venta' : 'Abono a crédito'} · {branchName[i.branch]}
                </div>
              </td>
              <td className="px-4 py-3">{customerName(i.customerId)}</td>
              <td className="px-4 py-3">
                {methodName(i.methodId)}
                {accountName(i.accountId) && <div className="text-xs text-ink-soft">Entra a {accountName(i.accountId)}</div>}
              </td>
              <td className="px-4 py-3">{userName(i.userId)}</td>
              <td className="px-4 py-3 text-right font-extrabold tabular">{money(i.amount)}</td>
              <td className="px-4 py-3">
                {!i.check ? (
                  <div className="flex justify-end gap-1">
                    <Button
                      size="sm"
                      icon={<CheckCircle2 className="size-4" />}
                      loading={verify.isPending && verify.variables?.item === i && verify.variables.status === 'verificada'}
                      onClick={() => confirm(i)}
                    >
                      Sí entró
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      icon={<XCircle className="size-4" />}
                      onClick={() => {
                        setNote('')
                        setRejecting(i)
                      }}
                    >
                      No entró
                    </Button>
                  </div>
                ) : (
                  <div className="text-xs">
                    {i.check.status === 'verificada' ? <Badge tone="ok">Verificada</Badge> : <Badge tone="bad">No entró</Badge>}
                    <div className="mt-0.5 text-ink-soft">
                      {userName(i.check.by)} · {dateTime(i.check.at)}
                    </div>
                    {i.check.note && <div className="text-ink-soft">{i.check.note}</div>}
                  </div>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {rejecting && (
        <Modal
          open
          onClose={() => setRejecting(null)}
          title={`La transferencia de ${rejecting.ref} no entró`}
          size="sm"
          footer={
            <Button
              variant="danger"
              disabled={note.trim().length < 4}
              loading={verify.isPending}
              onClick={async () => {
                try {
                  await verify.mutateAsync({ item: rejecting, status: 'no_recibida', note })
                  toast.error(`${rejecting.ref}: quedó marcada como NO recibida y se avisó como alerta`)
                  setRejecting(null)
                } catch (e) {
                  toast.error((e as Error).message)
                }
              }}
            >
              Marcar como no recibida
            </Button>
          }
        >
          <p className="mb-3 text-sm text-ink-soft">
            {methodName(rejecting.methodId)} por {money(rejecting.amount)} · recibió {userName(rejecting.userId)}. Queda como alerta para hablar con el cliente y con quien hizo la venta.
          </p>
          <Input label="¿Qué pasó?" placeholder="Ej: no aparece en Nequi, el comprobante era falso…" value={note} onChange={e => setNote(e.target.value)} autoFocus />
        </Modal>
      )}
    </Card>
  )
}
