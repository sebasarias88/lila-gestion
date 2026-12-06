import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { Toaster } from 'react-hot-toast'
import { router } from './router'
import { startSync } from './lib/online'
import { startAlerts } from './features/notifications/notifications'
import { auth, mode, refreshBootstrap } from './lib/backend'
import { useSession } from './lib/session'
import './styles.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Local-first demo: queries read from the device, so they keep working offline.
      networkMode: 'offlineFirst',
      refetchOnWindowFocus: false,
    },
  },
})

/**
 * Real system: before drawing, check the device session with the server. The person
 * the server has as active is the truth; without internet the last known data is used.
 */
async function start() {
  if (mode === 'remote') {
    try {
      const status = await auth.status()
      if (status.session) {
        useSession.getState().login(status.session.user.id)
        await refreshBootstrap()
      } else useSession.getState().logout()
    } catch {
      /* offline: keep the cached session and settings */
    }
    window.addEventListener('lila:unauthorized', () => {
      useSession.getState().logout()
      router.navigate({ to: '/login' })
    })
  }
  startSync(queryClient)
  startAlerts()
  render()
}

const render = () =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
        <Toaster position="top-center" toastOptions={{ style: { borderRadius: '14px', fontWeight: 600, fontSize: '14px' } }} />
      </QueryClientProvider>
    </StrictMode>,
  )

start()
