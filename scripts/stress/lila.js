/**
 * Load and stress test for Lila Gestión with k6 (https://k6.io).
 *
 * NEVER point it at production: use a local `wrangler dev` or a staging copy.
 *
 *   k6 run -e BASE=http://localhost:8787 -e EMAIL=diana@gmail.com -e PASSWORD='...' scripts/stress/lila.js
 *   k6 run -e SCENARIO=stress ...      (climbs until it breaks)
 *   k6 run -e SCENARIO=spike ...       (a sudden crowd)
 *
 * What a "user" does here mirrors a real day: the cashier screen polls and sells, the owner
 * looks at sales and cash, the accountant opens the books (the heaviest screen).
 */
import http from 'k6/http'
import { check, sleep } from 'k6'
import { Trend } from 'k6/metrics'

const BASE = __ENV.BASE || 'http://localhost:8787'
const SCENARIO = __ENV.SCENARIO || 'load'

const scenarios = {
  // A normal busy day: 4 registers + owner + accountant, a bit more.
  load: { executor: 'ramping-vus', startVUs: 1, stages: [{ duration: '30s', target: 10 }, { duration: '2m', target: 10 }, { duration: '20s', target: 0 }] },
  // Keep adding people until errors or slow answers appear.
  stress: {
    executor: 'ramping-vus',
    startVUs: 1,
    stages: [
      { duration: '1m', target: 20 },
      { duration: '1m', target: 50 },
      { duration: '1m', target: 100 },
      { duration: '1m', target: 200 },
      { duration: '30s', target: 0 },
    ],
  },
  // Everybody at once (a promotion goes viral).
  spike: { executor: 'ramping-vus', startVUs: 1, stages: [{ duration: '10s', target: 150 }, { duration: '1m', target: 150 }, { duration: '10s', target: 0 }] },
}

export const options = {
  scenarios: { main: scenarios[SCENARIO] },
  thresholds: {
    http_req_failed: ['rate<0.01'], // less than 1% errors
    'http_req_duration{kind:read}': ['p(95)<1500'],
    'http_req_duration{kind:sale}': ['p(95)<2000'],
  },
}

// k6 needs every metric declared up front: one timing per operation.
const OPS = ['products', 'cashSessions', 'createSale', 'sales', 'customers', 'moneyMoves', 'purchases', 'expenses', 'receivables', 'creditMovements', 'collections', 'supplierPayments', 'settlements']
const perOp = Object.fromEntries(OPS.map(name => [name, new Trend(`op_${name}`, true)]))
const trend = name => perOp[name]

export function setup() {
  const res = http.post(`${BASE}/api/auth/login`, JSON.stringify({ email: __ENV.EMAIL, password: __ENV.PASSWORD }), {
    headers: { 'content-type': 'application/json', origin: BASE },
  })
  check(res, { 'login ok': r => r.status === 200 })
  const cookie = res.cookies && Object.values(res.cookies)[0]?.[0]
  const products = rpc({ cookie: `${cookie.name}=${cookie.value}` }, 'products').json('result.products') || []
  const variants = []
  for (const p of products.slice(0, 400)) for (const v of p.variants) if (v.priceRetail > 0) variants.push({ id: v.id, name: p.name, price: v.priceRetail, cost: v.cost || 0, tax: p.taxRate ?? 19 })
  return { cookie: `${cookie.name}=${cookie.value}`, variants }
}

function rpc(auth, name, args = [], kind = 'read') {
  const res = http.post(`${BASE}/api/rpc/${name}`, JSON.stringify({ args }), {
    headers: { 'content-type': 'application/json', origin: BASE, cookie: auth.cookie },
    tags: { kind, name },
  })
  trend(name).add(res.timings.duration)
  check(res, { [`${name} 200`]: r => r.status === 200 })
  return res
}

export default function (data) {
  const role = Math.random()
  if (role < 0.6) {
    // Cashier: looks up stock and sells.
    rpc(data, 'cashSessions')
    const lines = []
    for (let i = 0; i < 1 + Math.floor(Math.random() * 3); i++) {
      const v = data.variants[Math.floor(Math.random() * data.variants.length)]
      if (!lines.some(l => l.variantId === v.id)) lines.push({ variantId: v.id, name: v.name, qty: 1, unitPrice: v.price, taxRate: v.tax, unitCost: v.cost })
    }
    const total = lines.reduce((a, l) => a + l.unitPrice * l.qty, 0)
    rpc(
      data,
      'createSale',
      [{ id: crypto.randomUUID(), docType: 'factura', priceList: 'detal', branch: 'armenia', customerId: null, lines, payments: [{ methodId: 'efectivo', accountId: null, amount: total, surcharge: 0 }], online: true }],
      'sale',
    )
  } else if (role < 0.85) {
    // Owner: sales list, customers, money.
    rpc(data, 'sales')
    rpc(data, 'customers')
    rpc(data, 'moneyMoves')
  } else {
    // Accountant: everything the books are built from.
    for (const name of ['sales', 'purchases', 'expenses', 'receivables', 'creditMovements', 'cashSessions', 'collections', 'supplierPayments', 'moneyMoves', 'settlements'])
      rpc(data, name)
  }
  sleep(1 + Math.random() * 3)
}
