// MCP client — Model Context Protocol over **streamable HTTP**
// (the only mobile-viable transport: no stdio process spawning on a phone).
//
// Handshake:  initialize → notifications/initialized
// Discovery:  tools/list
// Execution:  tools/call
// Handles plain-JSON and SSE responses + optional Mcp-Session-Id negotiation.

import type { ToolDef } from './types';

export interface McpServerConfig {
  id: string;
  name: string;
  url: string;
  /** optional value for the Authorization header, e.g. "Bearer xyz" */
  auth?: string;
  /** extra headers (e.g. {"X-API-Key": "…"} for servers that need them) */
  headers?: Record<string, string>;
  /** OAuth material (filled by the auto sign-in flow) */
  clientId?: string;
  /** user-supplied public client id for servers that refuse automatic registration (e.g. Dropbox app key) */
  oauthClientId?: string;
  refreshToken?: string;
  tokenEndpoint?: string;
  expiresAt?: number;
  enabled: boolean;
  /** Manifest: human description (Hermes plugin.yaml `description`). */
  description?: string;
  /** Manifest: connector category, e.g. 'mcp' (default), 'platform', 'memory', 'cron'. Mirrors Hermes per-category `provider` selection. */
  kind?: string;
  /** Manifest: marks the selected connector for its kind (the `<cat>.provider` choice). */
  default?: boolean;
}

export const MCP_PROTOCOL_VERSION = '2025-03-26';
const TIMEOUT_MS = 12000;

export interface McpToolInfo {
  name: string;
  description?: string;
  inputSchema?: any;
}

// ---------- low-level JSON-RPC over HTTP/SSE ----------
interface RpcResult {
  result?: any;
  error?: { code: number; message: string };
  sessionId?: string | null;
}

async function post(
  server: McpServerConfig,
  body: unknown,
  sessionId?: string | null,
): Promise<{ status: number; json: any; sessionId: string | null; text: string; wwwAuth?: string | null }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (server.auth) headers['Authorization'] = server.auth;
  if (server.headers) Object.assign(headers, server.headers);
  if (sessionId) headers['Mcp-Session-Id'] = sessionId;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(server.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const newSid = res.headers.get('mcp-session-id') || sessionId || null;
    const ct = res.headers.get('content-type') ?? '';
    const wwwAuth = res.headers.get('www-authenticate');

    if (res.status === 202 || res.status === 204) {
      return { status: res.status, json: null, sessionId: newSid, text: '', wwwAuth };
    }

    if (ct.includes('text/event-stream')) {
      const raw = await res.text();
      const json = parseSseJson(raw);
      return { status: res.status, json, sessionId: newSid, text: raw, wwwAuth };
    }

    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, json, sessionId: newSid, text, wwwAuth };
  } finally {
    clearTimeout(timer);
  }
}

/** Extract the JSON-RPC message from an SSE body (`data: {...}` lines). */
function parseSseJson(raw: string): any {
  let fallback: any = null;
  for (const line of raw.split('\n')) {
    if (!line.startsWith('data:')) continue;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const obj = JSON.parse(payload);
      if (obj && (obj.result !== undefined || obj.error !== undefined)) return obj;
      if (obj) fallback = obj;
    } catch {
      /* keep scanning */
    }
  }
  return fallback;
}

function rpcError(resp: { status: number; json: any; text: string }, what: string): string {
  if (resp.json?.error) return `${what}: ${resp.json.error.message ?? JSON.stringify(resp.json.error)}`;
  if (resp.status >= 400) return `${what}: HTTP ${resp.status} ${resp.text.slice(0, 200)}`;
  return `${what}: unexpected response`;
}

// ---------- protocol ----------

export async function mcpInitialize(server: McpServerConfig): Promise<{
  ok: boolean;
  info?: string;
  error?: string;
  sessionId?: string | null;
  status?: number;
  wwwAuth?: string | null;
}> {
  try {
    const resp = await post(server, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'alter Codex', version: '2.0.0' },
      },
    });
    if (resp.status === 401 || resp.status === 403) {
      return { ok: false, error: 'sign-in required', status: resp.status, wwwAuth: resp.wwwAuth };
    }
    if (resp.status >= 400) return { ok: false, error: rpcError(resp, 'initialize'), status: resp.status, wwwAuth: resp.wwwAuth };
    if (resp.json?.error) return { ok: false, error: rpcError(resp, 'initialize'), status: resp.status, wwwAuth: resp.wwwAuth };

    // initialized notification (best-effort — some stateless servers 202/ignore it)
    try {
      await post(server, { jsonrpc: '2.0', method: 'notifications/initialized' }, resp.sessionId);
    } catch {
      /* notification ack not required */
    }

    const info = resp.json?.result?.serverInfo;
    const label = info ? `${info.name ?? server.name} ${info.version ?? ''}`.trim() : server.name;
    return { ok: true, info: label, sessionId: resp.sessionId };
  } catch (e: any) {
    return { ok: false, error: e?.name === 'AbortError' ? 'Timed out connecting' : (e?.message ?? String(e)) };
  }
}

/** Fetch tool list (with a tiny per-id cache to avoid a handshake every turn). */
const toolsCache = new Map<string, { at: number; tools: McpToolInfo[]; sessionId: string | null; error?: string }>();
const CACHE_TTL = 5 * 60 * 1000;

export async function mcpListTools(
  server: McpServerConfig,
  force = false,
): Promise<{ ok: boolean; tools: McpToolInfo[]; error?: string; sessionId?: string | null }> {
  const cached = toolsCache.get(server.id);
  if (!force && cached && Date.now() - cached.at < (cached.tools.length ? CACHE_TTL : 60 * 1000)) {
    if (cached.error) return { ok: false, tools: [], error: cached.error, sessionId: null };
    return { ok: true, tools: cached.tools, sessionId: cached.sessionId };
  }
  const init = await mcpInitialize(server);
  if (!init.ok) {
    toolsCache.set(server.id, { at: Date.now(), tools: [], sessionId: null, error: init.error });
    return { ok: false, tools: [], error: init.error, sessionId: null };
  }

  try {
    const resp = await post(server, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, init.sessionId);
    if (resp.status >= 400 || resp.json?.error) {
      const err = rpcError(resp, 'tools/list');
      toolsCache.set(server.id, { at: Date.now(), tools: [], sessionId: init.sessionId ?? null, error: err });
      return { ok: false, tools: [], error: err, sessionId: init.sessionId ?? null };
    }
    const tools: McpToolInfo[] = (resp.json?.result?.tools ?? []).map((t: any) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
    }));
    toolsCache.set(server.id, { at: Date.now(), tools, sessionId: init.sessionId ?? null });
    return { ok: true, tools, sessionId: init.sessionId ?? null };
  } catch (e: any) {
    const err = e?.message ?? String(e);
    toolsCache.set(server.id, { at: Date.now(), tools: [], sessionId: init.sessionId ?? null, error: err });
    return { ok: false, tools: [], error: err, sessionId: init.sessionId ?? null };
  }
}

export function mcpInvalidate(serverId: string) {
  toolsCache.delete(serverId);
}

/** Passive read of the cached probe result (no network) — used for availability without importing/probing. */
export function mcpCacheSnapshot(
  serverId: string,
): { at: number; tools: McpToolInfo[]; sessionId: string | null; error?: string } | null {
  return toolsCache.get(serverId) ?? null;
}

export async function mcpCallTool(
  server: McpServerConfig,
  name: string,
  args: Record<string, unknown>,
): Promise<{ ok: boolean; text: string }> {
  const listed = await mcpListTools(server);
  if (!listed.ok) return { ok: false, text: JSON.stringify({ ok: false, error: listed.error ?? 'server unavailable' }) };
  try {
    const resp = await post(
      server,
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name, arguments: args } },
      listed.sessionId,
    );
    if (resp.status >= 400 || resp.json?.error) {
      return { ok: false, text: JSON.stringify({ ok: false, error: rpcError(resp, 'tools/call') }) };
    }
    const result = resp.json?.result;
    if (result?.isError) {
      const errText = flattenContent(result.content) || 'tool reported an error';
      return { ok: false, text: JSON.stringify({ ok: false, error: errText }) };
    }
    const text = flattenContent(result?.content) || JSON.stringify(result ?? {});
    return { ok: true, text: JSON.stringify({ ok: true, data: text.slice(0, 14000) }) };
  } catch (e: any) {
    return { ok: false, text: JSON.stringify({ ok: false, error: e?.message ?? String(e) }) };
  }
}

function flattenContent(content: any): string {
  if (!content) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((c: any) => {
        if (c?.type === 'text') return c.text ?? '';
        if (c?.type === 'resource') return c.resource?.text ?? '';
        return JSON.stringify(c).slice(0, 2000);
      })
      .filter(Boolean)
      .join('\n');
  }
  return JSON.stringify(content);
}

// ---------- agent integration ----------

export const MCP_PREFIX = 'mcp__';

export function isMcpTool(name: string): boolean {
  return name.startsWith(MCP_PREFIX);
}

export function mcpToolId(serverId: string, toolName: string): string {
  return `${MCP_PREFIX}${serverId}__${toolName}`;
}

export function parseMcpToolId(id: string): { serverId: string; toolName: string } | null {
  if (!isMcpTool(id)) return null;
  const rest = id.slice(MCP_PREFIX.length);
  const idx = rest.indexOf('__');
  if (idx <= 0) return null;
  return { serverId: rest.slice(0, idx), toolName: rest.slice(idx + 2) };
}

/** Collect tool definitions from all enabled servers (parallel, failures skipped). */
export async function collectMcpTools(servers: McpServerConfig[]): Promise<ToolDef[]> {
  const enabled = servers.filter((s) => s.enabled && s.url);
  if (!enabled.length) return [];
  const results = await Promise.all(
    enabled.map(async (s) => {
      const listed = await mcpListTools(s);
      if (!listed.ok) return [] as ToolDef[];
      return listed.tools.map((t) => ({
        name: mcpToolId(s.id, t.name),
        description: `[MCP:${s.name}] ${t.description ?? t.name}`,
        parameters: normalizeSchema(t.inputSchema),
        mutating: false, // gated via mcp__ prefix rules instead
      }));
    }),
  );
  return results.flat();
}

function normalizeSchema(schema: any): ToolDef['parameters'] {
  if (schema && schema.type === 'object' && schema.properties) {
    return {
      type: 'object',
      properties: schema.properties,
      ...(Array.isArray(schema.required) ? { required: schema.required } : {}),
    };
  }
  return { type: 'object', properties: {} };
}

/** Execute an mcp__ tool against its server. */
export async function executeMcpTool(
  servers: McpServerConfig[],
  toolId: string,
  args: Record<string, unknown>,
): Promise<string> {
  const parsed = parseMcpToolId(toolId);
  if (!parsed) return JSON.stringify({ ok: false, error: `Bad MCP tool id: ${toolId}` });
  const server = servers.find((s) => s.id === parsed.serverId);
  if (!server) return JSON.stringify({ ok: false, error: `MCP server "${parsed.serverId}" is not configured` });
  if (!server.enabled) return JSON.stringify({ ok: false, error: `MCP server "${server.name}" is disabled` });
  const res = await mcpCallTool(server, parsed.toolName, args ?? {});
  return res.text;
}
