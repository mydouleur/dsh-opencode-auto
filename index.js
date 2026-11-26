/**
 * dsh-opencode-go-sync — Host plugin.
 *
 * Periodically pulls the workspace's enabled Go catalog from the console
 * personalized model list (`https://opencode.ai/console/api/v1/models`,
 * authenticated) and merge-writes it into the
 * pi-ai `opencode-go` route through the profile config editor, so newly
 * released models appear and delisted ones disappear without touching the
 * user's key configuration. A settings card reads the state through the
 * `opencodeGoSync` Typert Remote (status / refresh / usage).
 *
 * Shape (SPEC §4.1): default-exported Cordis plugin class extending
 * TypertRemoteService (`super(ctx, 'opencodeGoSync')`), with
 * `static inject = ['loader', 'configEditor']` and a schemastery
 * `static Config`. The credentials service stays out of `inject` and is
 * resolved on demand via `ctx.get('credentials')` (SPEC §4.5).
 *
 * @module dsh-opencode-auto
 */
import z from '@deepseek-ai/schemastery'
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { dshCachePath } from '@deepseek-ai/dsh-home-paths'
import { SyncEngine } from './host/sync.js'
import { TYPERT } from './host/remote.js'

export const name = 'opencode-go-sync'

/** Plugin configuration (SPEC §4.2). */
export const Config = z.object({
  enabled: z.boolean().default(true),
  syncIntervalMs: z.number().min(60000).default(3600000),
  timeoutMs: z.number().min(1000).max(60000).default(10000),
  modelsUrl: z.string().default('https://opencode.ai/console/api/v1/models'),
  usageUrl: z.string().default('https://opencode.ai/zen/go/v1/usage'),
  route: z.string().default('opencode-go'),
  baseURL: z.string().default('https://opencode.ai/inference/go/openai/v1'),
})

export class OpencodeGoSync extends TypertRemoteService {
  static inject = ['loader', 'configEditor']
  static Config = Config

  constructor(ctx, config) {
    super(ctx, 'opencodeGoSync')
    this.ctx = ctx
    this.config = config
    this.logger = ctx.logger ?? console
    this.engine = new SyncEngine(ctx, config, {
      // $DSH_HOME/cache/opencode-go-sync/models.json (SPEC §4.3.1).
      cachePath: dshCachePath('opencode-go-sync', 'models.json'),
      logger: this.logger,
    })

    // Remote manifest. The loader auto-registers `exports["./typert"]`
    // artifacts only; this bundle has none (lead-owned package.json), so we
    // register manually — the loader documents this exact escape hatch. The
    // returned disposer is tied to our fiber, so the contribution withdraws
    // when the plugin unloads.
    const typert = ctx.get('typert')
    if (typert && typeof typert.register === 'function') {
      ctx.effect(() => typert.register(TYPERT), 'opencode-go-sync: typert remote manifest')
    } else {
      this.logger.warn('[opencode-go-sync] typert registry unavailable; the settings card cannot reach this plugin')
    }

    // OpenCode Go requires the per-conversation routing header
    // `x-opencode-session` on chat requests, else the server answers
    // 400 MissingSessionID. Live-verified 2026-11-26: dsh-llm-pi-ai's adapter
    // dispatches through its OWN header pipeline (profile headers → this
    // `llm-pi-ai/request-headers` waterfall → harness attribution) and NOT
    // through upstream pi-ai's session-header-wrapped provider objects, so no
    // other component adds the header. We add the real sessionId when the
    // prepared call carries one, and a static fallback otherwise (the server
    // accepts any value; it exists for routing efficiency). Harness
    // attribution is applied after this waterfall, so the header survives.
    ctx.effect(() => ctx.on('llm-pi-ai/request-headers', (request, headers, next) => {
      if (request && request.provider === this.config.route && typeof headers.has === 'function' && !headers.has('x-opencode-session')) {
        const sessionId = typeof request.sessionId === 'string' && request.sessionId.length > 0
          ? request.sessionId
          : 'dsh-opencode-auto'
        headers.set('x-opencode-session', sessionId)
      }
      return next()
    }), 'opencode-go-sync: session header waterfall')

    // Engine lifecycle: cold start + periodic timer inside, full cleanup out.
    ctx.effect(() => {
      const startEngine = () => {
        this.engine.start().catch((error) => {
          this.logger.warn('[opencode-go-sync] cold start failed: ' + ((error && error.message) || error))
        })
      }
      // configEditor.edit is serialized through HMR's runExclusive, which
      // rejects any call made from inside an HMR transaction ("HMR
      // transactions cannot be nested"). Plugin activation runs inside such
      // a transaction, and every async resource created here — including the
      // engine's interval — would inherit that AsyncLocalStorage context
      // forever, so every future pi-ai write would be rejected too. Escape
      // the transaction before starting the engine; the HMR service exposes
      // its AsyncLocalStorage as `executing` (verified 0.2.2-rc.5 — the same
      // escape HMR itself uses when registering config watchers).
      const hmr = ctx.get('hmr')
      const executing = hmr && hmr.executing
      if (executing && typeof executing.exit === 'function') {
        try {
          executing.exit(startEngine)
        } catch (error) {
          this.logger.warn('[opencode-go-sync] HMR context escape failed, starting in-place: ' + ((error && error.message) || error))
          startEngine()
        }
      } else {
        startEngine()
      }
      return () => this.engine.dispose()
    }, 'opencode-go-sync: sync engine lifecycle')
  }

  /**
   * Remote: current sync state for the settings card (SPEC §4.6). The
   * gateway wraps the return value in the `{ ok, value }` wire envelope.
   */
  async status() {
    return this.engine.statusSnapshot()
  }

  /**
   * Remote: trigger one synchronization immediately (single-flight) and
   * answer with the same value as `status` once the attempt settles.
   */
  async refresh() {
    await this.engine.syncNow('manual')
    return this.engine.statusSnapshot()
  }

  /**
   * Remote: plan usage (rolling / weekly / monthly). Degrades to
   * `{ available: false, reason }` — never throws for operational failures,
   * never carries the key.
   */
  async usage() {
    return this.engine.usage()
  }
}

export default OpencodeGoSync
