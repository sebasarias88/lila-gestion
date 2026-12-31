import { useState } from 'react'
import toast from 'react-hot-toast'
import { BadgeCheck, Pencil, Plus, RefreshCw, Send, UsersRound } from 'lucide-react'
import { api, mode } from '@/lib/backend'
import { qk, moneyKeys, useAction, usePayroll } from '@/lib/queries'
import { accountName, accountOptions } from './Suppliers'
import { useCurrentUser } from '@/lib/session'
import { branchName, dateOnly, money } from '@/lib/format'
import { Badge, Button, Card, Input, Modal, PageHeader, Segmented, Select, SkeletonRows, Table } from '@/components/ui'
import type { BranchId, Employee } from '@/lib/types'

/** Periods are stored as YYYY-MM; older demo data keeps its written name. */
const periodKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
export const periodName = (p: string) => {
  if (!/^\d{4}-\d{2}$/.test(p)) return p
  const s = new Date(`${p}-15T12:00:00`).toLocaleDateString('es-CO', { month: 'long', year: 'numeric' }).replace(' de ', ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function PayrollPage() {
  const { user } = useCurrentUser()
  const payroll = usePayroll()
  const now = new Date()
  const periods = [periodKey(now), periodKey(new Date(now.getFullYear(), now.getMonth() - 1, 1))]
  const [period, setPeriod] = useState(periods[0])
  const [accountId, setAccountId] = useState<string | null>('bancolombia')
  const run = useAction((p: string) => api.runPayroll(p, user!.id, accountId ?? 'bancolombia'), [qk.payroll, qk.expenses, qk.audit, ...moneyKeys])
  const resend = useAction((p: string) => api.sendPayroll(p), [qk.payroll, qk.audit])
  const runs = payroll.data?.runs.filter(r => r.period === period) ?? []
  const sent = runs.length > 0 && runs.length >= (payroll.data?.employees.length ?? 0)
  const pending = runs.filter(r => r.status !== 'aceptada').length
  const [editing, setEditing] = useState<Employee | 'new' | null>(null)

  return (
    <>
      {editing && <EmployeeModal initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <PageHeader
        title="Nómina electrónica"
        subtitle="El documento soporte de nómina de cada empleado se envía a la DIAN con el mismo proveedor de la facturación, y queda registrado como gasto."
        actions={
          <>
            <Segmented value={period} onChange={setPeriod} options={periods.map(p => ({ value: p, label: periodName(p) }))} />
            {!sent && <Select className="w-56" value={accountId} onChange={setAccountId} options={accountOptions(a => a.type !== 'tarjeta')} placeholder="¿De qué cuenta se paga?" />}
            {pending > 0 && (
              <Button
                variant="secondary"
                icon={<RefreshCw className="size-4" />}
                loading={resend.isPending}
                onClick={async () => {
                  try {
                    const n = await resend.mutateAsync(period)
                    toast.success(n ? `${n} documentos aceptados por la DIAN` : 'Siguen pendientes: el proveedor todavía no está conectado')
                  } catch (e) {
                    toast.error((e as Error).message)
                  }
                }}
              >
                Reenviar {pending} pendientes
              </Button>
            )}
            <Button
              icon={<Send className="size-4" />}
              disabled={sent || !accountId}
              loading={run.isPending}
              onClick={async () => {
                try {
                  const n = await run.mutateAsync(period)
                  toast.success(
                    mode === 'demo' || n
                      ? `Nómina de ${periodName(period)} liquidada, pagada desde ${accountName(accountId)} y enviada a la DIAN`
                      : `Nómina de ${periodName(period)} liquidada; los documentos quedan pendientes hasta conectar el proveedor`,
                  )
                } catch (e) {
                  toast.error((e as Error).message)
                }
              }}
            >
              {sent ? `${periodName(period)} ya liquidada` : `Liquidar y enviar ${periodName(period)}`}
            </Button>
          </>
        }
      />
      <Card className="mb-4">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3 font-extrabold">
          <UsersRound className="size-5 text-lila-600" /> Empleados con contrato
          <Button size="sm" variant="secondary" className="ml-auto" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
            Agregar
          </Button>
        </div>
        {payroll.isLoading ? (
          <SkeletonRows rows={2} />
        ) : (
          <Table head={['Empleado', 'Documento', 'Sede', 'Salario', 'Auxilio de transporte', 'Desde', '']}>
            {payroll.data?.employees.map(e => (
              <tr key={e.id}>
                <td className="px-4 py-3 font-bold">{e.name}</td>
                <td className="px-4 py-3">CC {e.docNumber}</td>
                <td className="px-4 py-3">{branchName[e.branch]}</td>
                <td className="px-4 py-3 text-right tabular">{money(e.salary)}</td>
                <td className="px-4 py-3 text-right tabular">{money(e.transportAid)}</td>
                <td className="px-4 py-3 text-ink-soft">{dateOnly(e.startDate)}</td>
                <td className="px-4 py-3">
                  <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={() => setEditing(e)}>
                    Editar
                  </Button>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <Card>
        <div className="border-b border-line px-4 py-3 font-extrabold">Documentos enviados</div>
        {payroll.isLoading ? (
          <SkeletonRows rows={2} />
        ) : (
          <Table head={['Periodo', 'Empleado', 'Devengado', 'Deducciones', 'Neto pagado', 'DIAN']}>
            {payroll.data?.runs.map(r => (
              <tr key={r.id}>
                <td className="px-4 py-3 font-bold">
                  {periodName(r.period)}
                  {r.accountId && <div className="text-xs font-normal text-ink-soft">Pagada desde {accountName(r.accountId)}</div>}
                </td>
                <td className="px-4 py-3">{payroll.data?.employees.find(e => e.id === r.employeeId)?.name}</td>
                <td className="px-4 py-3 text-right tabular">{money(r.devengado)}</td>
                <td className="px-4 py-3 text-right text-bad tabular">−{money(r.deducciones)}</td>
                <td className="px-4 py-3 text-right font-extrabold tabular">{money(r.neto)}</td>
                <td className="px-4 py-3">
                  {r.status === 'aceptada' ? (
                    <Badge tone="ok">
                      <BadgeCheck className="size-3" /> Aceptada · CUNE {r.cune?.slice(0, 8)}…
                    </Badge>
                  ) : (
                    <Badge tone={r.status === 'rechazada' ? 'bad' : 'warn'}>{r.status === 'rechazada' ? `Rechazada: ${r.dianMessage ?? ''}` : 'Pendiente de envío'}</Badge>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <p className="mt-3 text-xs text-ink-soft">
        El sistema liquida salario + auxilio de transporte − 4% salud − 4% pensión. Horas extra, incapacidades, vacaciones y prestaciones las revisa la contadora antes de enviar; el documento soporte
        va a la DIAN con el mismo proveedor de la facturación.
      </p>
    </>
  )
}

function EmployeeModal({ initial, onClose }: { initial: Employee | null; onClose: () => void }) {
  const { user } = useCurrentUser()
  const [e, setE] = useState<Employee>(initial ?? { id: '', name: '', docNumber: '', branch: 'armenia', salary: 0, transportAid: 0, startDate: new Date().toISOString().slice(0, 10) })
  const save = useAction(() => api.saveEmployee(e, user!.id), [qk.payroll, qk.audit])
  const num = (v: string) => Number(v.replace(/\D/g, '')) || 0
  return (
    <Modal
      open
      onClose={onClose}
      title={initial ? `Editar · ${initial.name}` : 'Nuevo empleado'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={save.isPending}
            disabled={!e.name.trim() || !e.docNumber || !e.salary}
            onClick={async () => {
              try {
                await save.mutateAsync(undefined)
                toast.success('Empleado guardado')
                onClose()
              } catch (err) {
                toast.error((err as Error).message)
              }
            }}
          >
            Guardar
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Nombre completo" value={e.name} onChange={x => setE({ ...e, name: x.target.value })} />
        <Input label="Cédula" inputMode="numeric" value={e.docNumber} onChange={x => setE({ ...e, docNumber: x.target.value.replace(/\D/g, '') })} />
        <Input label="Salario mensual" inputMode="numeric" value={e.salary ? e.salary.toLocaleString('es-CO') : ''} onChange={x => setE({ ...e, salary: num(x.target.value) })} />
        <Input
          label="Auxilio de transporte"
          inputMode="numeric"
          value={e.transportAid ? e.transportAid.toLocaleString('es-CO') : ''}
          onChange={x => setE({ ...e, transportAid: num(x.target.value) })}
        />
        <Input label="Fecha de ingreso" type="date" value={e.startDate.slice(0, 10)} onChange={x => setE({ ...e, startDate: x.target.value })} />
        <Input label="Dirección de residencia" value={e.address ?? ''} onChange={x => setE({ ...e, address: x.target.value })} placeholder="Para la nómina electrónica" />
        <Select
          label="Tipo de contrato"
          value={e.contractType ?? '2'}
          onChange={v => setE({ ...e, contractType: v as Employee['contractType'] })}
          options={[
            { value: '2', label: 'Término indefinido' },
            { value: '1', label: 'Término fijo' },
            { value: '3', label: 'Obra o labor' },
            { value: '4', label: 'Aprendizaje' },
            { value: '5', label: 'Prácticas o pasantías' },
          ]}
        />
        <Select
          label="Cómo se le paga"
          value={e.payMethod ?? 'efectivo'}
          onChange={v => setE({ ...e, payMethod: v as Employee['payMethod'] })}
          options={[
            { value: 'efectivo', label: 'Efectivo' },
            { value: 'transferencia', label: 'Transferencia a su cuenta' },
          ]}
        />
        {e.payMethod === 'transferencia' && (
          <>
            <Input label="Banco o billetera" value={e.bankName ?? ''} onChange={x => setE({ ...e, bankName: x.target.value })} placeholder="Ej.: Bancolombia, Nequi" />
            <Select
              label="Tipo de cuenta"
              value={e.accountType ?? '2'}
              onChange={v => setE({ ...e, accountType: v as Employee['accountType'] })}
              options={[
                { value: '2', label: 'Ahorros' },
                { value: '3', label: 'Corriente' },
                { value: '1', label: 'Nómina' },
              ]}
            />
            <Input label="Número de cuenta" inputMode="numeric" value={e.accountNumber ?? ''} onChange={x => setE({ ...e, accountNumber: x.target.value.replace(/\D/g, '') })} />
          </>
        )}
        <div>
          <div className="mb-1 text-sm font-bold">Sede</div>
          <Segmented<BranchId>
            value={e.branch}
            onChange={branch => setE({ ...e, branch })}
            options={[
              { value: 'armenia', label: 'Armenia' },
              { value: 'quimbaya', label: 'Quimbaya' },
            ]}
          />
        </div>
      </div>
    </Modal>
  )
}
