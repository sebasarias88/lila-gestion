import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { Toaster } from 'react-hot-toast'
import { router } from './router'
import { startSync } from './lib/online'
import { startAlerts } from './features/notifications/notifications'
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

startSync(queryClient)
startAlerts()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster position="top-center" toastOptions={{ style: { borderRadius: '14px', fontWeight: 600, fontSize: '14px' } }} />
    </QueryClientProvider>
  </StrictMode>,
)
