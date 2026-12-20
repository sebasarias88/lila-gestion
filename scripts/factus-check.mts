/**
 * Factus sandbox check: run it on your Mac (it talks to Factus directly).
 *
 *   node --experimental-strip-types scripts/factus-check.mts
 *
 * It reads the FACTUS_* values of .dev.vars, signs in, lists the numbering ranges,
 * sends one test invoice to "consumidor final", a credit note over it, and downloads
 * the PDF into scripts/output/. Nothing here touches the database of the system.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { billBody, billPdf, creditNoteBody, factusFetch, numberingRanges } from '../worker/dian/factus.ts'

const vars = Object.fromEntries(
  readFileSync(new URL('../.dev.vars', import.meta.url), 'utf8')
    .split('\n')
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('#') && l.includes('='))
    .map(l => [
      l.slice(0, l.indexOf('=')).trim(),
      l
        .slice(l.indexOf('=') + 1)
        .trim()
        .replace(/^"|"$/g, ''),
    ]),
)
const env = vars as never
const ok = (m: string, x?: unknown) => console.log('✅', m, x ?? '')
const bad = (m: string, x?: unknown) => {
  console.log('❌', m, typeof x === 'string' ? x : JSON.stringify(x, null, 2))
  process.exitCode = 1
}

const ranges = await numberingRanges(env)
ok(`Token y ${ranges.length} rangos activos`)
for (const r of ranges) console.log(`   #${r.id} ${r.document} · ${r.prefix} ${r.from}-${r.to} · va en ${r.current}`)

const now = new Date().toISOString()
const sale = {
  id: crypto.randomUUID(),
  number: 'PRUEBA-1',
  docType: 'factura',
  dianStatus: 'pendiente',
  cufe: null,
  priceList: 'detal',
  branch: 'armenia',
  sellerId: 'x',
  customerId: null,
  // Prices with IVA included, as the store sells them.
  lines: [
    { variantId: 'v1', name: 'Shampoo de prueba', qty: 2, unitPrice: 35900, taxRate: 19, unitCost: 15000 },
    { variantId: 'v2', name: 'Labial de prueba', qty: 1, unitPrice: 18500, taxRate: 19, unitCost: 8000 },
  ],
  payments: [{ methodId: 'efectivo', accountId: null, amount: 90300, surcharge: 0 }],
  subtotal: 90300,
  surchargeTotal: 0,
  total: 90300,
  tax: 14418,
  cost: 38000,
  createdAt: now,
  status: 'activa',
  creditNotes: [],
} as never as Parameters<typeof billBody>[0]
const settings = { factusRangeId: Number(vars.FACTUS_RANGE_ID) || undefined, factusCreditNoteRangeId: Number(vars.FACTUS_NOTE_RANGE_ID) || undefined } as never
const methods = [{ id: 'efectivo', kind: 'inmediato', accountId: null }] as never

const body = billBody(sale, null, settings, methods, { v1: '7701234567890', v2: '7709876543210' })
console.log('   Factura enviada:', JSON.stringify(body))
let number = ''
try {
  const j = await factusFetch<{ data?: { bill?: { number?: string; cufe?: string; links?: { qr?: string; public_url?: string } } } }>(env, '/v2/bills/validate', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  const bill = j.data?.bill
  number = bill?.number ?? ''
  if (bill?.cufe) ok(`Factura ${number} aceptada`, { cufe: bill.cufe.slice(0, 20) + '…', qr: bill.links?.qr, url: bill.links?.public_url })
  else bad('Factus no devolvió CUFE', j)
} catch (e) {
  bad('Factura rechazada', (e as { body?: unknown }).body ?? (e as Error).message)
}

if (number) {
  const sold = { ...sale, dianNumber: number, dianStatus: 'aceptada' } as typeof sale
  const note = {
    id: crypto.randomUUID(),
    number: 'NC-PRUEBA',
    reason: 'Devolución de prueba',
    amount: 18500,
    lines: [{ variantId: 'v2', qty: 1 }],
    createdAt: now,
    approvedBy: 'x',
    refund: [{ method: 'efectivo', amount: 18500 }],
  } as never
  try {
    const j = await factusFetch<{ data?: { credit_note?: { number?: string; cude?: string } } }>(env, '/v2/credit-notes/validate', {
      method: 'POST',
      body: JSON.stringify(creditNoteBody(sold, note, null, settings, { v2: '7709876543210' })),
    })
    const cn = j.data?.credit_note
    cn?.cude ? ok(`Nota crédito ${cn.number} aceptada`) : bad('La nota crédito no devolvió CUDE', j)
  } catch (e) {
    bad('Nota crédito rechazada', (e as { body?: unknown }).body ?? (e as Error).message)
  }
  try {
    const pdf = await billPdf(env, number)
    mkdirSync(new URL('./output/', import.meta.url), { recursive: true })
    writeFileSync(new URL(`./output/${pdf.fileName.replace(/[^\w.-]/g, '_')}`, import.meta.url), Buffer.from(pdf.base64, 'base64'))
    ok(`PDF guardado en scripts/output/${pdf.fileName}`)
  } catch (e) {
    bad('No se pudo descargar el PDF', (e as Error).message)
  }
}
