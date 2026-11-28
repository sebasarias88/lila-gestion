import toast from 'react-hot-toast'
import { BadgeCheck, Send, UsersRound } from 'lucide-react'
import { api } from '@/lib/mock/db'
import { qk, useAction, usePayroll } from '@/lib/queries'
import { useCurrentUser } from '@/lib/session'
import { branchName, dateOnly, money } from '@/lib/format'
import { Badge, Button, Card, PageHeader, SkeletonRows, Table } from '@/components/ui'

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

  return (
    <>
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
              toast.success(`Nómina de ${period} enviada y aceptada por la DIAN`)
            }}
          >
            {sent ? `${period} ya enviada` : `Enviar nómina de ${period}`}
          </Button>
        }
      />
      <Card className="mb-4">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3 font-extrabold">
          <UsersRound className="size-5 text-lila-600" /> Empleados con contrato
        </div>
        {payroll.isLoading ? (
          <SkeletonRows rows={2} />
        ) : (
          <Table head={['Empleado', 'Documento', 'Sede', 'Salario', 'Auxilio de transporte', 'Desde']}>
            {payroll.data?.employees.map(e => (
              <tr key={e.id}>
                <td className="px-4 py-3 font-bold">{e.name}</td>
                <td className="px-4 py-3">CC {e.docNumber}</td>
                <td className="px-4 py-3">{branchName[e.branch]}</td>
                <td className="px-4 py-3 text-right tabular">{money(e.salary)}</td>
                <td className="px-4 py-3 text-right tabular">{money(e.transportAid)}</td>
                <td className="px-4 py-3 text-ink-soft">{dateOnly(e.startDate)}</td>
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
