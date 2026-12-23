import type { Env } from '../env'
import { errorResponse, isSameOrigin, json } from '../http'
import { getSession, userOps } from './auth'
import { ops, OpError, type Ctx } from './ops'
import { RawJson, Store } from './store'

/** Reads can run without a body; everything else changes data. */
const READS = new Set([
  'bootstrap',
  'products',
  'findByCode',
  'kardex',
  'sales',
  'quotes',
  'quote',
  'transfers',
  'purchases',
  'customers',
  'creditMovements',
  'receivables',
  'expenses',
  'collections',
  'cashSummary',
  'webOrders',
  'counts',
  'bankLines',
  'payroll',
  'dailySummary',
  'audit',
  'alertsSince',
])

/** POST /api/rpc/:name { args: [...] } → the operation's result as JSON. */
export async function rpc(request: Request, env: Env, name: string): Promise<Response> {
  if (!env.DB) return errorResponse(503, 'Base de datos sin configurar')
  if (request.method !== 'POST') return errorResponse(405, 'Método no permitido')
  if (!isSameOrigin(request)) return errorResponse(403, 'Origen no permitido')
  const session = await getSession(request, env)
  if (!session) return errorResponse(401, 'Sesión cerrada')
  const payload = (await request.json().catch(() => ({}))) as { args?: unknown[] }
  const args = Array.isArray(payload.args) ? payload.args : []
  const store = new Store(env.DB)
  const ctx: Ctx = { store, env, user: session.user, approvedBy: session.approvedBy }
  try {
    let result: unknown
    if (name === 'createUser') result = await userOps.createUser(store, session.user, args[0] as never)
    else if (name === 'updateUser') result = await userOps.updateUser(store, session.user, args[0] as string, args[1] as never)
    else if (Object.hasOwn(ops, name)) result = await (ops[name as keyof typeof ops] as (ctx: Ctx, ...a: unknown[]) => Promise<unknown>)(ctx, ...args)
    else return errorResponse(404, `Operación desconocida: ${name}`)
    void READS
    if (ctx.approvalUsed) await env.DB.prepare('UPDATE sessions SET approved_by = NULL, approved_until = NULL WHERE token_hash = ?').bind(session.row.token_hash).run()
    // Big lists come already in JSON: they go out as they are, without re-serializing.
    if (result instanceof RawJson) return new Response(`{"result":${result.json}}`, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })
    return json({ result: result ?? null })
  } catch (error) {
    if (error instanceof OpError || (error instanceof Error && !/D1_|SQLITE/.test(error.message))) return errorResponse(400, (error as Error).message)
    console.error('RPC failed', name, error)
    return errorResponse(500, 'No se pudo guardar. Intenta de nuevo.')
  }
}
