import type { Customer, InvoicingSettings, Sale } from '../../src/lib/types'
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

async function sendWithProvider(_env: Env, _settings: InvoicingSettings, _sale: Sale, _customer: Customer | null): Promise<DianAnswer> {
  // Pending: provider chosen on Saturday's meeting.
  return { status: 'pendiente', message: 'Proveedor de facturación electrónica sin conectar' }
}

/** SHA-384 hex, the same length as a real CUFE, clearly marked as a test in the settings. */
async function testCufe(sale: Sale) {
  const bytes = await crypto.subtle.digest('SHA-384', new TextEncoder().encode(`${sale.number}|${sale.createdAt}|${sale.total}|PRUEBA`))
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('')
}
