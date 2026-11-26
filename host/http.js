/**
 * Shared HTTP helper for the OpenCode Go endpoints.
 *
 * Security: the bearer key is only ever placed in the Authorization header.
 * It is never interpolated into error messages, logs, state, or RPC values.
 *
 * @module @local/opencode-go-sync/host/http
 */

/** Coded failure for one endpoint operation; `code` is a stable machine key. */
export class SyncError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'SyncError'
    this.code = code
  }
}

/** Normalize any thrown value to a short, secret-free diagnostic string. */
export function messageOf(error) {
  if (error && typeof error === 'object') {
    const code = typeof error.code === 'string' ? error.code : null
    const message = typeof error.message === 'string' ? error.message : null
    if (code !== null && message !== null) return `${code}: ${message}`
    if (message !== null) return message
  }
  return String(error)
}

/**
 * Fetch one JSON document with a hard timeout.
 *
 * @param {string} url
 * @param {object} options
 * @param {number} options.timeoutMs - per-request deadline.
 * @param {string} [options.bearer] - optional API key; sent as Bearer when present.
 * @param {AbortSignal} [options.signal] - external cancellation (plugin dispose).
 * @param {Function} [options.fetchImpl] - injectable fetch for tests.
 * @returns {Promise<any>} the parsed JSON body.
 * @throws {SyncError} codes: timeout | network | unauthorized | http-<status> | bad-json
 */
export async function fetchJson(url, { timeoutMs, bearer, signal, fetchImpl } = {}) {
  const impl = fetchImpl ?? globalThis.fetch
  const timeout = AbortSignal.timeout(timeoutMs)
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
  const headers = { Accept: 'application/json' }
  if (typeof bearer === 'string' && bearer.length > 0) headers.Authorization = `Bearer ${bearer}`
  let response
  try {
    response = await impl(url, { headers, signal: combined })
  } catch (error) {
    if (timeout.aborted) throw new SyncError('timeout', `request timed out after ${String(timeoutMs)}ms`)
    if (signal && signal.aborted) throw new SyncError('aborted', 'request aborted')
    throw new SyncError('network', `request failed: ${String((error && error.message) || error)}`)
  }
  if (response.status === 401 || response.status === 403) {
    throw new SyncError('unauthorized', `endpoint rejected the credential (HTTP ${String(response.status)})`)
  }
  if (!response.ok) {
    throw new SyncError(`http-${String(response.status)}`, `endpoint answered HTTP ${String(response.status)}`)
  }
  try {
    return await response.json()
  } catch (error) {
    if (timeout.aborted) throw new SyncError('timeout', `request timed out after ${String(timeoutMs)}ms`)
    if (signal && signal.aborted) throw new SyncError('aborted', 'request aborted')
    throw new SyncError('bad-json', 'endpoint answered with non-JSON')
  }
}
