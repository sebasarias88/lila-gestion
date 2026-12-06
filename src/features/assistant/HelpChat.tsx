import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useRouterState } from '@tanstack/react-router'
import { Bot, Send, Sparkles } from 'lucide-react'
import { useCurrentUser } from '@/lib/session'
import { Button, Sheet, cx } from '@/components/ui'

export type ChatMessage = { role: 'user' | 'assistant'; content: string }

const SCREENS: Record<string, string> = {
  '/panel': 'Panel',
  '/caja': 'Vender',
  '/ventas': 'Ventas',
  '/cotizaciones': 'Cotizaciones',
  '/cierre': 'Caja y cierre',
  '/clientes': 'Clientes y fiados',
  '/inventario': 'Inventario',
  '/traslados': 'Traslados',
  '/compras': 'Compras',
  '/por-cobrar': 'Addi y Sistecrédito',
  '/gastos': 'Gastos',
  '/auditoria': 'Auditoría',
  '/pedidos-web': 'Pedidos web',
  '/conteos': 'Conteos',
  '/sugerido': 'Sugerido de compra',
  '/bancos': 'Bancos',
  '/nomina': 'Nómina electrónica',
  '/reportes': 'Reportes',
  '/impuestos': 'Impuestos',
  '/contabilidad': 'Contabilidad',
  '/importar': 'Traer datos de Alegra',
  '/configuracion': 'Configuración',
}

/** Quick questions per role, so nobody has to think how to start. */
const SUGGESTIONS: Record<'owner' | 'seller' | 'accountant', string[]> = {
  owner: ['¿Cómo sé cuánto me consigna Addi esta semana?', '¿Cómo ingreso una factura de un proveedor?', '¿Dónde veo cuánto IVA voy a pagar?', '¿Cómo veo para dónde se fue un producto?'],
  seller: ['¿Cómo cobro con dos medios de pago?', '¿Cómo hago una devolución?', '¿Cómo recibo un traslado?', '¿Cómo cierro la caja?'],
  accountant: ['¿Cómo registro un pago a un proveedor?', '¿Dónde veo el saldo de cada cuenta?', '¿Cómo descargo el paquete contable del mes?', '¿Cómo hago el cruce con Sistecrédito?'],
}

async function askAssistant(input: { messages: ChatMessage[]; screen: string; name: string; role: string; branch: string }) {
  const res = await fetch('/api/assistant', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...input, messages: input.messages.slice(-10) }),
  })
  const data = (await res.json().catch(() => ({}))) as { reply?: string; remaining?: number; error?: string }
  if (!res.ok || !data.reply) throw new Error(data.error ?? 'El asistente no está disponible en esta versión del demo.')
  return { reply: data.reply, remaining: data.remaining ?? null }
}

/** **bold** inside a line, without ever rendering HTML from the model. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
      <strong key={i} className="font-bold text-ink">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  )
}

/** Minimal Markdown: paragraphs, numbered and bulleted lists, bold. */
function Answer({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  const flush = () => {
    if (!list) return
    const Tag = list.ordered ? 'ol' : 'ul'
    blocks.push(
      <Tag key={blocks.length} className={cx('flex flex-col gap-1 pl-5', list.ordered ? 'list-decimal' : 'list-disc')}>
        {list.items.map((item, i) => (
          <li key={i}>{inline(item)}</li>
        ))}
      </Tag>,
    )
    list = null
  }
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    const ordered = /^\d+[.)]\s+(.*)$/.exec(line)
    const bullet = /^[-*•]\s+(.*)$/.exec(line)
    if (ordered || bullet) {
      const isOrdered = Boolean(ordered)
      if (list && list.ordered !== isOrdered) flush()
      list ??= { ordered: isOrdered, items: [] }
      list.items.push(((ordered ?? bullet)?.[1] ?? '').trim())
      continue
    }
    flush()
    if (line) blocks.push(<p key={blocks.length}>{inline(line.replace(/^#+\s*/, ''))}</p>)
  }
  flush()
  return <div className="flex flex-col gap-2">{blocks}</div>
}

export function HelpChat({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, branch, isOwner } = useCurrentUser()
  const path = useRouterState({ select: s => s.location.pathname })
  const screen = SCREENS[path] ?? path
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [remaining, setRemaining] = useState<number | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const endRef = useRef<HTMLDivElement>(null)

  const ask = useMutation({
    mutationFn: askAssistant,
    onSuccess: ({ reply, remaining: left }) => {
      setMessages(current => [...current, { role: 'assistant', content: reply }])
      setRemaining(left)
    },
    onError: (error, input) => {
      // The question goes back to the box so it can be sent again.
      setMessages(input.messages.slice(0, -1))
      setDraft(input.messages.at(-1)?.content ?? '')
      setFailure(error instanceof Error ? error.message : 'No pude responder ahora.')
    },
  })

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages, ask.isPending])

  if (!user) return null

  const send = (text: string) => {
    const question = text.trim()
    if (!question || ask.isPending) return
    const next: ChatMessage[] = [...messages, { role: 'user', content: question }]
    setMessages(next)
    setDraft('')
    setFailure(null)
    ask.mutate({ messages: next, screen, name: user.name, role: user.role, branch })
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    send(draft)
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Ayuda"
      description="Pregúntame cómo hacer cualquier cosa en el sistema."
      footer={
        <form onSubmit={submit} className="flex flex-col gap-2">
          <div className="flex items-end gap-2">
            <textarea
              aria-label="Tu pregunta"
              rows={2}
              maxLength={800}
              placeholder="Escribe tu pregunta…"
              value={draft}
              onChange={e => setDraft(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  send(draft)
                }
              }}
              className="min-h-11 flex-1 resize-none rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm outline-none focus:border-lila-400 focus:ring-4 focus:ring-lila-100"
            />
            <Button type="submit" aria-label="Enviar pregunta" disabled={!draft.trim()} loading={ask.isPending} icon={ask.isPending ? undefined : <Send className="size-4" />} />
          </div>
          <p className="text-xs text-ink-soft">
            Es una inteligencia artificial y puede equivocarse. Si es algo de dinero, confírmalo con {isOwner ? 'tu contadora' : 'Diana'}.
            {remaining !== null && ` · Te quedan ${remaining} preguntas hoy.`}
          </p>
        </form>
      }
    >
      <div className="flex flex-col gap-4" aria-live="polite">
        {messages.length === 0 && (
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-3 rounded-2xl bg-lila-50 p-4 text-sm">
              <Sparkles className="mt-0.5 size-5 shrink-0 text-lila-600" />
              <p>Hola, {user.name}. Pregúntame cómo cobrar, hacer una devolución, recibir un traslado, cerrar la caja o dónde está cada cosa.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS[user.role].map(s => (
                <button
                  key={s}
                  type="button"
                  onClick={() => send(s)}
                  className="rounded-full border border-line bg-white px-3.5 py-2 text-left text-sm text-ink-soft transition hover:border-lila-300 hover:text-ink cursor-pointer"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) =>
          m.role === 'user' ? (
            <p key={i} className="max-w-[85%] self-end rounded-2xl rounded-br-md bg-lila-600 px-4 py-2.5 text-sm text-white">
              {m.content}
            </p>
          ) : (
            <div key={i} className="flex max-w-[92%] items-start gap-2.5 self-start text-sm leading-relaxed text-ink">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-lila-100 text-lila-700">
                <Bot className="size-4" />
              </span>
              <div className="rounded-2xl rounded-tl-md bg-muted px-4 py-3">
                <Answer text={m.content} />
              </div>
            </div>
          ),
        )}
        {failure && <p className="rounded-xl bg-warn-soft px-4 py-3 text-sm text-warn">{failure}</p>}
        {ask.isPending && (
          <div className="flex items-center gap-2.5 text-sm text-ink-soft">
            <span className="grid size-7 place-items-center rounded-full bg-lila-100 text-lila-700">
              <Bot className="size-4" />
            </span>
            Pensando…
          </div>
        )}
        <div ref={endRef} />
      </div>
    </Sheet>
  )
}
