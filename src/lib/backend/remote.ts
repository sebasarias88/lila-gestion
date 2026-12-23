import { onlineManager } from '@tanstack/react-query'
import type { Account, AuditEvent, Branch, InvoicingSettings, PaymentMethod, Product, Sale, User } from '../types'
import type { api as demoApi } from '../mock/db'

/**
 * Real backend: every call goes to the Worker (/api/rpc/<operation>) and runs on D1.
 * It exposes exactly the same functions as the demo backend, so the screens do not
 * know which one they are using.
 */

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' })
  } catch {
    throw new ApiError('Sin conexión con el servidor', 0)
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; result?: T } & T
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new Event('lila:unauthorized'))
    throw new ApiError(data.error ?? `Error ${res.status}`, res.status)
  }
  return data as T
}

const call = async <T>(name: string, args: unknown[]): Promise<T> => (await post<{ result: T }>(`/api/rpc/${name}`, { args })).result

// ── Settings read synchronously by the screens ─────────────────────────
type Boot = { accounts: Account[]; paymentMethods: PaymentMethod[]; branches: Branch[]; invoicing: InvoicingSettings; users: User[]; me: User; dianMode: string }
let boot: Boot = { accounts: [], paymentMethods: [], branches: [], invoicing: {} as InvoicingSettings, users: [], me: null as unknown as User, dianMode: 'simulated' }
let products: Product[] = []
const BOOT_KEY = 'lila-gestion-boot'
const PRODUCTS_KEY = 'lila-gestion-products'

try {
  // Last known settings and catalog: the register keeps working if the internet drops.
  boot = JSON.parse(localStorage.getItem(BOOT_KEY) ?? 'null') ?? boot
  products = JSON.parse(localStorage.getItem(PRODUCTS_KEY) ?? '[]')
} catch {
  /* storage unavailable */
}

export const staticData = {
  get users() {
    return boot.users
  },
  get accounts() {
    return boot.accounts
  },
  get paymentMethods() {
    return boot.paymentMethods
  },
  get branches() {
    return boot.branches
  },
  get invoicing() {
    return boot.invoicing
  },
  /** "live" when documents really go to the DIAN; otherwise the system is in test mode. */
  get dianMode() {
    return boot.dianMode
  },
}

export async function refreshBootstrap() {
  boot = await call<Boot>('bootstrap', [])
  try {
    localStorage.setItem(BOOT_KEY, JSON.stringify(boot))
  } catch {
    /* ignore */
  }
  return boot
}

/** The server sends the stored products and the stock rows apart; they are joined here. */
type Catalog = { products: Product[]; stock: [string, 'armenia' | 'quimbaya', number][] }
const collator = new Intl.Collator('es')
function catalogFrom({ products: list, stock }: Catalog): Product[] {
  const byVariant = new Map<string, Record<'armenia' | 'quimbaya', number>>()
  for (const [variantId, branch, qty] of stock) {
    const cur = byVariant.get(variantId) ?? { armenia: 0, quimbaya: 0 }
    cur[branch] = qty
    byVariant.set(variantId, cur)
  }
  for (const p of list) for (const v of p.variants) v.stock = byVariant.get(v.id) ?? { armenia: 0, quimbaya: 0 }
  return list.sort((a, b) => collator.compare(a.name, b.name))
}

function rememberProducts(list: Product[]) {
  products = list
  try {
    localStorage.setItem(PRODUCTS_KEY, JSON.stringify(list))
  } catch {
    /* catalog too big for this browser: it will be fetched again */
  }
}

export const findVariant = (variantId: string) => {
  for (const p of products) {
    const v = p.variants.find(x => x.id === variantId)
    if (v) return { product: p, variant: v }
  }
  return null
}

// ── Sales made without internet wait here until the connection comes back ──
const OUTBOX_KEY = 'lila-gestion-outbox'
type Outbox = { name: 'createSale'; input: Record<string, unknown> }[]
const readOutbox = (): Outbox => {
  try {
    return JSON.parse(localStorage.getItem(OUTBOX_KEY) ?? '[]')
  } catch {
    return []
  }
}
const writeOutbox = (o: Outbox) => localStorage.setItem(OUTBOX_KEY, JSON.stringify(o))
export const pendingOffline = () => readOutbox().length

// ── Alerts for the owner's bell: polled every 20 seconds ─────────────────
type AlertListener = (event: AuditEvent) => void
const listeners = new Set<AlertListener>()
let lastAlert = new Date().toISOString()
let polling: ReturnType<typeof setInterval> | null = null
export const subscribeAlerts = (fn: AlertListener) => {
  listeners.add(fn)
  polling ??= setInterval(async () => {
    if (!onlineManager.isOnline() || boot.me?.role !== 'owner') return
    try {
      const events = await call<AuditEvent[]>('alertsSince', [lastAlert])
      if (events.length) lastAlert = events[0].at
      events.reverse().forEach(e => listeners.forEach(l => l(e)))
    } catch {
      /* next round */
    }
  }, 20_000)
  return () => listeners.delete(fn)
}

/** Settings changes refresh the cached settings before the screen updates. */
const SETTINGS_OPS = new Set(['updatePaymentMethod', 'addAccount', 'updateAccount', 'updateUser', 'createUser', 'updateInvoicing', 'updateBranch'])

type DemoApi = typeof demoApi

export const api = new Proxy({} as DemoApi, {
  get(_, name: string) {
    if (name === 'reset' || name === 'simulateWebOrder') return async () => {}
    if (name === 'products')
      return async () => {
        try {
          const list = catalogFrom(await call<Catalog>('products', []))
          rememberProducts(list)
          return list
        } catch (error) {
          // Without internet the register keeps selling with the last saved catalog.
          if (error instanceof ApiError && error.status === 0 && products.length) return products
          throw error
        }
      }
    if (name === 'findByCode')
      return async (code: string) => {
        // Barcodes are looked up in the saved catalog first: instant, and it works offline.
        const c = code.trim()
        for (const p of products) for (const v of p.variants) if (v.barcodes.includes(c)) return { product: p, variant: v }
        if (!onlineManager.isOnline()) return null
        return call('findByCode', [c]).catch(() => null)
      }
    if (name === 'createSale') return createSale
    if (name === 'syncPending') return syncPending
    return async (...args: unknown[]) => {
      const result = await call(name, args)
      if (SETTINGS_OPS.has(name)) await refreshBootstrap()
      return result
    }
  },
})

/**
 * Local-first sale: with internet it is saved and validated on the server at once.
 * Without internet (or if the server can't be reached) it waits in the outbox with
 * its own id, and is sent when the connection comes back; the id makes a retry safe.
 */
async function createSale(input: Parameters<DemoApi['createSale']>[0]): Promise<Sale> {
  const payload = { ...input, createdAt: new Date().toISOString() }
  if (onlineManager.isOnline()) {
    try {
      return await call<Sale>('createSale', [payload])
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 0) throw error
    }
  }
  writeOutbox([...readOutbox(), { name: 'createSale', input: { ...payload, online: false } }])
  const subtotal = input.lines.reduce((a, l) => a + l.unitPrice * l.qty, 0)
  const surchargeTotal = input.payments.reduce((a, p) => a + p.surcharge, 0)
  return {
    id: input.id,
    number: 'Pendiente de envío',
    docType: input.docType,
    dianStatus: input.docType === 'interna' ? 'no_aplica' : 'pendiente',
    cufe: null,
    priceList: input.priceList,
    branch: input.branch,
    sellerId: input.sellerId,
    customerId: input.customerId,
    lines: input.lines,
    payments: input.payments,
    subtotal,
    surchargeTotal,
    total: subtotal + surchargeTotal,
    tax: 0,
    cost: 0,
    createdAt: payload.createdAt,
    status: 'activa',
    creditNotes: [],
  } as Sale
}

/** Sends the sales made offline, then asks the server to validate everything still pending. */
async function syncPending(): Promise<number> {
  const queue = readOutbox()
  const left: Outbox = []
  for (const item of queue) {
    try {
      await call('createSale', [item.input])
    } catch (error) {
      // Kept only if the server could not be reached; a rejected sale is reported once and dropped.
      if (error instanceof ApiError && error.status === 0) left.push(item)
      else console.error('Venta sin conexión rechazada', item.input, error)
    }
  }
  writeOutbox(left)
  return call<number>('syncPending', [])
}

// ── Device and user sign-in ───────────────────────────────────────────────
export type AuthStatus = { setupNeeded: boolean; session: null | { device: User; user: User; users: User[] } }

export const auth = {
  async status(): Promise<AuthStatus> {
    const res = await fetch('/api/auth/status', { credentials: 'same-origin' })
    if (!res.ok) throw new ApiError('No se pudo conectar con el servidor', res.status)
    return res.json()
  },
  setup: (input: { name: string; email: string; password: string; pin: string }) => post('/api/auth/setup', input),
  login: (email: string, password: string) => post('/api/auth/login', { email, password }),
  logout: () => post('/api/auth/logout', {}),
  switchUser: (userId: string, pin: string) => post<{ user: User }>('/api/auth/switch', { userId, pin }),
  approve: (pin: string) => post<{ ownerId: string }>('/api/auth/approve', { pin }),
}
