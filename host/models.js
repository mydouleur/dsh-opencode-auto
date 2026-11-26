/**
 * Console model-catalog parsing and the on-disk cache envelope for the
 * opencode-go-sync plugin.
 *
 * Source (verified 2026-11-26): the console's personalized model list
 *   GET https://opencode.ai/console/api/v1/models   (requires a valid Bearer;
 *        anonymous or stale keys answer 401 {"_tag":"Unauthorized"})
 *   -> { "<provider>": { id, name, models: { "<model id>": <models.dev v2
 *        entry> } }, ... }
 * Entries under `opencode-go.models` are the models enabled for this
 * workspace; each value has the same shape as the old public catalog items
 * (id, type, name, limit, modalities, capabilities, go, ...). The provider
 * section is absent when the key has no Go subscription.
 *
 * Only `type === 'chat'` items are synced (decision / embedding entries are
 * excluded). Every field is parsed defensively: `models` must be an object,
 * items may miss any optional field, and `cost` / `go` / `api` sub-objects
 * may be missing or null.
 *
 * @module @local/opencode-go-sync/host/models
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { SyncError, messageOf } from './http.js'

/** Cache envelope schema version (SPEC §4.3.1). */
export const CACHE_VERSION = 1

/**
 * Keys allowed by pi-ai 0.2.2-rc.5's Config schema for `reasoningEfforts`
 * (verified against the installed `@deepseek-ai/dsh-llm-pi-ai` schema and
 * reproduced live: any other key — e.g. the catalog's `none` — makes
 * configEditor reject the whole route write).
 */
const REASONING_LEVELS = new Set(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])

/** The output row of one catalog item: a PiAiModelProfile plus card extras. */

/**
 * Map one raw console model-list payload to syncable model rows.
 *
 * The response is grouped by provider; the `opencode-go` section is the
 * workspace's enabled Go catalog (models.dev v2 entries, keyed by model id).
 *
 * @param {any} body - parsed console `/models` payload.
 * @returns {Array<{ profile: object, limitedRegions: boolean }>}
 * @throws {SyncError} no-go-provider when the `opencode-go` section is
 *   missing, bad-shape when its `models` object is missing, or empty-catalog
 *   when no chat model survives the filter (never wipe a good catalog).
 */
export function mapConsoleModels(body) {
  const section = body && body['opencode-go']
  if (!section || typeof section !== 'object' || Array.isArray(section)) {
    throw new SyncError(
      'no-go-provider',
      'console model list has no "opencode-go" section (key has no Go subscription or no Models read permission)',
    )
  }
  const models = section.models
  if (!models || typeof models !== 'object' || Array.isArray(models)) {
    throw new SyncError('bad-shape', 'console model list "opencode-go" section has no "models" object')
  }
  const seen = new Set()
  const mapped = []
  for (const [entryKey, item] of Object.entries(models)) {
    if (!item || typeof item !== 'object') continue
    // Per SPEC §4.3.5: a missing `type` is treated as non-chat and skipped.
    if (item.type !== 'chat') continue
    // SPEC: the `.models` object key IS the model id; item.id is a fallback
    // away from it only when the entry itself repeats it.
    const id = typeof item.id === 'string' && item.id.length > 0 ? item.id : entryKey
    if (typeof id !== 'string' || id.length === 0 || seen.has(id)) continue
    seen.add(id)

    /** @type {Record<string, any>} PiAiModelProfile — only meaningful fields. */
    const profile = { id }
    if (typeof item.name === 'string' && item.name.length > 0) profile.name = item.name

    const limit = item.limit
    if (limit && typeof limit === 'object') {
      if (Number.isInteger(limit.context) && limit.context >= 1) profile.contextWindow = limit.context
      if (Number.isInteger(limit.output) && limit.output >= 1) profile.maxTokens = limit.output
    }

    const input = mapInputModalities(item.modalities)
    if (input !== null) profile.input = input

    const efforts = mapReasoningEfforts(item.capabilities)
    if (efforts !== null) profile.reasoningEfforts = efforts

    const go = item.go
    mapped.push({
      profile,
      limitedRegions: go !== null && typeof go === 'object' && go.limited_regions === true,
    })
  }
  if (mapped.length === 0) {
    // Fail-safe per SPEC §4.3.3: an empty catalog would otherwise wipe the
    // user's working model list; keep the previous state instead.
    throw new SyncError('empty-catalog', 'console model list listed no chat models; keeping the previous catalog')
  }
  return mapped
}

/**
 * `modalities.input` → pi-ai `input` modality list. Accepts both spelling
 * families (old bare tokens and new MIME types, see notes/api-facts.md §5.7):
 * anything starting with `image` counts as image; `text` counts as text.
 * @returns {string[]|null} null when nothing meaningful is declared.
 */
function mapInputModalities(modalities) {
  if (!modalities || typeof modalities !== 'object' || !Array.isArray(modalities.input)) return null
  const input = []
  for (const entry of modalities.input) {
    if (typeof entry !== 'string') continue
    if (entry === 'text' && !input.includes('text')) input.push('text')
    else if (entry.startsWith('image') && !input.includes('image')) input.push('image')
  }
  return input.length > 0 ? input : null
}

/**
 * `capabilities.reasoning` → pi-ai `reasoningEfforts` dict (level → wire
 * spelling, each effort maps to itself). Not written when unsupported, or
 * when no usable effort list exists.
 *
 * Only `REASONING_LEVELS` keys are accepted by pi-ai 0.2.2-rc.5's Config
 * schema (see the constant above; verified live). The live catalog lists
 * `none` for "reasoning disabled": it is written under the schema key `off`
 * while its value keeps the live wire spelling `none`. Any other unknown
 * effort is dropped — one unknown key rejects the entire route write.
 * @returns {Record<string, string>|null}
 */
function mapReasoningEfforts(capabilities) {
  const reasoning = capabilities && capabilities.reasoning
  if (!reasoning || typeof reasoning !== 'object' || reasoning.supported !== true) return null
  if (!Array.isArray(reasoning.effort)) return null
  /** @type {Record<string, string>} */
  const efforts = {}
  for (const level of reasoning.effort) {
    if (typeof level !== 'string' || level.length === 0) continue
    if (level === 'none') {
      // pi-ai's schema names "reasoning off" `off`; keep the live wire value.
      efforts.off = 'none'
      continue
    }
    if (REASONING_LEVELS.has(level)) {
      efforts[level] = level
      continue
    }
    // Unknown keys are dropped on purpose (the pi-ai schema would reject them).
  }
  return Object.keys(efforts).length > 0 ? efforts : null
}

/**
 * Drop every field outside the known cache shape (id/name/contextWindow/
 * maxTokens/input/reasoningEfforts/limitedRegions); returns null when the id
 * is unusable.
 *
 * `reasoningEfforts` keys are filtered to the pi-ai 0.2.2-rc.5 Config enum
 * (`REASONING_LEVELS`): caches written before the enum fix may contain a
 * `none` key that would make the cold-start pi-ai write fail. Those stale
 * keys are dropped (not remapped — the next live sync rebuilds the correct
 * `off: 'none'` shape); values stay string-or-null.
 * @param {any} value - one raw cache entry.
 */
function sanitizeCacheModel(value) {
  if (!value || typeof value !== 'object' || typeof value.id !== 'string' || value.id.length === 0) return null
  /** @type {Record<string, any>} */
  const model = { id: value.id }
  if (typeof value.name === 'string' && value.name.length > 0) model.name = value.name
  if (Number.isInteger(value.contextWindow) && value.contextWindow >= 1) model.contextWindow = value.contextWindow
  if (Number.isInteger(value.maxTokens) && value.maxTokens >= 1) model.maxTokens = value.maxTokens
  if (Array.isArray(value.input)) {
    const input = value.input.filter((entry) => entry === 'text' || entry === 'image')
    if (input.length > 0) model.input = [...new Set(input)]
  }
  if (value.reasoningEfforts && typeof value.reasoningEfforts === 'object' && !Array.isArray(value.reasoningEfforts)) {
    const entries = Object.entries(value.reasoningEfforts)
      .filter(([key, val]) => REASONING_LEVELS.has(key) && (typeof val === 'string' || val === null))
    if (entries.length > 0) model.reasoningEfforts = Object.fromEntries(entries)
  }
  model.limitedRegions = value.limitedRegions === true
  return model
}

/**
 * Read and validate the cache envelope
 * `{ version: 1, syncedAt, models: [...] }`. Any defect returns null so the
 * caller falls back to a live fetch (SPEC §4.3.1).
 * @param {string} path - absolute cache file path.
 * @returns {Promise<{ syncedAt: string, models: object[] } | null>}
 */
export async function loadCacheEnvelope(path) {
  let parsed
  try {
    parsed = JSON.parse(await readFile(path, 'utf8'))
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || parsed.version !== CACHE_VERSION) return null
  if (typeof parsed.syncedAt !== 'string' || !Array.isArray(parsed.models)) return null
  const models = parsed.models.map(sanitizeCacheModel).filter((model) => model !== null)
  if (models.length === 0) return null
  return { syncedAt: parsed.syncedAt, models }
}

/**
 * Persist the cache envelope with a tmp+rename atomic commit. Best-effort:
 * a lost cache only costs one extra live fetch on the next start.
 * @param {string} path
 * @param {{ version: number, syncedAt: string, models: object[] }} envelope
 * @param {{ warn?: (message: string) => void }} [logger]
 * @returns {Promise<boolean>} whether the write committed.
 */
export async function saveCacheEnvelope(path, envelope, logger) {
  try {
    await mkdir(dirname(path), { recursive: true })
    const tmp = `${path}.${String(process.pid)}.tmp`
    await writeFile(tmp, `${JSON.stringify(envelope, null, 2)}\n`, { mode: 0o600 })
    await rename(tmp, path)
    return true
  } catch (error) {
    logger?.warn?.(`[opencode-go-sync] cache write failed (best-effort, kept in memory): ${messageOf(error)}`)
    return false
  }
}
