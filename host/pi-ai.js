/**
 * Writing the synced model list into dsh-llm-pi-ai's `opencode-go` route
 * through the profile config editor — the "simple path" of SPEC §2.
 *
 * Verified against dsh-config-editor src (edit validates the entry belongs to
 * the profile root Include, is ACTIVE, and is not overridden by a home patch
 * or CLI overlay) and dsh-llm-pi-ai's volatile `providers` field (edits commit
 * in place, the plugin does not restart; notes/pi-ai-route.md §1/§2).
 *
 * Merge rules (SPEC §4.4, do not relax):
 * - write ONLY `providers[route]`; every other provider entry is left alone;
 * - preserve the user's existing route fields (displayName / headers /
 *   timeoutMs / …) via `...cur`;
 * - keep the user's `apiKeyEnv` when already configured, never overwrite a
 *   credential reference;
 * - force route-level `api: 'openai-completions'`: a mixed-protocol catalog
 *   route has no sharedCatalogApi, so out-of-catalog models need a route-level
 *   protocol (notes/pi-ai-route.md §1);
 * - `models` is wholesale-replace semantics (that is the field's meaning);
 * - `modelOverrides` is mutually exclusive with `models`: when the user has
 *   one, we skip the write and report instead of silently dropping their
 *   configuration.
 *
 * @module @local/opencode-go-sync/host/pi-ai
 */
import { SyncError } from './http.js'

/** pi-ai bundle package name as mounted in the profile. */
export const PI_AI_PACKAGE = '@deepseek-ai/dsh-llm-pi-ai'

/** Default credential reference for the route when the user set none. */
export const DEFAULT_API_KEY_ENV = 'OPENCODE_GO_API_KEY'

/** Route-level protocol forced onto the synced catalog (SPEC §4.4). */
export const ROUTE_API = 'openai-completions'

/**
 * Locate the pi-ai loader entry. Any plugin may edit any uniquely-addressable
 * profile entry through the config editor (notes/pi-ai-route.md §2).
 * @param {object} loader - the Cordis `loader` service.
 * @returns {object|null} the entry, or null when not mounted.
 */
export function findPiAiEntry(loader) {
  if (!loader || typeof loader.entries !== 'function') return null
  for (const entry of loader.entries()) {
    if (entry && entry.options && entry.options.name === PI_AI_PACKAGE) return entry
  }
  return null
}

/**
 * Merge-write `models` into pi-ai's `providers[route]`.
 *
 * @param {object} ctx - the plugin context (`loader` + `configEditor` injected).
 * @param {object} options
 * @param {string} options.route - target route name (default `opencode-go`).
 * @param {string} options.baseURL - baseURL written into the route profile.
 * @param {object[]} options.models - the mapped PiAiModelProfile list.
 * @throws {Error} `pi-ai entry not found` when pi-ai is not mounted, a
 *   model-overrides conflict, or any `configEditor.edit` validation failure —
 *   all are recorded as `lastError` by the caller, never thrown at the user.
 */
export async function writeRouteModels(ctx, { route, baseURL, models }) {
  const loader = ctx.get('loader')
  const piAiEntry = findPiAiEntry(loader)
  if (piAiEntry === null) {
    throw new SyncError('pi-ai-missing', 'pi-ai entry not found')
  }
  const configEditor = ctx.configEditor
  if (!configEditor || typeof configEditor.edit !== 'function') {
    throw new SyncError('config-editor-missing', 'configEditor service is unavailable')
  }
  await configEditor.edit(piAiEntry, (current, inherited) => {
    const providers = (current && current.providers) || {}
    const inheritedProviders = (inherited && inherited.providers) || {}
    const cur = providers[route] ?? inheritedProviders[route] ?? {}
    const modelOverrides = cur.modelOverrides
    if (modelOverrides !== undefined && modelOverrides !== null && typeof modelOverrides === 'object') {
      // SPEC §4.4: never silently drop the user's modelOverrides.
      throw new SyncError(
        'model-overrides-conflict',
        `route "${route}" has user-configured modelOverrides (mutually exclusive with a managed models list); sync skipped to preserve it`,
      )
    }
    return {
      ...current,
      providers: {
        ...providers,
        [route]: {
          ...cur,
          apiKeyEnv: cur.apiKeyEnv ?? DEFAULT_API_KEY_ENV,
          api: ROUTE_API,
          baseURL,
          models,
        },
      },
    }
  })
}
