/**
 * The SWR sync engine (SPEC §4.3):
 *
 * Sync source: the authenticated console model list
 * (`GET https://opencode.ai/console/api/v1/models`), i.e. the workspace's
 * enabled Go catalog. A valid Bearer is mandatory (anonymous requests answer
 * 401), so a sync without a resolvable key fails before any network call.
 *
 *   cold start  → cache (rewrite into pi-ai immediately, list survives a
 *                 restart) → background console revalidation; no cache →
 *                 console pull
 *   periodic    → every syncIntervalMs, single-flight, AbortController + timeout
 *   failures    → only lastError/lastAttemptAt move; models, cache, and the
 *                 pi-ai route configuration keep their last good values
 *   success     → fetch → map → configEditor.edit → atomic cache → memory
 *                 state → ctx.emit('llm/models-updated', route)
 *
 * `isNew` follows SPEC §4.6 option (a): an id is "new" when the fetched list
 * has it but the previously persisted cache did not. With no prior cache there
 * is no baseline, so nothing is flagged until the first successful sync.
 *
 * @module @local/opencode-go-sync/host/sync
 */
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { fetchJson, messageOf } from './http.js'
import { CACHE_VERSION, loadCacheEnvelope, mapConsoleModels, saveCacheEnvelope } from './models.js'
import { writeRouteModels } from './pi-ai.js'
import { USAGE_TIMEOUT_MS, fetchUsage } from './usage.js'

/** Credential reference used for Bearer on /usage and (mandatory) on the console model list. */
export const CREDENTIAL_REF_NAME = 'OPENCODE_GO_API_KEY'

/** One-shot retry when a cold-start pi-ai rewrite races plugin activation. */
const COLD_START_WRITE_RETRY_MS = 10000

/**
 * Build one display model for the settings card (SPEC §4.6 status value).
 * Only known fields are emitted; the rest stay absent.
 */
function toDisplayModel(model, isNew) {
  return {
    id: model.id,
    ...(typeof model.name === 'string' ? { name: model.name } : {}),
    ...(Number.isInteger(model.contextWindow) ? { contextWindow: model.contextWindow } : {}),
    ...(Number.isInteger(model.maxTokens) ? { maxTokens: model.maxTokens } : {}),
    limitedRegions: model.limitedRegions === true,
    isNew: isNew === true,
  }
}

export class SyncEngine {
  /**
   * @param {object} ctx - plugin context (loader + configEditor injected).
   * @param {object} config - the plugin's validated Config (SPEC §4.2).
   * @param {object} options
   * @param {string} options.cachePath - absolute cache file path.
   * @param {{ info?: Function, warn?: Function }} [options.logger]
   */
  constructor(ctx, config, { cachePath, logger }) {
    this.ctx = ctx
    this.config = config
    this.cachePath = cachePath
    this.logger = logger
    this.models = []
    this.profiles = []
    this.syncedAt = null
    this.source = 'none'
    this.lastError = null
    this.lastAttemptAt = null
    /** @type {Set<string>|null} ids of the last persisted snapshot (isNew baseline) */
    this.previousIds = null
    this.inFlight = null
    this.timer = null
    this.writeRetryTimer = null
    this.attemptController = null
    this.disposeController = new AbortController()
    /** Serial chain for every pi-ai write (cold cache, live, delayed retry). */
    this.writeChain = Promise.resolve()
    this.disposed = false
  }

  /**
   * Cold start (SPEC §4.3.1): serve the cache immediately by rewriting it
   * into pi-ai (never blocks on the network), then revalidate against live.
   */
  async start() {
    if (!this.config.enabled) return
    const cached = await loadCacheEnvelope(this.cachePath)
    if (this.disposed) return
    if (cached !== null && !this.disposed) {
      this.previousIds = new Set(cached.models.map((model) => model.id))
      this.profiles = cached.models.map(stripCardFields)
      this.models = cached.models.map((model) => toDisplayModel(model, false))
      this.syncedAt = cached.syncedAt
      this.source = 'cache'
      try {
        await this.enqueuePiAiWrite(this.profiles)
        // pi-ai does not emit for models-only changes (notes/pi-ai-route.md §2):
        // after our own write we announce the refresh ourselves.
        if (!this.disposed) {
          try { this.ctx.emit('llm/models-updated', this.config.route) } catch (error) { this.logger?.warn?.(`[opencode-go-sync] models-updated emit failed: ${(error && error.message) || error}`) }
        }
      } catch (error) {
        this.lastError = messageOf(error)
        this.armWriteRetry()
      }
    }
    // The cache write above can race plugin disposal: never arm the timer or
    // start a background sync after the engine has been disposed (A11).
    if (this.disposed) return
    // SWR: confirm/refresh in the background; without a cache this is the
    // initial live pull. Errors land in lastError (SPEC §4.3.3), never crash.
    this.syncNow('startup').catch(() => {})
    this.timer = setInterval(() => {
      this.syncNow('timer').catch(() => {})
    }, this.config.syncIntervalMs)
    if (typeof this.timer.unref === 'function') this.timer.unref()
  }

  /** Dispose: stop timers and abort any in-flight fetch. */
  dispose() {
    this.disposed = true
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
    this.clearWriteRetry()
    if (this.attemptController !== null) {
      this.attemptController.abort()
      this.attemptController = null
    }
    this.disposeController.abort()
  }

  /**
   * Single-flight synchronization (SPEC §4.3.2). Concurrent callers share one
   * attempt; a disabled engine no-ops.
   * @param {string} trigger - 'startup' | 'timer' | 'manual' (diagnostics only).
   * @returns {Promise<boolean>} whether a live sync succeeded.
   */
  syncNow(trigger) {
    if (this.disposed || !this.config.enabled) return Promise.resolve(false)
    if (this.inFlight !== null) return this.inFlight
    const attempt = this.doSync(trigger).finally(() => {
      if (this.inFlight === attempt) this.inFlight = null
    })
    this.inFlight = attempt
    return attempt
  }

  /** One full synchronization attempt; every failure preserves good state. */
  async doSync(trigger) {
    this.lastAttemptAt = new Date().toISOString()
    const controller = new AbortController()
    this.attemptController = controller
    try {
      // The console model list is authenticated: it is the key's personalized
      // workspace catalog, so a valid Bearer is mandatory (anonymous requests
      // answer 401). A missing credential fails the attempt without touching
      // models/cache/pi-ai (SPEC §4.3.3); a rejected key surfaces as the
      // fetchJson `unauthorized` error in lastError.
      const bearer = await this.resolveKey()
      if (bearer === undefined) {
        this.lastError = 'missing-credential: OPENCODE_GO_API_KEY is not configured or could not be resolved; the console model list requires a valid key'
        return false
      }
      const body = await fetchJson(this.config.modelsUrl, {
        timeoutMs: this.config.timeoutMs,
        bearer,
        signal: controller.signal,
      })
      const mapped = mapConsoleModels(body)
      const profiles = mapped.map((entry) => entry.profile)
      if (this.disposed) return false
      await this.enqueuePiAiWrite(profiles)
      // The awaited write can race disposal; skip state/cache side effects then.
      if (this.disposed) return false
      const syncedAt = new Date().toISOString()
      const snapshot = mapped.map((entry) => ({ ...entry.profile, limitedRegions: entry.limitedRegions }))
      await saveCacheEnvelope(this.cachePath, { version: CACHE_VERSION, syncedAt, models: snapshot }, this.logger)
      const previousIds = this.previousIds
      this.models = snapshot.map((model) => toDisplayModel(model, previousIds !== null && !previousIds.has(model.id)))
      this.profiles = profiles
      this.previousIds = new Set(snapshot.map((model) => model.id))
      this.syncedAt = syncedAt
      this.source = 'live'
      this.lastError = null
      this.clearWriteRetry()
      if (!this.disposed) {
        try { this.ctx.emit('llm/models-updated', this.config.route) } catch (error) { this.logger?.warn?.(`[opencode-go-sync] models-updated emit failed: ${(error && error.message) || error}`) }
      }
      this.logger?.info?.(`[opencode-go-sync] sync(${trigger}) ok: ${String(snapshot.length)} chat models on route "${this.config.route}"`)
      return true
    } catch (error) {
      if (!this.disposed) this.lastError = messageOf(error)
      return false
    } finally {
      if (this.attemptController === controller) this.attemptController = null
    }
  }

  /**
   * Resolve the API key through the credentials seam (SPEC §4.5). The key is
   * never cached, logged, or placed in state — only returned to the caller
   * for an Authorization header. Missing service/value resolves to undefined.
   * @returns {Promise<string|undefined>}
   */
  async resolveKey() {
    const credentials = this.ctx.get('credentials')
    if (!credentials || typeof credentials.resolve !== 'function') return undefined
    try {
      const hit = await credentials.resolve(credentialRef(CREDENTIAL_REF_NAME))
      const value = hit && hit.value
      return typeof value === 'string' && value.length > 0 ? value : undefined
    } catch {
      return undefined
    }
  }

  /**
   * Plan usage (SPEC §4.6). Missing credential degrades gracefully to
   * `{ available: false, reason: 'missing-credential' }`; operational errors
   * return coded reasons instead of throwing. The key never enters the value.
   */
  async usage() {
    const key = await this.resolveKey()
    if (!key) return { available: false, reason: 'missing-credential' }
    try {
      const windows = await fetchUsage({
        url: this.config.usageUrl,
        apiKey: key,
        timeoutMs: USAGE_TIMEOUT_MS,
        signal: this.disposeController.signal,
      })
      return { available: true, ...windows, fetchedAt: new Date().toISOString() }
    } catch (error) {
      return { available: false, reason: (error && error.code) || 'network' }
    }
  }

  /** Card-facing snapshot (SPEC §4.6 status value). */
  statusSnapshot() {
    return {
      models: this.models,
      syncedAt: this.syncedAt,
      source: this.source,
      lastError: this.lastError,
      lastAttemptAt: this.lastAttemptAt,
      route: this.config.route,
      syncIntervalMs: this.config.syncIntervalMs,
    }
  }

  async writeToPiAi(profiles) {
    await writeRouteModels(this.ctx, {
      route: this.config.route,
      baseURL: this.config.baseURL,
      models: profiles,
    })
  }

  /**
   * Serialize every pi-ai write through one chain so a later live write always
   * lands after an older cold-start cache write (SPEC §4.3.2 single-flight).
   */
  enqueuePiAiWrite(profiles) {
    const run = this.writeChain.then(() => this.writeToPiAi(profiles))
    this.writeChain = run.catch(() => {})
    return run
  }

  /**
   * One-shot rewrite retry for the cold-start path: when pi-ai has not
   * finished activating yet the edit is refused; a single delayed retry
   * repairs the route list without any retry storm (SPEC §4.4: wait for the
   * next cycle — this IS the next cycle, shortened, and only once).
   */
  armWriteRetry() {
    if (this.writeRetryTimer !== null || this.disposed || this.profiles.length === 0) return
    this.writeRetryTimer = setTimeout(() => {
      this.writeRetryTimer = null
      if (this.disposed || !this.config.enabled) return
      this.enqueuePiAiWrite(this.profiles)
        .then(() => {
          this.lastError = null
          if (!this.disposed) {
            try { this.ctx.emit('llm/models-updated', this.config.route) } catch (error) { this.logger?.warn?.(`[opencode-go-sync] models-updated emit failed: ${(error && error.message) || error}`) }
          }
        })
        .catch((error) => {
          if (!this.disposed) this.lastError = messageOf(error)
        })
    }, COLD_START_WRITE_RETRY_MS)
    if (typeof this.writeRetryTimer.unref === 'function') this.writeRetryTimer.unref()
  }

  clearWriteRetry() {
    if (this.writeRetryTimer !== null) {
      clearTimeout(this.writeRetryTimer)
      this.writeRetryTimer = null
    }
  }
}

/** Remove card-only fields, keeping exactly the PiAiModelProfile shape. */
function stripCardFields(model) {
  const { limitedRegions, ...profile } = model
  void limitedRegions
  return profile
}
