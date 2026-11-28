import { Outlet, createHashHistory, createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router'
import { useSession } from './lib/session'
import { staticData } from './lib/mock/db'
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
import { ReportsPage } from './pages/Reports'
import { TaxesPage } from './pages/Taxes'
import { AccountingPage } from './pages/Accounting'
import { SuggestionsPage } from './pages/Suggestions'
import { BankPage } from './pages/Bank'
import { PayrollPage } from './pages/Payroll'
import { ImportAlegraPage } from './pages/ImportAlegra'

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

const ownerOnly = () => {
  if (currentUser()?.role !== 'owner') throw redirect({ to: '/caja' })
}

const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: currentUser()?.role === 'owner' ? '/panel' : '/caja' })
  },
})

const page = <P extends string>(path: P, component: () => React.ReactNode, owner = false) =>
  createRoute({ getParentRoute: () => appRoute, path, component, beforeLoad: owner ? ownerOnly : undefined })

const routeTree = rootRoute.addChildren([
  loginRoute,
  publicQuoteRoute,
  appRoute.addChildren([
    indexRoute,
    page('/panel', DashboardPage, true),
    page('/caja', PosPage),
    page('/ventas', SalesPage),
    page('/cotizaciones', QuotesPage),
    page('/inventario', InventoryPage),
    page('/traslados', TransfersPage),
    page('/compras', PurchasesPage, true),
    page('/clientes', CustomersPage),
    page('/cierre', CashPage),
    page('/por-cobrar', ReceivablesPage, true),
    page('/gastos', ExpensesPage),
    page('/auditoria', AuditPage, true),
    page('/configuracion', SettingsPage, true),
    page('/pedidos-web', WebOrdersPage),
    page('/conteos', CountsPage),
    page('/reportes', ReportsPage, true),
    page('/impuestos', TaxesPage, true),
    page('/contabilidad', AccountingPage, true),
    page('/sugerido', SuggestionsPage, true),
    page('/bancos', BankPage, true),
    page('/nomina', PayrollPage, true),
    page('/importar', ImportAlegraPage, true),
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
