import { FileCheck2 } from 'lucide-react'
import { Segmented } from '@/components/ui'
import { useBookScope } from './useBooks'

type Scope = 'todos' | 'electronicos'

/** Switch between the real business and only the documents transmitted to the DIAN. */
export function ScopeToggle() {
  const { electronicOnly, setElectronicOnly } = useBookScope()
  return (
    <Segmented<Scope>
      value={electronicOnly ? 'electronicos' : 'todos'}
      onChange={v => setElectronicOnly(v === 'electronicos')}
      options={[
        { value: 'todos', label: 'Todos los documentos' },
        { value: 'electronicos', label: 'Solo electrónicos' },
      ]}
    />
  )
}

export function ScopeBanner({ hidden }: { hidden: number }) {
  const electronicOnly = useBookScope(s => s.electronicOnly)
  if (!electronicOnly) return null
  return (
    <div className="mb-4 flex items-start gap-2 rounded-2xl border border-lila-200 bg-lila-50 p-4 text-sm">
      <FileCheck2 className="mt-0.5 size-4 shrink-0 text-lila-600" />
      <div>
        <b>Vista de documentos electrónicos:</b> solo lo que se transmitió a la DIAN. Se dejaron por fuera {hidden} ventas sin documento electrónico. La caja, los bancos y la utilidad reales del
        negocio están en <b>Todos los documentos</b>.
      </div>
    </div>
  )
}
