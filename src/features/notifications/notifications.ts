import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { staticData, subscribeAlerts } from '@/lib/mock/db'
import { branchName } from '@/lib/format'
import type { AuditEvent } from '@/lib/types'

export type Notice = { id: string; at: string; html: string; delivered: 'preview' | 'telegram' | 'failed' }

type State = {
  items: Notice[]
  unread: number
  /** Real Telegram chat (owner's phone or the owners' group). Null = preview only. */
  chatId: string | null
  chatTitle: string | null
  add: (n: Notice) => void
  markDelivered: (id: string, delivered: Notice['delivered']) => void
  markRead: () => void
  connect: (chatId: string, title: string) => void
  disconnect: () => void
}

export const useNotifications = create<State>()(
  persist(
    set => ({
      items: [],
      unread: 0,
      chatId: null,
      chatTitle: null,
      add: n => set(s => ({ items: [n, ...s.items].slice(0, 60), unread: s.unread + 1 })),
      markDelivered: (id, delivered) => set(s => ({ items: s.items.map(i => (i.id === id ? { ...i, delivered } : i)) })),
      markRead: () => set({ unread: 0 }),
      connect: (chatId, chatTitle) => set({ chatId, chatTitle }),
      disconnect: () => set({ chatId: null, chatTitle: null }),
    }),
    { name: 'lila-gestion-notifications' },
  ),
)

/** Escapes text for Telegram's HTML mode. */
const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function alertHtml(e: AuditEvent): string {
  const icon = e.severity === 'critical' ? '🚨' : e.severity === 'warning' ? '⚠️' : '✅'
  const who = e.userId === 'web' ? 'lilastore.com.co' : (staticData.users.find(u => u.id === e.userId)?.name ?? '')
  const where = e.branch ? branchName[e.branch] : 'Lila Store'
  return `${icon} <b>${esc(e.action)}</b>\n${esc([where, who].filter(Boolean).join(' · '))}\n${esc(e.detail)}`
}

/** Sends to the real bot when connected; otherwise it only shows in the in-app preview. */
export async function deliver(html: string) {
  const { add, markDelivered, chatId } = useNotifications.getState()
  const id = crypto.randomUUID()
  add({ id, at: new Date().toISOString(), html, delivered: 'preview' })
  if (!chatId) return
  try {
    const res = await fetch('/api/telegram/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chatId, text: html }) })
    markDelivered(id, res.ok ? 'telegram' : 'failed')
  } catch {
    markDelivered(id, 'failed')
  }
}

export function startAlerts() {
  return subscribeAlerts(e => void deliver(alertHtml(e)))
}

export async function telegramApi<T>(path: string, method: 'GET' | 'POST' = 'POST', body?: unknown): Promise<T> {
  const res = await fetch(`/api/telegram/${path}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  const data = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) throw new Error(data.error ?? 'Telegram no está disponible en esta versión del demo')
  return data
}
