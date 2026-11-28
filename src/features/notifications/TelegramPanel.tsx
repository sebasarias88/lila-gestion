import { Fragment, useEffect, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { BarChart3, CheckCheck, Link2, Search, Send, Unplug } from 'lucide-react'
import { api } from '@/lib/mock/db'
import { Badge, Button, Sheet } from '@/components/ui'
import { deliver, telegramApi, useNotifications } from './notifications'

/** Renders the small HTML subset we send to Telegram (<b> and line breaks) without innerHTML. */
function TelegramText({ html }: { html: string }) {
  const unescape = (t: string) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  return (
    <>
      {html.split('\n').map((line, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {line.split(/(<b>.*?<\/b>)/g).map((part, j) =>
            part.startsWith('<b>') ? <b key={j}>{unescape(part.slice(3, -4))}</b> : <Fragment key={j}>{unescape(part)}</Fragment>,
          )}
        </Fragment>
      ))}
    </>
  )
}

export function TelegramPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { items, markRead, chatTitle } = useNotifications()
  useEffect(() => {
    if (open) markRead()
  }, [open, markRead, items.length])

  const summary = useMutation({
    mutationFn: async () => deliver(await api.dailySummary()),
  })

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <span className="grid size-8 place-items-center rounded-full bg-[#2AABEE] text-white">
            <Send className="size-4 -translate-x-px" />
          </span>
          Lila Store Bot
        </span>
      }
      description={chatTitle ? `Conectado: le llega a ${chatTitle}` : 'Vista previa: así le llegan a Diana las alertas al celular'}
      footer={
        <div className="space-y-3">
          <Button variant="secondary" className="w-full" icon={<BarChart3 className="size-4" />} loading={summary.isPending} onClick={() => summary.mutate()}>
            Enviar ahora el resumen del día
          </Button>
          <TelegramConnect compact />
        </div>
      }
    >
      <div className="-m-5 min-h-full bg-[#d8e5d0] bg-[radial-gradient(#c8d8bf_1px,transparent_1px)] [background-size:14px_14px] p-4">
        {items.length === 0 ? (
          <div className="mx-auto mt-10 max-w-xs rounded-2xl bg-white/80 p-4 text-center text-sm text-ink-soft">
            Aún no hay alertas. Prueba abrir el cajón sin venta, hacer una devolución, cerrar la caja o recibir un traslado incompleto.
          </div>
        ) : (
          <div className="flex flex-col-reverse gap-2">
            {items.map(n => (
              <div key={n.id} className="max-w-[88%] self-start rounded-2xl rounded-tl-sm bg-white px-3.5 py-2.5 text-sm leading-snug shadow-sm">
                <TelegramText html={n.html} />
                <div className="mt-1 flex items-center justify-end gap-1 text-[11px] text-ink-soft">
                  {new Date(n.at).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}
                  {n.delivered === 'telegram' && <CheckCheck className="size-3.5 text-[#2AABEE]" />}
                  {n.delivered === 'failed' && <span className="text-bad">no enviado</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  )
}

/** Connects the real bot: find the chat that wrote to it, then send a test message. */
export function TelegramConnect({ compact = false }: { compact?: boolean }) {
  const { chatId, chatTitle, connect, disconnect } = useNotifications()
  const [show, setShow] = useState(!compact)
  const status = useQuery({ queryKey: ['telegram', 'status'], queryFn: () => telegramApi<{ configured: boolean }>('status', 'GET'), retry: false, enabled: show })
  const chats = useMutation({ mutationFn: () => telegramApi<{ bot: string; chats: { id: string; title: string }[] }>('chats') })
  const test = useMutation({
    mutationFn: (id: string) => telegramApi('send', 'POST', { chat_id: id, text: '✅ <b>Lila Store</b>\nLas notificaciones quedaron conectadas. Aquí llegarán las alertas, los cierres de caja y el resumen del día.' }),
  })

  if (compact && !show)
    return (
      <button onClick={() => setShow(true)} className="flex w-full items-center justify-center gap-1.5 text-sm font-bold text-lila-700 hover:underline cursor-pointer">
        <Link2 className="size-4" /> {chatId ? `Conectado a ${chatTitle}` : 'Conectar Telegram de verdad'}
      </button>
    )

  if (chatId)
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl bg-ok-soft p-3 text-sm">
        <span className="font-semibold text-ok">Le llega a {chatTitle}</span>
        <Button size="sm" variant="ghost" icon={<Unplug className="size-4" />} onClick={disconnect}>
          Desconectar
        </Button>
      </div>
    )

  return (
    <div className="space-y-3 rounded-xl border border-line p-3 text-sm">
      {status.isLoading ? (
        <p className="text-ink-soft">Revisando el bot…</p>
      ) : !status.data?.configured ? (
        <div className="space-y-1 text-ink-soft">
          <p className="font-bold text-ink">El bot todavía no está configurado en el servidor.</p>
          <p>1. En Telegram, habla con @BotFather y crea el bot (/newbot).</p>
          <p>2. Guarda el token en Cloudflare: wrangler secret put TELEGRAM_BOT_TOKEN.</p>
          <p>3. Escríbele cualquier mensaje al bot desde el celular de Diana y vuelve aquí.</p>
        </div>
      ) : (
        <>
          <p className="text-ink-soft">Escríbele cualquier mensaje al bot desde el Telegram de Diana (o agrégalo al grupo de la tienda) y busca el chat.</p>
          <Button size="sm" variant="secondary" icon={<Search className="size-4" />} loading={chats.isPending} onClick={() => chats.mutate()}>
            Buscar chats
          </Button>
          {chats.error && <p className="text-bad">{chats.error.message}</p>}
          {chats.data?.chats.length === 0 && <p className="text-warn">No encontré chats. Escríbele al bot @{chats.data.bot} y vuelve a buscar.</p>}
          {chats.data?.chats.map(c => (
            <div key={c.id} className="flex items-center justify-between gap-2">
              <span className="font-semibold">{c.title}</span>
              <Button
                size="sm"
                loading={test.isPending}
                onClick={async () => {
                  await test.mutateAsync(c.id)
                  connect(c.id, c.title)
                  toast.success('Conectado. Revisa el Telegram: llegó un mensaje de prueba.')
                }}
              >
                Conectar
              </Button>
            </div>
          ))}
        </>
      )}
      {status.error && <Badge tone="warn">{status.error.message}</Badge>}
    </div>
  )
}
