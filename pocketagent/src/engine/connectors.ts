// Connectors — Hermes-derived plugin/connector *management* framework layered on
// alter Codex's existing MCP connector transport.
//
// Hermes Agent ships a plugin system (plugins/<kind>/<name>/__init__.py + a
// plugin.yaml manifest, plugins.enabled/disabled lists, per-category `provider`
// selection, passive availability probing, and a register/finalize lifecycle with
// per-plugin isolated storage). This module ports those *management* concepts
// onto the MCP layer:
//
//   - manifest (name / description / kind / enabled / default)   ~ plugin.yaml
//   - enable/disable + selection registry                        ~ plugins.enabled/disabled + <cat>.provider
//   - passive availability (from cache, no network)              ~ read_plugin_description + probe_availability
//   - connect/register-on-load + finalize-on-unload             ~ plugins_context.py tracked registration
//   - per-connector isolated storage (separate from config)      ~ plugin_data_dir + secret_scope separation
//
// The transport (streamable-HTTP MCP) is unchanged and lives in mcp.ts.

import {
  mcpCacheSnapshot,
  mcpInvalidate,
  mcpInitialize,
  mcpListTools,
  type McpServerConfig,
  type McpToolInfo,
} from './mcp';
import { Workspace } from './workspace';

/** A connector is an MCP server enriched with derived availability metadata. */
export interface Connector extends McpServerConfig {
  /** Passive availability: derived from the cached last probe (no network). */
  available?: boolean;
  lastError?: string;
  lastProbedAt?: number;
  toolCount?: number;
  /** Logical storage path, isolated per connector (see connectorDataDir). */
  dataDir?: string;
}

// ---------- manifest / registry (immutable updates; mirrors plugins.enabled/disabled) ----------

export function registerConnector(
  servers: McpServerConfig[],
  cfg: Omit<McpServerConfig, 'id'> & { id?: string },
): McpServerConfig[] {
  // duplicate id → no-op (a disabled plugin stays off even if re-selected)
  if (cfg.id && servers.some((s) => s.id === cfg.id)) return servers;
  const id = cfg.id || `conn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  return [...servers, { ...cfg, id, enabled: cfg.enabled ?? true }];
}

export function removeConnector(servers: McpServerConfig[], id: string): McpServerConfig[] {
  return servers.filter((s) => s.id !== id);
}

export function enableConnector(servers: McpServerConfig[], id: string): McpServerConfig[] {
  return servers.map((s) => (s.id === id ? { ...s, enabled: true } : s));
}

export function disableConnector(servers: McpServerConfig[], id: string): McpServerConfig[] {
  return servers.map((s) => (s.id === id ? { ...s, enabled: false } : s));
}

export function setConnectorDescription(
  servers: McpServerConfig[],
  id: string,
  description: string,
): McpServerConfig[] {
  return servers.map((s) => (s.id === id ? { ...s, description } : s));
}

// ---------- selection registry (mirrors Hermes per-category <cat>.provider) ----------

export function defaultConnector(servers: McpServerConfig[]): McpServerConfig | undefined {
  // a selected default that is disabled is refused (Hermes: refused_as_disabled) → fall back to first enabled
  return servers.find((s) => s.default && s.enabled) ?? servers.find((s) => s.enabled);
}

export function selectedConnector(
  servers: McpServerConfig[],
  kind: string,
): McpServerConfig | undefined {
  const byKind = servers.filter((s) => (s.kind ?? 'mcp') === kind);
  return byKind.find((s) => s.default && s.enabled) ?? byKind.find((s) => s.enabled);
}

export function setDefaultConnector(servers: McpServerConfig[], id: string): McpServerConfig[] {
  return servers.map((s) => ({ ...s, default: s.id === id ? true : false }));
}

// ---------- availability (passive cache read + active probe) ----------

/** Passive listing: availability comes from the cached probe — never touches the network.
 *  Mirrors Hermes's `list_category` / `describe_without_import` (no code executed). */
export function listConnectors(servers: McpServerConfig[]): Connector[] {
  return servers.map((s) => {
    const c: Connector = { ...s, dataDir: connectorDataDir(s.id) };
    const snap = mcpCacheSnapshot(s.id);
    if (snap) {
      if (snap.error) {
        c.available = false;
        c.lastError = snap.error;
      } else {
        c.available = true;
        c.toolCount = snap.tools.length;
      }
      c.lastProbedAt = snap.at;
    }
    return c;
  });
}

/** Active availability probe: handshake + tools/list (reuses cache unless forced). */
export async function probeConnector(
  server: McpServerConfig,
  force = true,
): Promise<{ available: boolean; tools: McpToolInfo[]; error?: string; toolCount?: number }> {
  const listed = await mcpListTools(server, force);
  return { available: listed.ok, tools: listed.tools, error: listed.error, toolCount: listed.tools.length };
}

// ---------- lifecycle: connect/register-on-load + finalize-on-unload ----------
// Mirrors Hermes's plugins_context.py: connectors are tracked while in use and
// finalized (released) on unload. Finalize is never blocking.

interface ActiveConnector {
  sessionId: string | null;
  connectedAt: number;
  toolCount: number;
}

const activeConnectors = new Map<string, ActiveConnector>();

export function getActiveConnector(id: string): ActiveConnector | undefined {
  return activeConnectors.get(id);
}

export function activeConnectorIds(): string[] {
  return [...activeConnectors.keys()];
}

/** Register/connect a single connector. Idempotent: a warm cache is reused (no extra handshake). */
export async function connectConnector(
  server: McpServerConfig,
): Promise<{ ok: boolean; sessionId?: string | null; error?: string; toolCount?: number }> {
  const listed = await mcpListTools(server, false); // reuse warm cache when present
  if (!listed.ok) {
    activeConnectors.delete(server.id);
    return { ok: false, error: listed.error };
  }
  activeConnectors.set(server.id, {
    sessionId: listed.sessionId ?? null,
    connectedAt: Date.now(),
    toolCount: listed.tools.length,
  });
  return { ok: true, sessionId: listed.sessionId ?? null, toolCount: listed.tools.length };
}

/** Connect every enabled connector (idempotent). Returns a per-id summary. */
export async function connectAllEnabled(
  servers: McpServerConfig[],
): Promise<Record<string, { ok: boolean; error?: string }>> {
  const out: Record<string, { ok: boolean; error?: string }> = {};
  await Promise.all(
    servers
      .filter((s) => s.enabled && s.url)
      .map(async (s) => {
        const r = await connectConnector(s);
        out[s.id] = { ok: r.ok, error: r.error };
      }),
  );
  return out;
}

/** Finalize a single connector (releases the tracked session + invalidates its tool cache). */
export function finalizeConnector(id: string): void {
  activeConnectors.delete(id);
  mcpInvalidate(id);
}

/** Finalize all connectors — the unload path (session removed / run aborted / teardown). */
export function finalizeAllConnectors(): void {
  for (const id of activeConnectors.keys()) mcpInvalidate(id);
  activeConnectors.clear();
}

// ---------- per-connector isolated storage ----------
// Hermes keeps plugin state in <hermes home>/plugin-data/<name>/ and keeps
// secrets OUT of that dir. Here the virtual workspace is the home; each connector
// gets connector-data/<id>/, fully separate from its config (which holds OAuth tokens).

export function connectorDataDir(id: string): string {
  const safe = id.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 64);
  return `connector-data/${safe}/`;
}

export function readConnectorData(ws: Workspace, id: string, rel: string): string | undefined {
  return ws.read(connectorDataDir(id) + normalizeRel(rel));
}

export function writeConnectorData(ws: Workspace, id: string, rel: string, content: string): void {
  ws.write(connectorDataDir(id) + normalizeRel(rel), content);
}

function normalizeRel(rel: string): string {
  // prevent path traversal out of the connector's own data dir
  const cleaned = rel.replace(/^(\.\.?[\\/])+/, '').replace(/[\\]/g, '/');
  return cleaned.startsWith('/') ? cleaned.slice(1) : cleaned;
}

export { mcpInitialize };
