# dsh-opencode-go-sync

A [DeepSeek Harness](https://github.com/deepseek-ai) (DSH) plugin that keeps the
`opencode-go` model route in sync with the live OpenCode Go catalog
(`https://opencode.ai/zen/go/v1/models`) and shows models, sync status and plan
usage in Settings.

- **Auto sync** — fetches the live catalog every 60 minutes (configurable):
  newly released chat models appear in the model selector, delisted ones
  disappear. SWR semantics: a local cache restores the list instantly after a
  restart, failures never overwrite the last good catalog.
- **Settings card** — current model list (context window, region-limited / new
  badges), last sync time and source (live / cache), recent error, and plan
  usage bars (rolling / weekly / monthly) when a credential is available.
- **Credential-safe** — never touches your key configuration. The API key is
  only read through the DSH credentials seam (`OPENCODE_GO_API_KEY`) to call
  the usage endpoint, and is never logged, cached, or returned over RPC.

## Install

In DSH: **Plugins → Add plugin** and pick this directory (or a checkout of this
repository). The plugin activates immediately and survives restarts.

Requirements: DSH 0.2.2-rc.x with the built-in `@deepseek-ai/dsh-llm-pi-ai`
model provider (ships with DSH Desktop).

## Configuration

All options live in the plugin's config (Settings → Plugins → OpenCode Go
model sync, or the profile's plugin config):

| Field | Default | Description |
|---|---|---|
| `enabled` | `true` | Master switch |
| `syncIntervalMs` | `3600000` | Sync period (min 60000) |
| `timeoutMs` | `10000` | Per-request timeout (1000–60000) |
| `modelsUrl` | `https://opencode.ai/zen/go/v1/models` | Catalog endpoint |
| `usageUrl` | `https://opencode.ai/zen/go/v1/usage` | Usage endpoint |
| `route` | `opencode-go` | Target pi-ai route |
| `baseURL` | `https://opencode.ai/zen/go/v1` | baseURL written into the route |

## Usage display (optional)

The usage section needs an API key stored in DSH credentials under the
reference `OPENCODE_GO_API_KEY`. Without it the card simply shows
"usage unavailable" — model sync itself works without any key.

## How it works

```
timer / manual refresh → GET /models (public endpoint)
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
