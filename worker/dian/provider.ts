import type { CreditNote, Customer, Employee, InvoicingSettings, PaymentMethod, PayrollRun, Sale } from '../../src/lib/types'
import type { Env } from '../env'
import { factusConfigured, sendBill, sendCreditNote, sendPayroll } from './factus'

export type DianAnswer = {
  status: 'aceptada' | 'rechazada' | 'pendiente'
  cufe?: string
  message?: string
  /** Official number of the document in the DIAN numbering range (from the provider). */
  number?: string
  qr?: string
  publicUrl?: string
}

/** What the provider needs besides the document: payment methods and the product codes printed on it. */
export type DianContext = { methods: PaymentMethod[]; codes: Record<string, string> }

/**
 * The only place that talks to the electronic-invoicing provider (Factus).
 *
 * DIAN_MODE "simulated" accepts documents with a test CUFE so the whole flow can be tried
 * without a provider. "live" sends them to Factus: the sandbox while FACTUS_BASE_URL points
 * to api-sandbox.factus.com.co, the real DIAN once it points to production.
 */
export async function sendToDian(env: Env, settings: InvoicingSettings, sale: Sale, customer: Customer | null, ctx: DianContext): Promise<DianAnswer> {
  if (env.DIAN_MODE === 'live') {
    if (!factusConfigured(env)) return notConnected()
    return sendBill(env, sale, customer, settings, ctx.methods, ctx.codes)
  }
  return { status: 'aceptada', cufe: await testCufe(sale) }
}

/** Electronic credit note (it references the invoice it corrects). */
export async function sendCreditNoteToDian(env: Env, settings: InvoicingSettings, sale: Sale, note: CreditNote, customer: Customer | null, ctx: DianContext): Promise<DianAnswer> {
  if (env.DIAN_MODE === 'live') {
    if (!factusConfigured(env)) return notConnected()
    return sendCreditNote(env, sale, note, customer, settings, ctx.codes)
  }
  return { status: 'aceptada', cufe: await testHash(`${note.number}|${sale.cufe}|${note.amount}|PRUEBA`) }
}

/**
 * Electronic payroll document of one employee for one month (it gets a CUNE).
 * Sent to Factus with the payroll range chosen in Configuración.
 */
export async function sendPayrollToDian(env: Env, settings: InvoicingSettings, run: PayrollRun, employee: Employee): Promise<DianAnswer> {
  if (env.DIAN_MODE === 'live') {
    if (!factusConfigured(env)) return notConnected()
    return sendPayroll(env, run, employee, settings)
  }
  return { status: 'aceptada', cufe: await testHash(`${run.period}|${employee.docNumber}|${run.neto}|PRUEBA`) }
}

const notConnected = (): DianAnswer => ({ status: 'pendiente', message: 'Factus sin configurar: faltan las credenciales (FACTUS_*)' })

/** SHA-384 hex, the same length as a real CUFE, clearly marked as a test in the settings. */
async function testCufe(sale: Sale) {
  return testHash(`${sale.number}|${sale.createdAt}|${sale.total}|PRUEBA`)
}

async function testHash(text: string) {
  const bytes = await crypto.subtle.digest('SHA-384', new TextEncoder().encode(text))
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('')
}
