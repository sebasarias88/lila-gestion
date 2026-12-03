import { useState } from 'react'
import { AlertOctagon, AlertTriangle, Info, Send } from 'lucide-react'
import { useAudit } from '@/lib/queries'
import { staticData } from '@/lib/backend'
import { branchName, dateTime } from '@/lib/format'
import type { AuditSeverity } from '@/lib/types'
import { Card, PageHeader, Segmented, SkeletonRows } from '@/components/ui'

const icon: Record<AuditSeverity, React.ReactNode> = {
  info: <Info className="size-4 text-lila-500" />,
  warning: <AlertTriangle className="size-4 text-warn" />,
  critical: <AlertOctagon className="size-4 text-bad" />,
}

export function AuditPage() {
  const audit = useAudit()
  const [filter, setFilter] = useState<'all' | 'alerts'>('all')
  const rows = (audit.data ?? []).filter(a => filter === 'all' || a.severity !== 'info')
  return (
    <>
      <PageHeader
        title="Auditoría"
        subtitle="Todo lo que pasa en el sistema: quién, qué, cuándo y en qué sede. Nadie lo puede borrar ni editar, ni siquiera la dueña."
        actions={
          <Segmented
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'Todo' },
              { value: 'alerts', label: 'Solo alertas' },
            ]}
          />
        }
      />
      <div className="mb-4 flex items-center gap-2 rounded-2xl bg-lila-50 px-4 py-3 text-sm">
        <Send className="size-4 text-lila-600" /> Las alertas amarillas y rojas también le llegan a la dueña por Telegram en el momento.
      </div>
      <Card>
        {audit.isLoading ? (
          <SkeletonRows rows={8} />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map(a => (
              <li key={a.id} className="flex items-start gap-3 px-4 py-3">
                <div className="mt-0.5 shrink-0">{icon[a.severity]}</div>
                <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-start sm:gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-bold">{a.action}</div>
                    <div className="text-sm text-ink-soft">{a.detail}</div>
                  </div>
                  <div className="shrink-0 text-xs text-ink-soft sm:text-right">
                    <div className="font-bold text-ink">{staticData.users.find(u => u.id === a.userId)?.name}</div>
                    <div>
                      {a.branch ? branchName[a.branch] + ' · ' : ''}
                      {dateTime(a.at)}
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}
