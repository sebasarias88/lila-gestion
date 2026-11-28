export function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers)
  headers.set('content-type', 'application/json; charset=utf-8')
  headers.set('cache-control', 'no-store')
  return new Response(JSON.stringify(data), { ...init, headers })
}

export function errorResponse(status: number, message: string): Response {
  return json({ error: message }, { status })
}

/** Rejects cross-site writes: browsers always send Origin on POST. */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  if (!origin) return false
  return origin === new URL(request.url).origin
}

/**
 * Small per-visitor daily limit for the public demo. It lives in the Worker's
 * memory, so it is approximate (each Cloudflare location keeps its own count).
 * The real system stores the counter in the database, per user.
 */
const counters = new Map<string, { day: string; count: number }>()

export function takeQuota(request: Request, bucket: string, limit: number): number {
  const ip = request.headers.get('cf-connecting-ip') ?? 'local'
  const day = new Date().toISOString().slice(0, 10)
  const key = `${bucket}:${ip}`
  const current = counters.get(key)
  const count = current && current.day === day ? current.count : 0
  if (count >= limit) return -1
  counters.set(key, { day, count: count + 1 })
  return limit - count - 1
}
