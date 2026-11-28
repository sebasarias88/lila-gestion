import { useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { AlertTriangle, CheckCircle2, FileUp, Loader2, PackageOpen, Upload } from 'lucide-react'
import { Badge, Button, Card, PageHeader } from '@/components/ui'

type FileInfo = { name: string; rows: number; columns: string[] }

const SAMPLE = {
  products: 1801,
  priceLists: ['DETAL', 'DISTRIBUIDOR'],
  warehouses: ['ARMENIA', 'ARMENIA 2 (sede cerrada)', 'QUIMBAYA'],
  receivables: { docs: 12, total: 1903185 },
  payables: { docs: 10, total: 17131120 },
}

/** Reads the header and counts rows of a CSV exported from Alegra (Excel → Guardar como CSV). */
async function readCsv(file: File): Promise<FileInfo> {
  const text = await file.text()
  const lines = text.split(/\r?\n/).filter(l => l.trim())
  const sep = (lines[0]?.match(/;/g)?.length ?? 0) > (lines[0]?.match(/,/g)?.length ?? 0) ? ';' : ','
  return {
    name: file.name,
    rows: Math.max(0, lines.length - 1),
    columns: (lines[0] ?? '')
      .split(sep)
      .map(c => c.replace(/"/g, '').trim())
      .slice(0, 12),
  }
}

const checks = [
  { tone: 'ok' as const, title: 'Variantes agrupadas', text: 'Alegra guarda cada tono o aroma como un ítem aparte ("ACEITE EOS / PINK CHAMPAGNE"). Se agrupan en un solo producto con sus variantes.' },
  { tone: 'ok' as const, title: 'Precios con IVA', text: 'Alegra guarda los precios sin IVA (ej. $35.294). Se convierten al precio final que ve el cliente ($42.000).' },
  {
    tone: 'warn' as const,
    title: 'Productos con impuesto "Ninguno"',
    text: 'Algunos productos no tienen IVA configurado (ej. Aceite EOS). Quedan con 19% por defecto y la lista va a la contadora para confirmar.',
  },
  {
    tone: 'ok' as const,
    title: 'Códigos de barras',
    text: 'En Alegra están en Campos adicionales → "Código de barras" (no en Referencia). Se importan desde ese campo. Los productos que no tengan se pueden escanear después o se les genera etiqueta.',
  },
  { tone: 'warn' as const, title: 'Bodega ARMENIA 2', text: 'La sede cerró. Sus existencias se suman a Armenia (confírmalo con Diana).' },
  {
    tone: 'ok' as const,
    title: 'Fiados y cuentas por pagar',
    text: `${SAMPLE.receivables.docs} fiados por $1.903.185 y ${SAMPLE.payables.docs} cuentas por pagar a proveedores por $17.131.120 entran con su saldo.`,
  },
]

export function ImportAlegraPage() {
  const ref = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<FileInfo[]>([])
  const [step, setStep] = useState<'upload' | 'review' | 'importing' | 'done'>('upload')
  const [progress, setProgress] = useState(0)

  const run = () => {
    setStep('importing')
    let p = 0
    const t = setInterval(() => {
      p += 7 + Math.random() * 9
      setProgress(Math.min(100, Math.round(p)))
      if (p >= 100) {
        clearInterval(t)
        setStep('done')
        toast.success('Importación terminada')
      }
    }, 220)
  }

  return (
    <>
      <PageHeader title="Traer los datos de Alegra" subtitle="Productos, precios, existencias por sede, clientes y saldos pendientes. Para que Diana no empiece de cero el día que apague Alegra." />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_380px]">
        <Card className="p-4 sm:p-5">
          {step === 'upload' && (
            <div className="space-y-4">
              <div className="rounded-2xl border-2 border-dashed border-lila-200 p-4 text-center sm:p-8">
                <FileUp className="mx-auto mb-2 size-8 text-lila-500" />
                <div className="font-bold">Sube los archivos exportados de Alegra</div>
                <p className="mx-auto mt-1 max-w-md text-sm text-ink-soft">Ítems de venta, Contactos y Cuentas por cobrar. En Alegra se exportan a Excel; guárdalos como CSV.</p>
                <input
                  ref={ref}
                  type="file"
                  accept=".csv,.txt"
                  multiple
                  hidden
                  onChange={async e => {
                    const list = Array.from(e.target.files ?? [])
                    setFiles(await Promise.all(list.map(readCsv)))
                    e.target.value = ''
                  }}
                />
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <Button variant="secondary" icon={<Upload className="size-4" />} onClick={() => ref.current?.click()}>
                    Elegir archivos
                  </Button>
                  <Button icon={<PackageOpen className="size-4" />} onClick={() => setStep('review')}>
                    Usar los datos de la cuenta de Alegra
                  </Button>
                </div>
              </div>
              {files.map(f => (
                <div key={f.name} className="rounded-xl bg-muted p-3 text-sm">
                  <div className="font-bold">
                    {f.name} · {f.rows.toLocaleString('es-CO')} filas
                  </div>
                  <div className="text-xs text-ink-soft">Columnas: {f.columns.join(', ')}</div>
                </div>
              ))}
              {files.length > 0 && <Button onClick={() => setStep('review')}>Revisar antes de importar</Button>}
            </div>
          )}
          {step === 'review' && (
            <div className="space-y-3">
              <div className="font-extrabold">Revisión antes de importar</div>
              {checks.map(c => (
                <div key={c.title} className="flex gap-3 rounded-xl border border-line p-3 text-sm">
                  {c.tone === 'ok' ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-ok" /> : <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warn" />}
                  <div>
                    <div className="font-bold">{c.title}</div>
                    <div className="text-ink-soft">{c.text}</div>
                  </div>
                </div>
              ))}
              <div className="flex gap-2 pt-2">
                <Button variant="secondary" onClick={() => setStep('upload')}>
                  Volver
                </Button>
                <Button onClick={run}>Importar todo</Button>
              </div>
            </div>
          )}
          {step === 'importing' && (
            <div className="py-10 text-center">
              <Loader2 className="mx-auto mb-3 size-8 animate-spin text-lila-600" />
              <div className="font-bold">Importando… {progress}%</div>
              <div className="mx-auto mt-3 h-2.5 max-w-sm rounded-full bg-muted">
                <div className="h-full rounded-full bg-lila-500 transition-all" style={{ width: `${progress}%` }} />
              </div>
            </div>
          )}
          {step === 'done' && (
            <div className="py-10 text-center">
              <CheckCircle2 className="mx-auto mb-3 size-10 text-ok" />
              <div className="text-lg font-extrabold">Listo para apagar Alegra</div>
              <p className="mx-auto mt-1 max-w-sm text-sm text-ink-soft">En el demo no se reemplazan los datos de prueba. En el sistema real, aquí ya estaría todo su catálogo, clientes y saldos.</p>
            </div>
          )}
        </Card>
        <Card className="space-y-3 p-4 text-sm sm:p-5">
          <div className="font-extrabold">Lo que hay hoy en Alegra</div>
          <div className="flex justify-between">
            <span>Productos activos</span>
            <b>{SAMPLE.products.toLocaleString('es-CO')}</b>
          </div>
          <div className="flex justify-between">
            <span>Listas de precios</span>
            <span>{SAMPLE.priceLists.join(' y ')}</span>
          </div>
          <div>
            <span>Bodegas</span>
            <div className="mt-1 flex flex-wrap gap-1">
              {SAMPLE.warehouses.map(w => (
                <Badge key={w}>{w}</Badge>
              ))}
            </div>
          </div>
          <div className="flex justify-between">
            <span>Fiados por cobrar</span>
            <b>$1.903.185</b>
          </div>
          <div className="flex justify-between">
            <span>Por pagar a proveedores</span>
            <b>$17.131.120</b>
          </div>
          <p className="text-xs text-ink-soft">Tomado de la revisión de la cuenta de Alegra (27 nov 2026).</p>
        </Card>
      </div>
    </>
  )
}
