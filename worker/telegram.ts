import type { Env } from './env'
import { errorResponse, isSameOrigin, json, takeQuota } from './http'

/*
 * Telegram Bot API: free, no phone number needed and no risk of the account
 * being blocked like an unofficial WhatsApp sender. The owner creates a bot
 * with @BotFather, sends it any message and the settings screen finds the chat.
 */

const API = 'https://api.telegram.org'

interface TelegramResponse<T> {
  ok: boolean
  result?: T
  description?: string
}

async function call<T>(env: Env, method: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  })
  const data = (await response.json().catch(() => ({ ok: false }))) as TelegramResponse<T>
  if (!data.ok || data.result === undefined) throw new Error(`Telegram: ${data.description ?? `error ${response.status}`}`)
  return data.result
}

/** GET /api/telegram/status */
export function telegramStatus(env: Env): Response {
  return json({ configured: Boolean(env.TELEGRAM_BOT_TOKEN) })
}

interface Update {
  message?: { chat: { id: number; type: string; title?: string; first_name?: string; last_name?: string } }
}

/** POST /api/telegram/chats — chats that wrote to the bot recently (Telegram keeps updates 24 hours). */
export async function telegramChats(request: Request, env: Env): Promise<Response> {
  if (!isSameOrigin(request)) return errorResponse(403, 'Origen no permitido')
  if (!env.TELEGRAM_BOT_TOKEN) return errorResponse(503, 'Falta configurar el bot de Telegram en el servidor')
  try {
    const bot = await call<{ username: string }>(env, 'getMe')
    const updates = await call<Update[]>(env, 'getUpdates', { allowed_updates: ['message'] })
    const chats = new Map<string, { id: string; title: string }>()
    for (const u of updates) {
      const c = u.message?.chat
      if (!c) continue
      chats.set(String(c.id), { id: String(c.id), title: c.title ?? ([c.first_name, c.last_name].filter(Boolean).join(' ') || 'Chat') })
    }
    return json({ bot: bot.username, chats: [...chats.values()] })
  } catch (error) {
    return errorResponse(502, (error as Error).message)
  }
}

/** POST /api/telegram/send { chat_id, text } — the demo sends its alerts here. */
export async function telegramSend(request: Request, env: Env): Promise<Response> {
  if (!isSameOrigin(request)) return errorResponse(403, 'Origen no permitido')
  if (!env.TELEGRAM_BOT_TOKEN) return errorResponse(503, 'Falta configurar el bot de Telegram en el servidor')
  const body = (await request.json().catch(() => ({}))) as { chat_id?: string; text?: string }
  if (!body.chat_id || !/^-?\d{3,20}$/.test(body.chat_id)) return errorResponse(400, 'Chat no válido')
  if (!body.text || typeof body.text !== 'string') return errorResponse(400, 'Mensaje vacío')
  if (takeQuota(request, 'telegram', 120) < 0) return errorResponse(429, 'Límite de mensajes del demo por hoy')
  try {
    await call(env, 'sendMessage', { chat_id: body.chat_id, text: body.text.slice(0, 3500), parse_mode: 'HTML', link_preview_options: { is_disabled: true } })
    return json({ ok: true })
  } catch (error) {
    return errorResponse(502, (error as Error).message)
  }
}
