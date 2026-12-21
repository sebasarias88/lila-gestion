import { assistant } from './assistant/handler'
import { authRoute, configureAuth, getSession } from './engine/auth'
import { rpc } from './engine/rpc'
import type { Env } from './env'
import { errorResponse, json } from './http'
import { telegramChats, telegramSend, telegramStatus } from './telegram'
import { webOrdersRoute } from './webOrders'

/**
 * API Worker of the demo. Only /api/* reaches this code (see `run_worker_first`
 * in wrangler.jsonc); the React app is served as free static assets.
 */
export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url)
    const method = request.method
    configureAuth(env)
    try {
      if (pathname === '/api/health') return json({ ok: true, time: new Date().toISOString() })
      if (pathname.startsWith('/api/auth/')) return await authRoute(request, env, pathname.slice('/api/auth/'.length))
      if (pathname.startsWith('/api/rpc/')) return await rpc(request, env, pathname.slice('/api/rpc/'.length))
      // Orders from lilastore.com.co, signed with WEB_ORDERS_SECRET (no session: server to server).
      if (pathname === '/api/web-orders') return await webOrdersRoute(request, env)
      // In the real system (with a database) the assistant and Telegram need a signed-in device.
      const session = env.DB && (pathname === '/api/assistant' || pathname.startsWith('/api/telegram/')) ? await getSession(request, env) : null
      if (env.DB && (pathname === '/api/assistant' || pathname.startsWith('/api/telegram/')) && !session) return errorResponse(401, 'Sesión cerrada')
      if (pathname === '/api/assistant' && method === 'POST') return await assistant(request, env, session)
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
