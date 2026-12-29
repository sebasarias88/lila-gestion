import { Outlet, createHashHistory, createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router'
import { useSession } from './lib/session'
import { staticData } from './lib/backend'
import { Shell } from './components/Shell'
import { LoginPage } from './pages/Login'
import { PosPage } from './pages/Pos'
import { DashboardPage } from './pages/Dashboard'
import { SalesPage } from './pages/Sales'
import { QuotesPage, PublicQuotePage } from './pages/Quotes'
import { InventoryPage } from './pages/Inventory'
import { TransfersPage } from './pages/Transfers'
import { PurchasesPage } from './pages/Purchases'
import { CustomersPage } from './pages/Customers'
import { CashPage } from './pages/Cash'
import { ReceivablesPage } from './pages/Receivables'
import { ExpensesPage } from './pages/Expenses'
import { AuditPage } from './pages/Audit'
import { SettingsPage } from './pages/Settings'
import { WebOrdersPage } from './pages/WebOrders'
import { CountsPage } from './pages/Counts'
import { StockAdjustPage } from './pages/StockAdjust'
import { ReportsPage } from './pages/Reports'
import { TaxesPage } from './pages/Taxes'
import { AccountingPage } from './pages/Accounting'
import { SuggestionsPage } from './pages/Suggestions'
import { BankPage } from './pages/Bank'
import { PayrollPage } from './pages/Payroll'
import { ImportAlegraPage } from './pages/ImportAlegra'
import { SuppliersPage } from './pages/Suppliers'
import { AccountsPage } from './pages/Accounts'
import type { Role } from './lib/types'

const currentUser = () => staticData.users.find(u => u.id === useSession.getState().userId) ?? null

const rootRoute = createRootRoute({ component: Outlet })

const loginRoute = createRoute({ getParentRoute: () => rootRoute, path: '/login', component: LoginPage })

/** Public page the customer opens from WhatsApp: no login, no menu. */
const publicQuoteRoute = createRoute({ getParentRoute: () => rootRoute, path: '/c/$quoteId', component: PublicQuotePage })

const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  beforeLoad: () => {
    if (!currentUser()) throw redirect({ to: '/login' })
  },
  component: () => (
    <Shell>
      <Outlet />
    </Shell>
  ),
})

const home = (role: Role | undefined) => (role === 'owner' ? '/panel' : role === 'accountant' ? '/contabilidad' : '/caja')
const only = (roles: Role[]) => () => {
  const role = currentUser()?.role
  if (!role || !roles.includes(role)) throw redirect({ to: home(role) })
}
const O: Role[] = ['owner']
const OS: Role[] = ['owner', 'seller']
const OA: Role[] = ['owner', 'accountant']

const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: home(currentUser()?.role) })
  },
})

const page = <P extends string>(path: P, component: () => React.ReactNode, roles?: Role[]) =>
  createRoute({ getParentRoute: () => appRoute, path, component, beforeLoad: roles ? only(roles) : undefined })

const routeTree = rootRoute.addChildren([
  loginRoute,
  publicQuoteRoute,
  appRoute.addChildren([
    indexRoute,
    page('/panel', DashboardPage, O),
    page('/caja', PosPage, OS),
    page('/ventas', SalesPage),
    page('/cotizaciones', QuotesPage, OS),
    page('/inventario', InventoryPage),
    page('/traslados', TransfersPage, OS),
    page('/compras', PurchasesPage, OA),
    page('/proveedores', SuppliersPage, OA),
    page('/cuentas', AccountsPage, OA),
    page('/clientes', CustomersPage),
    page('/cierre', CashPage),
    page('/por-cobrar', ReceivablesPage, OA),
    page('/gastos', ExpensesPage),
    page('/auditoria', AuditPage, OA),
    page('/configuracion', SettingsPage, O),
    page('/pedidos-web', WebOrdersPage, OS),
    page('/conteos', CountsPage, OS),
    page('/ajuste-inventario', StockAdjustPage, O),
    page('/reportes', ReportsPage, OA),
    page('/impuestos', TaxesPage, OA),
    page('/contabilidad', AccountingPage, OA),
    page('/sugerido', SuggestionsPage, O),
    page('/bancos', BankPage, OA),
    page('/nomina', PayrollPage, OA),
    page('/importar', ImportAlegraPage, O),
  ]),
])

/**
 * Hash history (#/caja) so the demo works from any static host without
 * server rewrites. The real system will use normal URLs.
 */
export const router = createRouter({ routeTree, defaultPreload: 'intent', history: createHashHistory() })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
