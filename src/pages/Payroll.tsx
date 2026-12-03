import { useState } from 'react'
import toast from 'react-hot-toast'
import { BadgeCheck, Pencil, Plus, Send, UsersRound } from 'lucide-react'
import { api, mode } from '@/lib/backend'
import { qk, useAction, usePayroll } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { branchName, dateOnly, money } from '@/lib/format'
import { Badge, Button, Card, Input, Modal, PageHeader, Segmented, SkeletonRows, Table } from '@/components/ui'
import type { BranchId, Employee } from '@/lib/types'

const currentPeriod = () => {
  const s = new Date().toLocaleDateString('es-CO', { month: 'long', year: 'numeric' }).replace(' de ', ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function PayrollPage() {
  const { user } = useCurrentUser()
  const payroll = usePayroll()
  const run = useAction((period: string) => api.runPayroll(period, user!.id), [qk.payroll, qk.expenses, qk.audit])
  const period = currentPeriod()
  const sent = payroll.data?.runs.some(r => r.period === period)
  const [editing, setEditing] = useState<Employee | 'new' | null>(null)

  return (
    <>
      {editing && <EmployeeModal initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <PageHeader
        title="Nómina electrónica"
        subtitle="El documento soporte de nómina de cada empleado se envía a la DIAN con el mismo proveedor de la facturación, y queda registrado como gasto."
        actions={
          <Button
            icon={<Send className="size-4" />}
            disabled={sent}
            loading={run.isPending}
            onClick={async () => {
              await run.mutateAsync(period)
              toast.success(mode === "demo" ? `Nómina de ${period} enviada y aceptada por la DIAN` : `Nómina de ${period} liquidada y registrada como gasto`)
            }}
          >
            {sent ? `${period} ya enviada` : `Enviar nómina de ${period}`}
          </Button>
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
                <td className="px-4 py-3 font-bold">{r.period}</td>
                <td className="px-4 py-3">{payroll.data?.employees.find(e => e.id === r.employeeId)?.name}</td>
                <td className="px-4 py-3 text-right tabular">{money(r.devengado)}</td>
                <td className="px-4 py-3 text-right text-bad tabular">−{money(r.deducciones)}</td>
                <td className="px-4 py-3 text-right font-extrabold tabular">{money(r.neto)}</td>
                <td className="px-4 py-3">
                  <Badge tone="ok">
                    <BadgeCheck className="size-3" /> Aceptada · CUNE {r.cune?.slice(0, 8)}…
                  </Badge>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      <p className="mt-3 text-xs text-ink-soft">Valores de ejemplo. Los aportes, prestaciones y novedades los define la contadora; el sistema genera y envía el documento.</p>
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
        <Input label="Auxilio de transporte" inputMode="numeric" value={e.transportAid ? e.transportAid.toLocaleString('es-CO') : ''} onChange={x => setE({ ...e, transportAid: num(x.target.value) })} />
        <Input label="Fecha de ingreso" type="date" value={e.startDate.slice(0, 10)} onChange={x => setE({ ...e, startDate: x.target.value })} />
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
