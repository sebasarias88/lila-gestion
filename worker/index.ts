import { assistant } from './assistant/handler'
import type { Env } from './env'
import { errorResponse, json } from './http'
import { telegramChats, telegramSend, telegramStatus } from './telegram'

/**
 * API Worker of the demo. Only /api/* reaches this code (see `run_worker_first`
 * in wrangler.jsonc); the React app is served as free static assets.
 */
export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url)
    const method = request.method
    try {
      if (pathname === '/api/health') return json({ ok: true, time: new Date().toISOString() })
      if (pathname === '/api/assistant' && method === 'POST') return await assistant(request, env)
      if (pathname === '/api/telegram/status' && method === 'GET') return telegramStatus(env)
      if (pathname === '/api/telegram/chats' && method === 'POST') return await telegramChats(request, env)
      if (pathname === '/api/telegram/send' && method === 'POST') return await telegramSend(request, env)
      return errorResponse(404, 'Ruta no encontrada')
    } catch (error) {
      console.error('Unhandled API error', error)
      return errorResponse(500, 'Error interno')
    }
  },
} satisfies ExportedHandler<Env>
