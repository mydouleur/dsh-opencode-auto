# dsh-opencode-go-sync

A [DeepSeek Harness](https://github.com/deepseek-ai) (DSH) plugin that keeps the
`opencode-go` model route in sync with **your workspace's enabled Go models**
(`https://opencode.ai/console/api/v1/models` → the `opencode-go` section) and
shows models, sync status and plan usage in Settings.

- **Auto sync** — fetches your personalized console model list every 60 minutes
  (configurable): models you enable on the console's **Go** tab appear in the
  DSH model selector, models you disable disappear. SWR semantics: a local
  cache restores the list instantly after a restart, failures never overwrite
  the last good catalog.
- **Settings card** — current model list (context window, region-limited / new
  badges), last sync time and source (live / cache), recent error, and plan
  usage bars (rolling / weekly / monthly) when a credential is available.
- **Credential-safe** — never touches your key configuration. The API key is
  only read through the DSH credentials seam (`OPENCODE_GO_API_KEY`). The
  console model list requires a valid key; when the key is missing or rejected
  the plugin keeps the previous model list and shows the error on the card
  instead of falling back to the public catalog.

## Install

In DSH: **Plugins → Add plugin** and pick this directory (or a checkout of this
repository). The plugin activates immediately and survives restarts.

Requirements: DSH 0.2.2-rc.x with the built-in `@deepseek-ai/dsh-llm-pi-ai`
model provider (ships with DSH Desktop), and an OpenCode **Go** subscription
whose key is stored in DSH credentials as `OPENCODE_GO_API_KEY`.

## Configuration

All options live in the plugin's config (Settings → Plugins → OpenCode Go
model sync, or the profile's plugin config):

| Field | Default | Description |
|---|---|---|
| `enabled` | `true` | Master switch |
| `syncIntervalMs` | `3600000` | Sync period (min 60000) |
| `timeoutMs` | `10000` | Per-request timeout (1000–60000) |
| `modelsUrl` | `https://opencode.ai/console/api/v1/models` | Personalized model list (key required) |
| `usageUrl` | `https://opencode.ai/zen/go/v1/usage` | Go plan usage endpoint |
| `route` | `opencode-go` | Target pi-ai route |
| `baseURL` | `https://opencode.ai/inference/go/openai/v1` | Chat baseURL written into the route |

## Credential

Store a valid OpenCode key (personal or service-account, with **Models › Read**)
in DSH credentials under the reference `OPENCODE_GO_API_KEY`. Without it the
plugin cannot fetch your personalized list and reports `missing-credential` on
the card; usage bars need the same key.

## How it works

```
timer / manual refresh → GET /console/api/v1/models (Bearer)
  → take the "opencode-go" provider section (your enabled Go models)
  → keep type === 'chat' entries, map to pi-ai model profiles
  → configEditor.edit(pi-ai, merge providers['opencode-go'])
  → emit 'llm/models-updated' so the model selector refreshes immediately
  → persist cache atomically ($DSH_HOME/cache/opencode-go-sync/models.json)
```

The merge preserves every existing field of your route configuration
(`displayName`, `headers`, `timeoutMs`, an already-configured `apiKeyEnv`, …)
and skips the write entirely when you maintain `modelOverrides` yourself
(the two are mutually exclusive in pi-ai).

## License

MIT
