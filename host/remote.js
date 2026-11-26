/**
 * Host-face Typert Remote manifest for the `opencodeGoSync` service
 * (SPEC §4.6), registered manually via `ctx.typert.register(TYPERT)`.
 *
 * Why manual registration: the typert-loader auto-imports a package's
 * `exports["./typert"]` artifact, but this bundle's package.json (owned by
 * the lead) declares no such export. The loader explicitly blesses the manual
 * path — "Manual `ctx.typert.register()` remains available for contributions
 * that do not use a `./typert` artifact (hand-written wire schemas, tests,
 * non-loader compositions)" (dsh-typert-loader lib/index.js).
 *
 * Codec shape: dsh-typert-registry's strict-codec validation (0.2.2-rc.5)
 * requires every codec to carry a `create()` factory. The gateway only calls
 * `create().parse(...)` for present JSON *parameter* fields — our methods
 * declare none — and result values cross the wire via `encode`, which we omit
 * so values pass through unchanged (they are already lossless JSON).
 *
 * Wire envelope note: the gateway wraps every method result in
 * `{ ok: true, value }` / `{ ok: false, error: { code, message, details } }`
 * itself (dsh-api-gateway encodeRpcResult/rpcFailure). The service methods
 * therefore return raw business values and let unexpected throws become the
 * error branch — SPEC §4.6's envelope describes this wire shape, and the
 * client's single unwrapRemote() matches it.
 *
 * @module @local/opencode-go-sync/host/remote
 */

/** Package identity of this bundle (must match package.json `name`). */
export const REMOTE_PACKAGE = '@local/opencode-go-sync'

/** Cordis service key and wire namespace (SPEC §3). */
export const REMOTE_NAMESPACE = 'opencodeGoSync'

/**
 * Strict codec with a pass-through parser. `create` exists to satisfy the
 * registry's strict-codec validation; it is never invoked for our zero-arg
 * methods (see module header).
 * @param {string} typeSymbol
 */
const strictCodec = (typeSymbol) => ({
  mode: 'strict',
  typeSymbol,
  create: () => ({ parse: (value) => value }),
})

/**
 * One direct invocation descriptor.
 * @param {string} method
 * @param {string} resultTypeSymbol
 */
const invocation = (method, resultTypeSymbol) => ({
  id: `${REMOTE_PACKAGE}#${REMOTE_NAMESPACE}/${method}`,
  service: REMOTE_NAMESPACE,
  namespace: REMOTE_NAMESPACE,
  method,
  invocation: { kind: 'direct' },
  parameters: [],
  result: strictCodec(resultTypeSymbol),
})

/** The host-face contribution handed to `ctx.typert.register`. */
export const TYPERT = {
  package: REMOTE_PACKAGE,
  face: 'host',
  schemas: [],
  invocations: [
    invocation('status', `${REMOTE_PACKAGE}#StatusResult`),
    invocation('refresh', `${REMOTE_PACKAGE}#StatusResult`),
    invocation('usage', `${REMOTE_PACKAGE}#UsageResult`),
  ],
  model: { services: [], events: [], objects: [] },
}
