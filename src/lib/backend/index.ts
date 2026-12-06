import * as demo from '../mock/db'
import * as remote from './remote'

/**
 * One entry point for the screens. VITE_BACKEND=demo builds the public demo (data in
 * the browser); anything else is the real system on Cloudflare D1.
 */
export const mode: 'demo' | 'remote' = import.meta.env.VITE_BACKEND === 'demo' ? 'demo' : 'remote'
const backend = mode === 'demo' ? demo : remote

export const api = backend.api
export const staticData = backend.staticData
export const findVariant = backend.findVariant
export const subscribeAlerts = backend.subscribeAlerts
export const { auth, refreshBootstrap, ApiError, pendingOffline } = remote
export type { AuthStatus } from './remote'
export type { CashSummary } from '../mock/db'
