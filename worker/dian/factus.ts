/**
 * Factus (proveedor tecnológico, API v2): it signs each document with Lila's digital certificate,
 * sends it to the DIAN and answers with the official number, the CUFE and the QR.
 *
 * Docs: https://developers.factus.com.co — OAuth2 password grant, tokens last 1 hour,
 * 80 requests per minute, `reference_code` makes every call idempotent.
 */
import type { CreditNote, Customer, Employee, InvoicingSettings, PaymentMethod, PayrollRun, Sale, SaleLine } from '../../src/lib/types'
import type { Env } from '../env'

export type FactusAnswer = {
  status: 'aceptada' | 'rechazada' | 'pendiente'
  cufe?: string
  message?: string
  /** Official consecutive (prefix + number) of the DIAN numbering range. */
  number?: string
  /** Link encoded in the QR printed on the invoice (DIAN lookup). */
  qr?: string
  /** Public page of the document at Factus (PDF and XML for the customer). */
  publicUrl?: string
}

export type FactusRange = {
  id: number
  document: string
  prefix: string
  from: number
  to: number
  current: number
  resolution_number: string | null
  start_date: string | null
  end_date: string | null
  is_expired: boolean | number
  is_active: boolean | number
}

export const factusConfigured = (env: Env) => !!(env.FACTUS_BASE_URL && env.FACTUS_CLIENT_ID && env.FACTUS_CLIENT_SECRET && env.FACTUS_USERNAME && env.FACTUS_PASSWORD)

// ── Token (kept in memory of the Worker instance; it lasts 1 hour) ──────────────────────
type Token = { access: string; refresh: string; expiresAt: number }
let token: Token | null = null

const base = (env: Env) => env.FACTUS_BASE_URL!.replace(/\/+$/, '')

async function requestToken(env: Env, form: Record<string, string>): Promise<Token> {
  const res = await fetch(`${base(env)}/oauth/token`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.FACTUS_CLIENT_ID!, client_secret: env.FACTUS_CLIENT_SECRET!, ...form }),
  })
  if (!res.ok) throw new FactusError(res.status, `Factus no aceptó las credenciales (${res.status})`)
  const j = (await res.json()) as { access_token: string; refresh_token: string; expires_in: number }
  return { access: j.access_token, refresh: j.refresh_token, expiresAt: Date.now() + (j.expires_in - 120) * 1000 }
}

async function accessToken(env: Env, force = false): Promise<string> {
  if (!force && token && token.expiresAt > Date.now()) return token.access
  if (token?.refresh) {
    try {
      token = await requestToken(env, { grant_type: 'refresh_token', refresh_token: token.refresh })
      return token.access
    } catch {
      token = null
    }
  }
  token = await requestToken(env, { grant_type: 'password', username: env.FACTUS_USERNAME!, password: env.FACTUS_PASSWORD! })
  return token.access
}

class FactusError extends Error {
  status: number
  body?: unknown
  constructor(status: number, message: string, body?: unknown) {
    super(message)
    this.status = status
    this.body = body
  }
}

/** Calls the API with the token; one retry with a fresh token if it expired. */
export async function factusFetch<T>(env: Env, path: string, init: RequestInit = {}, retried = false): Promise<T> {
  const res = await fetch(`${base(env)}${path}`, {
    ...init,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${await accessToken(env, retried)}`, ...init.headers },
  })
  if (res.status === 401 && !retried) return factusFetch<T>(env, path, init, true)
  const body = (await res.json().catch(() => null)) as T & { message?: string; errors?: unknown; data?: unknown }
  if (!res.ok) throw new FactusError(res.status, errorText(body) || `Factus respondió ${res.status}`, body)
  return body
}

/** Readable message out of a validation (422) or DIAN rejection answer. */
function errorText(body: unknown): string {
  if (!body || typeof body !== 'object') return ''
  const b = body as { message?: unknown; errors?: unknown; data?: { errors?: unknown } }
  const parts: string[] = []
  if (typeof b.message === 'string') parts.push(b.message)
  const collect = (e: unknown) => {
    if (!e) return
    if (typeof e === 'string') parts.push(e)
    else if (Array.isArray(e)) e.forEach(collect)
    else if (typeof e === 'object') Object.entries(e as Record<string, unknown>).forEach(([k, v]) => (Array.isArray(v) ? v.forEach(x => parts.push(`${k}: ${x}`)) : collect(v)))
  }
  collect(b.errors)
  collect(b.data?.errors)
  return [...new Set(parts)].join(' · ').slice(0, 900)
}

/** Network errors, 409 (document in process), 429 and 5xx are retried later; anything else is a rejection to fix. */
function failure(e: unknown): FactusAnswer {
  if (e instanceof FactusError) {
    const retry = e.status === 409 || e.status === 429 || e.status >= 500 || e.status === 401 || e.status === 402
    return { status: retry ? 'pendiente' : 'rechazada', message: `Factus: ${e.message}` }
  }
  return { status: 'pendiente', message: `Sin conexión con Factus: ${(e as Error)?.message ?? 'error de red'}` }
}

// ── Codes (Factus reference tables) ────────────────────────────────────────────────────
const DOC_CODE: Record<Customer['docType'], string> = { CC: '13', CE: '22', NIT: '31', PP: '41' }
const FINAL_CONSUMER = { identification_document_code: '13', identification: '222222222222', names: 'Consumidor final', legal_organization_code: '2', tribute_code: 'ZZ' }

/** DIAN payment method of each Lila method: 10 efectivo, 47 transferencia, 48/49 tarjetas, 42 consignación, ZZZ otro. */
export function paymentMethodCode(methodId: string, methods: PaymentMethod[]): string {
  if (methodId === 'efectivo') return '10'
  if (methodId === 'credito') return '48'
  if (methodId === 'debito') return '49'
  if (methodId === 'proveedor') return '42'
  if (['nequi', 'daviplata', 'llave', 'transferencia'].includes(methodId)) return '47'
  const m = methods.find(x => x.id === methodId)
  if (m?.kind === 'inmediato' && m.accountId) return '47'
  return 'ZZZ'
}

const two = (n: number) => (Math.round(n * 100) / 100).toFixed(2)
/** Banker's rounding to 2 decimals (the way Factus rounds each tax). */
const bank2 = (n: number) => {
  const x = n * 100
  const r = Math.round(x)
  return (Math.abs(x % 1) === 0.5 ? (r % 2 === 0 ? r : r - 1) : r) / 100
}

function customerOf(c: Customer | null) {
  if (!c || !c.docNumber?.trim()) return FINAL_CONSUMER
  const isCompany = c.docType === 'NIT'
  // NIT without the verification digit ("900123456-7" → "900123456"); Factus computes it.
  const raw = isCompany ? c.docNumber.split('-')[0] : c.docNumber
  const digits = raw.replace(/[^0-9A-Za-z]/g, '')
  return {
    identification_document_code: DOC_CODE[c.docType] ?? '13',
    identification: digits,
    legal_organization_code: isCompany ? '1' : '2',
    tribute_code: 'ZZ',
    ...(isCompany ? { company: c.name } : { names: c.name }),
    ...(c.address ? { address: c.address.slice(0, 200) } : {}),
    ...(c.email ? { email: c.email } : {}),
    ...(c.phone ? { phone: c.phone } : {}),
  }
}

/** Unit price without IVA, as Factus asks (our prices include it). */
const netPrice = (l: { unitPrice: number; taxRate: number }) => l.unitPrice / (1 + l.taxRate / 100)

function itemOf(l: SaleLine, code: string) {
  return {
    code_reference: (code || l.variantId).slice(0, 50),
    name: l.name.slice(0, 250),
    quantity: String(l.qty),
    price: two(netPrice(l)),
    discount_rate: '0',
    unit_measure_code: '94',
    standard_code: '999',
    taxes: [l.taxRate > 0 ? { code: '01', rate: two(l.taxRate) } : { code: '01', rate: '0.00', is_excluded: true }],
    ...(l.note ? { note: l.note.slice(0, 250) } : {}),
  }
}

/** Total Factus will compute from the items (net price × qty + IVA, rounded per step). */
function computedTotal(items: ReturnType<typeof itemOf>[]) {
  return items.reduce((a, i) => {
    const baseAmount = bank2(Number(i.price) * Number(i.quantity))
    const tax = bank2((baseAmount * Number(i.taxes[0].rate)) / 100)
    return a + baseAmount + tax
  }, 0)
}

/** The surcharge of a payment method (wholesale card, Addi…) travels as one more line, without IVA. */
function surchargeLine(amount: number): SaleLine {
  return { variantId: 'recargo-medio-pago', name: 'Recargo por medio de pago', qty: 1, unitPrice: amount, taxRate: 0, unitCost: 0 }
}

// ── Invoice ────────────────────────────────────────────────────────────────────────────
export function billBody(sale: Sale, customer: Customer | null, settings: InvoicingSettings, methods: PaymentMethod[], codes: Record<string, string>) {
  const lines = sale.surchargeTotal > 0 ? [...sale.lines, surchargeLine(sale.surchargeTotal)] : sale.lines
  const items = lines.map(l => itemOf(l, codes[l.variantId] ?? ''))
  const due = new Date(new Date(sale.createdAt).getTime() + 30 * 864e5).toISOString().slice(0, 10)
  const kindOf = (id: string) => methods.find(m => m.id === id)?.kind
  const payments = sale.payments.length ? sale.payments : [{ methodId: 'efectivo', accountId: null, amount: sale.total, surcharge: 0 }]
  const rounding = bank2(sale.total - computedTotal(items))
  return {
    reference_code: sale.id,
    document: '01',
    operation_type: '10',
    ...(settings.factusRangeId ? { numbering_range_id: settings.factusRangeId } : {}),
    send_email: !!customer?.email,
    observation: `Venta ${sale.number}`.slice(0, 500),
    payment_details: payments.map(p => {
      const credit = kindOf(p.methodId) === 'fiado' && p.methodId !== 'saldo'
      return {
        payment_form: credit ? '2' : '1',
        payment_method_code: paymentMethodCode(p.methodId, methods),
        amount: two(p.amount + p.surcharge),
        ...(credit ? { due_date: due } : {}),
      }
    }),
    // Cents between our IVA-included prices and Factus' math (allowed up to ±500).
    ...(Math.abs(rounding) >= 0.01 && Math.abs(rounding) <= 500 ? { cash_rounding_amount: two(rounding) } : {}),
    customer: customerOf(customer),
    items,
  }
}

type BillAnswer = { status?: string; message?: string; data?: { bill?: Record<string, unknown>; [k: string]: unknown } }

function readDocument(j: BillAnswer, key: 'bill' | 'credit_note'): FactusAnswer {
  const d = (j.data?.[key] ?? j.data ?? {}) as {
    number?: string
    cufe?: string
    cude?: string
    qr?: string
    public_url?: string
    is_validated?: boolean | number
    links?: { qr?: string; public_url?: string }
  }
  const validated = d.is_validated === undefined ? !!(d.cufe || d.cude) : !!d.is_validated
  return {
    status: validated ? 'aceptada' : 'pendiente',
    number: d.number,
    cufe: d.cufe ?? d.cude,
    qr: d.links?.qr ?? d.qr,
    publicUrl: d.links?.public_url ?? d.public_url,
    message: validated ? undefined : (j.message ?? 'Factus recibió el documento y está esperando a la DIAN'),
  }
}

export async function sendBill(env: Env, sale: Sale, customer: Customer | null, settings: InvoicingSettings, methods: PaymentMethod[], codes: Record<string, string>): Promise<FactusAnswer> {
  try {
    const j = await factusFetch<BillAnswer>(env, '/v2/bills/validate', { method: 'POST', body: JSON.stringify(billBody(sale, customer, settings, methods, codes)) })
    return readDocument(j, 'bill')
  } catch (e) {
    return failure(e)
  }
}

// ── Credit note (a return over an electronic invoice) ────────────────────────────────────
export function creditNoteBody(sale: Sale, note: CreditNote, customer: Customer | null, settings: InvoicingSettings, codes: Record<string, string>) {
  const lines = note.lines.map(r => {
    const l = sale.lines.find(x => x.variantId === r.variantId)!
    return { ...l, qty: r.qty }
  })
  const items = lines.map(l => ({ ...itemOf(l, codes[l.variantId] ?? ''), note: note.reason.slice(0, 250) }))
  const full = sale.creditNotes.filter(c => c.id !== note.id).reduce((a, c) => a + c.amount, 0) + note.amount >= sale.subtotal
  const refund = note.refund?.[0]?.method
  const method = refund === 'efectivo' ? '10' : refund === 'cuenta' ? '47' : 'ZZZ'
  const rounding = bank2(note.amount - computedTotal(items))
  return {
    reference_code: note.id,
    // 1 = devolución parcial de bienes, 2 = anulación de la factura.
    correction_concept_code: full && sale.creditNotes.length <= 1 ? '2' : '1',
    customization_id: '20',
    bill_number: sale.dianNumber ?? sale.number,
    ...(settings.factusCreditNoteRangeId ? { numbering_range_id: settings.factusCreditNoteRangeId } : {}),
    observation: `${note.number}: ${note.reason}`.slice(0, 500),
    payment_details: [{ payment_form: '1', payment_method_code: method, amount: two(note.amount) }],
    ...(Math.abs(rounding) >= 0.01 && Math.abs(rounding) <= 500 ? { cash_rounding_amount: two(rounding) } : {}),
    customer: customerOf(customer),
    items,
  }
}

export async function sendCreditNote(env: Env, sale: Sale, note: CreditNote, customer: Customer | null, settings: InvoicingSettings, codes: Record<string, string>): Promise<FactusAnswer> {
  if (!sale.dianNumber && sale.dianStatus !== 'aceptada') return { status: 'pendiente', message: 'La factura todavía no está aceptada por la DIAN; la nota crédito se envía cuando lo esté' }
  try {
    const j = await factusFetch<BillAnswer>(env, '/v2/credit-notes/validate', { method: 'POST', body: JSON.stringify(creditNoteBody(sale, note, customer, settings, codes)) })
    return readDocument(j, 'credit_note')
  } catch (e) {
    return failure(e)
  }
}

// ── Numbering ranges and PDF ────────────────────────────────────────────────────────────
export async function numberingRanges(env: Env): Promise<FactusRange[]> {
  const j = await factusFetch<{ data?: FactusRange[] | { data?: FactusRange[] } }>(env, '/v2/numbering-ranges?filter[is_active]=1')
  const list = Array.isArray(j.data) ? j.data : (j.data?.data ?? [])
  return list
}

/** PDF of an invoice (Base64), to send by WhatsApp or download. */
export async function billPdf(env: Env, number: string): Promise<{ fileName: string; base64: string }> {
  const j = await factusFetch<{ data?: { file_name?: string; pdf_base_64_encoded?: string } }>(env, `/v2/bills/${encodeURIComponent(number)}/download-pdf`)
  if (!j.data?.pdf_base_64_encoded) throw new Error('Factus no devolvió el PDF')
  return { fileName: j.data.file_name ?? `${number}.pdf`, base64: j.data.pdf_base_64_encoded }
}

// ── Electronic payroll (documento soporte de nómina electrónica) ─────────────────────────
export type FactusPayrollRange = { id: number | string; document?: string; prefix: string; current?: number; resolution_number?: string | null; is_active?: boolean | number }

const listOf = <T>(j: { data?: T[] | { data?: T[] } }) => (Array.isArray(j.data) ? j.data : (j.data?.data ?? []))

export async function payrollRanges(env: Env): Promise<FactusPayrollRange[]> {
  return listOf(await factusFetch<{ data?: FactusPayrollRange[] | { data?: FactusPayrollRange[] } }>(env, '/v2/numbering-ranges/payrolls?filter[is_enabled]=true&page=1'))
}

/** Payroll ranges need no DIAN resolution: Lila picks the prefix (document 26 = nómina electrónica). */
export async function createPayrollRange(env: Env, prefix: string): Promise<FactusPayrollRange> {
  const j = await factusFetch<{ data?: FactusPayrollRange }>(env, '/v2/numbering-ranges/payrolls', { method: 'POST', body: JSON.stringify({ document: '26', prefix, current: '1' }) })
  return j.data as FactusPayrollRange
}

/** Armenia and Quimbaya (Quindío), DANE codes. */
const MUNICIPALITY: Record<string, string> = { armenia: '63001', quimbaya: '63594' }
const ID_CODE: Record<string, string> = { CC: '13', CE: '22', PP: '41' }

/** "Ana María Gómez Ospina" → first name, other names, first and second surname. */
export function splitName(full: string) {
  const p = full.trim().split(/\s+/)
  if (p.length >= 4) return { first_name: p[0], other_names: p.slice(1, p.length - 2).join(' '), first_surname: p[p.length - 2], second_surname: p[p.length - 1] }
  if (p.length === 3) return { first_name: p[0], first_surname: p[1], second_surname: p[2] }
  return { first_name: p[0], first_surname: p[1] ?? p[0] }
}

const lastDay = (period: string) => {
  const [y, m] = period.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}

export function payrollBody(run: PayrollRun, e: Employee, settings: InvoicingSettings, rangeId?: number | string) {
  const [year, month] = run.period.split('-').map(Number)
  const d = run.detail ?? { salary: e.salary, transportAid: e.transportAid, health: Math.round(e.salary * 0.04), pension: Math.round(e.salary * 0.04) }
  const start = e.startDate.slice(0, 10)
  const startedThisMonth = start.slice(0, 7) === run.period
  const days = startedThisMonth ? Math.max(1, 30 - Number(start.slice(8, 10)) + 1) : 30
  const bank = e.payMethod === 'transferencia' && e.bankName && e.accountNumber
  return {
    reference_code: run.id,
    observation: `Nómina ${run.period} · ${settings.companyName ?? 'Lila Store'}`.slice(0, 250),
    ...(rangeId ? { numbering_range_id: rangeId } : {}),
    settlement_period: { month, year, payroll_period_code: '5' },
    payment: bank
      ? { payment_method_code: '47', bank_name: e.bankName, account_type: e.accountType ?? '2', account_number: e.accountNumber, payment_dates: [lastDay(run.period)] }
      : { payment_method_code: '10', payment_dates: [lastDay(run.period)] },
    worker: {
      identification_document_code: ID_CODE[e.docType ?? 'CC'] ?? '13',
      identification_number: e.docNumber.replace(/\D/g, ''),
      ...splitName(e.name),
      address: e.address?.trim() || 'Armenia, Quindío',
      country_code: 'CO',
      municipality_code: MUNICIPALITY[e.branch] ?? '63001',
      has_integral_salary: false,
      has_high_risk: false,
      worker_type_code: '01',
      worker_subtype: '00',
      contract_type: e.contractType ?? '2',
      employee_code: e.id.slice(0, 20),
      salary: two(e.salary),
      entry_date: start,
      days_worked: days,
    },
    accruals: {
      suel: { amount: two(d.salary) },
      ...(d.transportAid > 0 ? { tra: [{ amount: two(d.transportAid), accrual_type_code: '1' }] } : {}),
    },
    deductions: {
      salu: { amount: two(d.health), percentage: '4.00' },
      pens: { amount: two(d.pension), percentage: '4.00' },
    },
  }
}

type PayrollAnswer = { status?: string; message?: string; data?: { payroll?: Record<string, unknown>; [k: string]: unknown } }

export async function sendPayroll(env: Env, run: PayrollRun, e: Employee, settings: InvoicingSettings): Promise<FactusAnswer> {
  try {
    const j = await factusFetch<PayrollAnswer>(env, '/v2/payrolls', { method: 'POST', body: JSON.stringify(payrollBody(run, e, settings, settings.factusPayrollRangeId)) })
    const d = (j.data?.payroll ?? j.data ?? {}) as { number?: string; cune?: string; is_validated?: boolean | number; status?: number | string }
    const validated = d.is_validated === undefined ? !!d.cune : !!d.is_validated
    return { status: validated ? 'aceptada' : 'pendiente', number: d.number, cufe: d.cune, message: validated ? undefined : (j.message ?? 'Factus recibió la nómina y está esperando a la DIAN') }
  } catch (err) {
    return failure(err)
  }
}
