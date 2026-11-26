/**
 * Plan-usage fetch and defensive parsing for `GET {usageUrl}` (SPEC §4.5/§4.6).
 *
 * Verified response shape (notes/api-facts.md §2):
 *   { usage: { rolling: { status, percent, resetsAt },
 *              weekly:  { status, percent, resetsAt },
 *              monthly: { status, percent, resetsAt } } }
 * The endpoint is undocumented and may change, so every window and every
 * field degrades to null instead of failing the whole read. The endpoint has
 * two error-envelope dialects ({type:'error',error:{…}} vs {error:{…}}); we
 * only need the HTTP status, so both are irrelevant here (fetchJson maps
 * status → coded error before parsing).
 *
 * @module @local/opencode-go-sync/host/usage
 */
import { fetchJson, SyncError } from './http.js'

/** SPEC §4.6: usage fetches use a fixed 10s timeout. */
export const USAGE_TIMEOUT_MS = 10000

/**
 * @param {object} options
 * @param {string} options.url - usage endpoint URL.
 * @param {string} options.apiKey - Bearer key (required by this endpoint).
 * @param {number} [options.timeoutMs]
 * @param {AbortSignal} [options.signal] - external cancellation (plugin dispose).
 * @param {Function} [options.fetchImpl]
 * @returns {Promise<{ rolling: object|null, weekly: object|null, monthly: object|null }>}
 * @throws {SyncError} timeout | network | aborted | unauthorized | http-<status> | bad-json | bad-shape
 */
export async function fetchUsage({ url, apiKey, timeoutMs = USAGE_TIMEOUT_MS, signal, fetchImpl }) {
  const body = await fetchJson(url, { timeoutMs, bearer: apiKey, signal, fetchImpl })
  const usage = body && body.usage
  if (!usage || typeof usage !== 'object' || Array.isArray(usage)) {
    throw new SyncError('bad-shape', 'usage endpoint payload has no "usage" object')
  }
  return {
    rolling: parseWindow(usage.rolling),
    weekly: parseWindow(usage.weekly),
    monthly: parseWindow(usage.monthly),
  }
}

/**
 * One usage window, tolerating missing or malformed fields.
 * @param {any} window
 * @returns {{ status: string|null, percent: number|null, resetsAt: string|null } | null}
 */
function parseWindow(window) {
  if (!window || typeof window !== 'object' || Array.isArray(window)) return null
  return {
    status: typeof window.status === 'string' ? window.status : null,
    percent: typeof window.percent === 'number' && Number.isFinite(window.percent) ? window.percent : null,
    resetsAt: typeof window.resetsAt === 'string' ? window.resetsAt : null,
  }
}
