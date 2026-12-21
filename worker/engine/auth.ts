import type { BranchId, Role, User } from '../../src/lib/types'
import type { Env } from '../env'
import { errorResponse, isSameOrigin, json, takeQuota } from '../http'
import { listUsers, openSession } from './ops'
import { defaultAccounts, defaultBranches, defaultInvoicing, defaultPaymentMethods, shippingProduct } from './defaults'
import { now, Store, uid } from './store'

/*
 * Two steps, like a real store:
 * 1. The device is opened once with the owner's email and password (30 days).
 * 2. Whoever sells on it switches with their own 4-digit PIN. Every action is
 *    recorded with that person, and the server never trusts a user id sent by the browser.
 */

const COOKIE = 'lg_session'
const SESSION_DAYS = 30
const APPROVAL_MINUTES = 3
const MAX_PIN_FAILS = 5
const LOCK_MINUTES = 5

const enc = new TextEncoder()
const hex = (buf: ArrayBuffer | Uint8Array) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
const fromHex = (h: string) => new Uint8Array(h.match(/.{2}/g)!.map(b => parseInt(b, 16)))

/*
 * Work factor of the password hash. The free Workers plan allows ~10 ms of CPU per request,
 * so the default is light enough to sign in there; brute force is still stopped by the login
 * quota and the PIN lockout. With the paid plan set AUTH_ITERATIONS (e.g. 100000) and every
 * password and PIN is re-protected with it the next time its owner signs in.
 */
let passwordIterations = 10_000
let pinIterations = 5_000

/** Reads the work factor of this deployment (called once per request). */
export function configureAuth(env: Env) {
  const n = Number(env.AUTH_ITERATIONS)
  if (Number.isFinite(n) && n >= 1_000 && n <= 600_000) {
    passwordIterations = Math.round(n)
    pinIterations = Math.max(5_000, Math.round(n / 5))
  }
}

const iterationsOf = (stored: string | null) => Number(stored?.split('$')[0] ?? 0)

/** PBKDF2-SHA256 (the strongest key derivation Workers offer natively). Format: iterations$salt$hash. */
export async function hashSecret(secret: string, iterations = passwordIterations): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return `${iterations}$${hex(salt)}$${await derive(secret, salt, iterations)}`
}

async function derive(secret: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveBits'])
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256))
}

export async function verifySecret(secret: string, stored: string | null): Promise<boolean> {
  if (!stored) return false
  const [it, salt, hash] = stored.split('$')
  const candidate = await derive(secret, fromHex(salt), Number(it))
  // Constant-time comparison.
  let diff = candidate.length ^ hash.length
  for (let i = 0; i < Math.min(candidate.length, hash.length); i++) diff |= candidate.charCodeAt(i) ^ hash.charCodeAt(i)
  return diff === 0
}

const sha256 = async (text: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(text)))

function readCookie(request: Request) {
  const raw = request.headers.get('cookie') ?? ''
  return raw
    .split(';')
    .map(p => p.trim().split('='))
    .find(([k]) => k === COOKIE)?.[1]
}

function sessionCookie(token: string, maxAge: number, request: Request) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
  return `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`
}

type SessionRow = {
  token_hash: string
  user_id: string
  active_user_id: string
  expires_at: string
  failed_pins: number
  locked_until: string | null
  approved_by: string | null
  approved_until: string | null
}

export type Session = { row: SessionRow; device: User; user: User; approvedBy: string | null }

async function userById(db: D1Database, id: string): Promise<(User & { _pin: string | null; _active: boolean }) | null> {
  const r = await db.prepare('SELECT data, pin_hash, active, email FROM users WHERE id = ?').bind(id).first<{ data: string; pin_hash: string | null; active: number; email: string | null }>()
  if (!r) return null
  return { ...(JSON.parse(r.data) as User), email: r.email ?? undefined, active: !!r.active, _pin: r.pin_hash, _active: !!r.active }
}

const publicUser = (u: User & { _pin?: unknown; _active?: unknown }): User => {
  const { _pin, _active, pin, ...rest } = u as User & { _pin?: unknown; _active?: unknown }
  void _pin
  void _active
  void pin
  return rest as User
}

export async function getSession(request: Request, env: Env): Promise<Session | null> {
  const token = readCookie(request)
  if (!token || !env.DB) return null
  const row = await env.DB.prepare('SELECT * FROM sessions WHERE token_hash = ?')
    .bind(await sha256(token))
    .first<SessionRow>()
  if (!row || row.expires_at < now()) return null
  const [device, user] = await Promise.all([userById(env.DB, row.user_id), userById(env.DB, row.active_user_id)])
  if (!device?._active || !user?._active) return null
  const approvedBy = row.approved_by && row.approved_until && row.approved_until > now() ? row.approved_by : null
  return { row, device: publicUser(device), user: publicUser(user), approvedBy }
}

async function body<T>(request: Request): Promise<Partial<T>> {
  return (await request.json().catch(() => ({}))) as Partial<T>
}

const ownerCount = async (db: D1Database) => (await db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'owner' AND email IS NOT NULL").first<{ n: number }>())!.n

async function startSession(env: Env, request: Request, user: User) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)))
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString()
  await env
    .DB!.prepare('INSERT INTO sessions (token_hash, user_id, active_user_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .bind(await sha256(token), user.id, user.id, now(), expires)
    .run()
  return json({ ok: true }, { headers: { 'set-cookie': sessionCookie(token, SESSION_DAYS * 86400, request) } })
}

const validPin = (pin: unknown): pin is string => typeof pin === 'string' && /^\d{4,6}$/.test(pin)
const validPassword = (p: unknown): p is string => typeof p === 'string' && p.length >= 8 && p.length <= 200
const validEmail = (e: unknown): e is string => typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)

/** Routes under /api/auth/*. */
export async function authRoute(request: Request, env: Env, path: string): Promise<Response> {
  if (!env.DB) return errorResponse(503, 'Base de datos sin configurar')
  const db = env.DB
  if (request.method !== 'GET' && !isSameOrigin(request)) return errorResponse(403, 'Origen no permitido')

  if (path === 'status' && request.method === 'GET') {
    const session = await getSession(request, env)
    if (!session) return json({ setupNeeded: (await ownerCount(db)) === 0, session: null })
    return json({ setupNeeded: false, session: { device: session.device, user: session.user, users: (await listUsers(new Store(db))).filter(u => u.active) } })
  }

  // First run: creates the owner. Refused once an owner exists.
  if (path === 'setup' && request.method === 'POST') {
    const b = await body<{ name: string; email: string; password: string; pin: string }>(request)
    if ((await ownerCount(db)) > 0) return errorResponse(409, 'El sistema ya está configurado')
    if (!b.name?.trim() || !validEmail(b.email) || !validPassword(b.password) || !validPin(b.pin))
      return errorResponse(400, 'Revisa los datos: nombre, correo, contraseña de 8 o más caracteres y PIN de 4 a 6 números')
    const user: User = { id: uid(), name: b.name.trim(), role: 'owner', branch: null, maxDiscountPct: 100, active: true }
    await db
      .prepare('INSERT INTO users (id, email, password_hash, pin_hash, role, active, data) VALUES (?, ?, ?, ?, ?, 1, ?)')
      .bind(user.id, b.email.toLowerCase(), await hashSecret(b.password), await hashSecret(b.pin, pinIterations), 'owner', JSON.stringify(user))
      .run()
    // Starting settings (only the ones not there yet, so a re-run never overwrites changes).
    const s = new Store(db)
    const defaults: [string, unknown][] = [
      ['accounts', defaultAccounts],
      ['paymentMethods', defaultPaymentMethods],
      ['branches', defaultBranches],
      ['invoicing', defaultInvoicing],
    ]
    for (const [key, value] of defaults) if (!(await s.setting(key))) s.putSetting(key, value)
    if (!(await s.get('products', shippingProduct.id))) s.put('products', shippingProduct)
    // Both registers start open, so the very first sale already counts in a cash session.
    await s.commit()
    for (const b of ['armenia', 'quimbaya'] as BranchId[]) if (!(await s.all('cash_sessions', { branch: b, status: 'abierta' })).length) await openSession(s, b, user.id)
    s.log(user.id, null, 'Sistema configurado', `Dueña: ${user.name}`, 'warning')
    await s.commit()
    return startSession(env, request, user)
  }

  if (path === 'login' && request.method === 'POST') {
    if (takeQuota(request, 'login', 30) < 0) return errorResponse(429, 'Demasiados intentos. Espera un rato.')
    const b = await body<{ email: string; password: string }>(request)
    const row = validEmail(b.email)
      ? await db.prepare('SELECT id, data, password_hash, active FROM users WHERE email = ?').bind(b.email.toLowerCase()).first<{ id: string; data: string; password_hash: string; active: number }>()
      : null
    const ok = row && row.active && (await verifySecret(b.password ?? '', row.password_hash))
    if (!ok) return errorResponse(401, 'Correo o contraseña incorrectos')
    // Stronger work factor configured since this password was saved: re-protect it now.
    if (iterationsOf(row.password_hash) < passwordIterations)
      await db
        .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
        .bind(await hashSecret(b.password ?? '', passwordIterations), row.id)
        .run()
    return startSession(env, request, JSON.parse(row.data) as User)
  }

  const session = await getSession(request, env)
  if (!session) return errorResponse(401, 'Sesión cerrada')
  const tokenHash = session.row.token_hash

  if (path === 'logout' && request.method === 'POST') {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run()
    return json({ ok: true }, { headers: { 'set-cookie': sessionCookie('', 0, request) } })
  }

  const pinGate = async (userId: string, pin: unknown) => {
    if (session.row.locked_until && session.row.locked_until > now()) return 'Demasiados PIN incorrectos. Espera unos minutos.'
    const target = await userById(db, userId)
    if (!target?._active || !validPin(pin) || !(await verifySecret(pin, target._pin))) {
      const fails = session.row.failed_pins + 1
      const lock = fails >= MAX_PIN_FAILS ? new Date(Date.now() + LOCK_MINUTES * 6e4).toISOString() : null
      await db
        .prepare('UPDATE sessions SET failed_pins = ?, locked_until = ? WHERE token_hash = ?')
        .bind(lock ? 0 : fails, lock, tokenHash)
        .run()
      const s = new Store(db)
      s.log(session.user.id, session.user.branch, 'PIN incorrecto', `Intento con el usuario ${target?.name ?? userId}`, 'warning')
      await s.commit()
      return 'PIN incorrecto. El intento queda registrado en auditoría.'
    }
    await db.prepare('UPDATE sessions SET failed_pins = 0, locked_until = NULL WHERE token_hash = ?').bind(tokenHash).run()
    if (iterationsOf(target._pin) < pinIterations)
      await db
        .prepare('UPDATE users SET pin_hash = ? WHERE id = ?')
        .bind(await hashSecret(String(pin), pinIterations), target.id)
        .run()
    return publicUser(target)
  }

  // Change who is using the device.
  if (path === 'switch' && request.method === 'POST') {
    const b = await body<{ userId: string; pin: string }>(request)
    const result = await pinGate(b.userId ?? '', b.pin)
    if (typeof result === 'string') return errorResponse(401, result)
    await db.prepare('UPDATE sessions SET active_user_id = ?, approved_by = NULL, approved_until = NULL WHERE token_hash = ?').bind(result.id, tokenHash).run()
    return json({ user: result })
  }

  // The owner authorizes one sensitive action on this device (returns, big discounts).
  if (path === 'approve' && request.method === 'POST') {
    const b = await body<{ pin: string }>(request)
    const owner = await db.prepare("SELECT id FROM users WHERE role = 'owner' AND active = 1 ORDER BY email IS NULL LIMIT 1").first<{ id: string }>()
    if (!owner) return errorResponse(404, 'No hay dueña configurada')
    const result = await pinGate(owner.id, b.pin)
    if (typeof result === 'string') return errorResponse(401, result)
    await db
      .prepare('UPDATE sessions SET approved_by = ?, approved_until = ? WHERE token_hash = ?')
      .bind(result.id, new Date(Date.now() + APPROVAL_MINUTES * 6e4).toISOString(), tokenHash)
      .run()
    return json({ ownerId: result.id })
  }

  return errorResponse(404, 'Ruta no encontrada')
}

/** User management needs hashing, so it lives here instead of in ops.ts. Owner only. */
export const userOps = {
  async createUser(s: Store, actor: User, input: { name: string; role: Role; branch: BranchId | null; maxDiscountPct: number; pin?: string; email?: string; password?: string }) {
    if (actor.role !== 'owner') throw new Error('Solo la dueña puede crear usuarios')
    if (!input.name?.trim()) throw new Error('Falta el nombre')
    if (!validPin(input.pin)) throw new Error('El PIN debe tener de 4 a 6 números')
    if (input.email && !validEmail(input.email)) throw new Error('Correo no válido')
    if (input.email && !validPassword(input.password)) throw new Error('La contraseña debe tener 8 o más caracteres')
    const user: User = { id: uid(), name: input.name.trim(), role: input.role, branch: input.role === 'owner' ? null : input.branch, maxDiscountPct: input.maxDiscountPct ?? 0, active: true }
    await s.db
      .prepare('INSERT INTO users (id, email, password_hash, pin_hash, role, active, data) VALUES (?, ?, ?, ?, ?, 1, ?)')
      .bind(user.id, input.email?.toLowerCase() ?? null, input.email ? await hashSecret(input.password!) : null, await hashSecret(input.pin, pinIterations), user.role, JSON.stringify(user))
      .run()
    s.log(actor.id, user.branch, 'Usuario creado', `${user.name} (${user.role === 'owner' ? 'dueña' : 'vendedora'})`, 'warning')
    await s.commit()
    return user
  },
  async updateUser(s: Store, actor: User, id: string, patch: Partial<User> & { pin?: string; password?: string }) {
    const isSelfPin = id === actor.id && Object.keys(patch).every(k => k === 'pin')
    if (actor.role !== 'owner' && !isSelfPin) throw new Error('Solo la dueña puede modificar usuarios')
    const row = await s.db.prepare('SELECT data FROM users WHERE id = ?').bind(id).first<{ data: string }>()
    if (!row) throw new Error('Usuario no encontrado')
    const current = JSON.parse(row.data) as User
    if (id === actor.id && patch.active === false) throw new Error('No puedes desactivar tu propio usuario')
    const next: User = {
      ...current,
      ...(patch.name !== undefined && { name: patch.name }),
      ...(patch.branch !== undefined && { branch: patch.branch }),
      ...(patch.maxDiscountPct !== undefined && { maxDiscountPct: patch.maxDiscountPct }),
      ...(patch.active !== undefined && { active: patch.active }),
    }
    const stmts = [s.db.prepare('UPDATE users SET data = ?, active = ? WHERE id = ?').bind(JSON.stringify(next), next.active ? 1 : 0, id)]
    if (patch.pin !== undefined) {
      if (!validPin(patch.pin)) throw new Error('El PIN debe tener de 4 a 6 números')
      stmts.push(s.db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').bind(await hashSecret(patch.pin, pinIterations), id))
    }
    if (patch.password !== undefined) {
      if (!validPassword(patch.password)) throw new Error('La contraseña debe tener 8 o más caracteres')
      stmts.push(s.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashSecret(patch.password), id))
    }
    if (patch.active === false) stmts.push(s.db.prepare('DELETE FROM sessions WHERE user_id = ? OR active_user_id = ?').bind(id, id))
    await s.db.batch(stmts)
    s.log(actor.id, next.branch, patch.pin ? 'PIN cambiado' : 'Usuario modificado', next.name, patch.pin ? 'warning' : 'info')
    await s.commit()
  },
}
