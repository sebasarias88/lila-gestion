import { useSyncExternalStore } from 'react'
import { onlineManager, type QueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { api } from './mock/db'
import { qk } from './queries'

/**
 * TanStack Query's onlineManager already listens to the browser's online/offline
 * events. The demo adds a manual switch so the owner can see what happens when
 * the internet goes down in the middle of the day.
 */
export const useOnline = () => useSyncExternalStore(cb => onlineManager.subscribe(cb), () => onlineManager.isOnline())

export function setSimulatedOffline(offline: boolean) {
  onlineManager.setOnline(!offline)
}

/** When the connection comes back, send every document that waited in the queue. */
export function startSync(queryClient: QueryClient) {
  return onlineManager.subscribe(async online => {
    if (!online) return
    const id = toast.loading('Volvió el internet: enviando documentos pendientes a la DIAN…')
    const sent = await api.syncPending()
    await queryClient.invalidateQueries({ queryKey: qk.sales })
    toast.success(sent ? `${sent} documento(s) enviados y aceptados por la DIAN` : 'Todo al día, no había pendientes', { id })
  })
}
