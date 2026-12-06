import type { CreditNote, Customer, Employee, InvoicingSettings, PayrollRun, Sale } from '../../src/lib/types'
import type { Env } from '../env'

export type DianAnswer = { status: 'aceptada' | 'rechazada' | 'pendiente'; cufe?: string; message?: string }

/**
 * The only place that talks to the electronic-invoicing provider.
 *
 * Until the accountant and Diana choose the provider (MATIAS API, Nextpyme, Dataico…),
 * DIAN_MODE is "simulated": documents are accepted with a test CUFE so the whole flow
 * can be tried. Connecting the real provider means writing `sendWithProvider` below;
 * nothing else in the system changes.
 */
export async function sendToDian(env: Env, settings: InvoicingSettings, sale: Sale, customer: Customer | null): Promise<DianAnswer> {
  if (env.DIAN_MODE === 'live') return sendWithProvider(env, settings, sale, customer)
  return { status: 'aceptada', cufe: await testCufe(sale) }
}

/** Electronic credit note (it references the CUFE of the invoice it corrects). */
export async function sendCreditNoteToDian(env: Env, settings: InvoicingSettings, sale: Sale, note: CreditNote, customer: Customer | null): Promise<DianAnswer> {
  if (env.DIAN_MODE === 'live') return sendCreditNoteWithProvider(env, settings, sale, note, customer)
  return { status: 'aceptada', cufe: await testHash(`${note.number}|${sale.cufe}|${note.amount}|PRUEBA`) }
}

/** Electronic payroll document of one employee for one month (it gets a CUNE). */
export async function sendPayrollToDian(env: Env, settings: InvoicingSettings, run: PayrollRun, employee: Employee): Promise<DianAnswer> {
  if (env.DIAN_MODE === 'live') return sendPayrollWithProvider(env, settings, run, employee)
  return { status: 'aceptada', cufe: await testHash(`${run.period}|${employee.docNumber}|${run.neto}|PRUEBA`) }
}

async function sendCreditNoteWithProvider(_env: Env, _settings: InvoicingSettings, _sale: Sale, _note: CreditNote, _customer: Customer | null): Promise<DianAnswer> {
  return { status: 'pendiente', message: 'Proveedor de facturación electrónica sin conectar' }
}

async function sendPayrollWithProvider(_env: Env, _settings: InvoicingSettings, _run: PayrollRun, _employee: Employee): Promise<DianAnswer> {
  return { status: 'pendiente', message: 'Proveedor de facturación electrónica sin conectar' }
}

async function sendWithProvider(_env: Env, _settings: InvoicingSettings, _sale: Sale, _customer: Customer | null): Promise<DianAnswer> {
  // Pending: provider chosen on Saturday's meeting.
  return { status: 'pendiente', message: 'Proveedor de facturación electrónica sin conectar' }
}

/** SHA-384 hex, the same length as a real CUFE, clearly marked as a test in the settings. */
async function testCufe(sale: Sale) {
  return testHash(`${sale.number}|${sale.createdAt}|${sale.total}|PRUEBA`)
}

async function testHash(text: string) {
  const bytes = await crypto.subtle.digest('SHA-384', new TextEncoder().encode(text))
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('')
}
