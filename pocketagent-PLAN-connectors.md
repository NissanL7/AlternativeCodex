# alter Codex — Hermes Connector Framework (v7)

## Context

The user asked to port Hermes Agent's **plugin/connector management** features into alter
Codex (confirmed scope: *framework on MCP*, not the chat-platform integrations). Hermes's
plugin system lives in `plugins/` and `platforms/`:

- `plugins/plugin_loader.py` — directory discovery, manifest (`plugin.yaml`), `plugins.enabled`/`disabled` lists, per-category `provider` selection, passive availability probing, isolation.
- `plugins/plugin_storage.py` — per-plugin isolated state in `<home>/plugin-data/<name>/`; secrets kept out of that dir (separate `secret_scope`/`.env`).
- `plugins/secret_store/` — credential storage.
- `plugins/context_engine` / `memory` / `cron_providers` / `platforms` — the *kinds* of connectors.
- `plugins_context.py` (referenced) — tracked registration with `finalize` on unload.

alter Codex already has an MCP connector transport (`engine/mcp.ts` + `mcpAuth.ts`: streamable-HTTP,
automatic OAuth, tool discovery). This plan layers Hermes's *management* concepts on top of it —
no chat-relay ports, no importlib magic (irrelevant on a phone).

## Progress

- **Manifest** — `McpServerConfig` gained `description?`, `kind?`, `default?` (the `plugin.yaml` fields). `Connector` view adds derived `available?`, `lastError?`, `lastProbedAt?`, `toolCount?`, `dataDir?`.
- **Registry (enable/disable + selection)** — `registerConnector`, `removeConnector`, `enableConnector`, `disableConnector`, `setConnectorDescription`, `defaultConnector`, `selectedConnector(kind)`, `setDefaultConnector`. Immutable updates (mirrors `plugins.enabled/disabled` + `<cat>.provider`).
- **Passive availability** — `listConnectors()` derives availability purely from the cached probe (`mcpCacheSnapshot`), never touching the network (mirrors `describe_without_import` + `probe_availability`). `probeConnector()` does the active handshake+`tools/list`.
- **Lifecycle (connect/register + finalize)** — module-level `activeConnectors` registry; `connectConnector` (idempotent, reuses warm cache), `connectAllEnabled`, `getActiveConnector`/`activeConnectorIds`, `finalizeConnector` (drops + invalidates cache), `finalizeAllConnectors` (unload). Wired into `runTurn` (connect-on-load) and `abortRun`/`removeSession` (finalize-on-unload).
- **Per-connector isolated storage** — `connectorDataDir(id)` (sanitized path `connector-data/<id>/`), `readConnectorData`/`writeConnectorData` on the Workspace, with traversal contained to the connector's own dir. Secrets stay in the server config (OAuth fields) — mirrors `plugin_data_dir` + `secret_scope` separation.
- **Agent surface** — new `list_connectors` tool (engine `TOOLS`) enumerates registered connectors (name/kind/description/enabled/available/toolCount/dataDir) so the lead can discover external capabilities before calling `mcp__*` tools. Threaded via `ToolCtx.connectors`.

## Hermes → alter Codex mapping

| Hermes source | alter Codex |
|---|---|
| `plugin.yaml` (name/description/provider) | `McpServerConfig.description` / `kind` / `default` |
| `plugins.enabled` / `plugins.disabled` | `enableConnector` / `disableConnector` |
| `<cat>.provider` selection | `selectedConnector(kind)` / `setDefaultConnector` / `defaultConnector` |
| `list_category` / `describe_without_import` | `listConnectors` (passive, cache-only) |
| `probe_availability` (active) | `probeConnector` |
| `plugins_context` register/finalize | `connectConnector` / `finalizeConnector` / `finalizeAllConnectors` |
| `plugin_data_dir` + `secret_scope` | `connectorDataDir` + `read/writeConnectorData` (config holds secrets) |

## Tests (smoke.ts)

- **[20]** manifest + passive availability (unprobed → no network; probed → available/toolCount/description/dataDir)
- **[21]** enable/disable + selection registry (fallback to enabled, by-kind, exclusive default, dup-id rejected, mint id, remove)
- **[22]** connect/register + finalize lifecycle (captures session id, idempotent handshake, skips disabled, finalize drops + invalidates, finalizeAll clears)
- **[23]** per-connector isolated storage (round-trip, traversal contained, id sanitized, per-id isolation)

## Acceptance

`npx tsc --noEmit` clean; smoke **175/0** (was 145 → +30 across [20]–[23]). Bundle-marker
symbols (`listConnectors`, `connectAllEnabled`, `finalizeAllConnectors`, `connectorDataDir`,
`list_connectors`) present and wired.

## Notes / future polish

- `Settings.tsx` could surface `description`/`kind` in the connector list (engine already supports them).
- `kind` enables multi-category selection (e.g. a `platform` vs `memory` connector); currently all MCP servers are `kind: 'mcp'`.
