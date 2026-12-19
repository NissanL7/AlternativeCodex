// Tool definitions + executors. Everything runs against the virtual workspace.

import { Workspace, normalizePath, type WSData } from './workspace';
import { allSkills, findSkill } from './skills';
import { listConnectors } from './connectors';
import type { McpServerConfig } from './mcp';
import type { ToolDef } from './types';

export interface ToolCtx {
  getWS(): WSData;
  setWS(d: WSData): void;
  /** Run a read-only child agent loop (subagent). */
  runSubagent(prompt: string, description: string): Promise<string>;
  /** Native OpenRouter web_search availability. */
  webSearchEnabled(): boolean;
  /** Resolve a team contribution by id (full text) — wired by the runner for the lead's read_team tool. */
  teamItem?(id: string): { model: string; phase: string; role?: string; text: string } | null;
  /** Registered connectors (MCP) so the agent can enumerate them via list_connectors. */
  connectors?: McpServerConfig[];
}

export const TOOLS: ToolDef[] = [
  {
    name: 'list_files',
    description: 'List files and directories at a path in the workspace. Returns dirs first, then files with sizes.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Directory prefix, "" for project root' } },
    },
  },
  {
    name: 'read_file',
    description: 'Read a file. Returns full text up to 60,000 chars.',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Workspace-relative path' } },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description: 'Create or fully overwrite a file. For small edits prefer edit_file. Parent dirs are implicit.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        content: { type: 'string', description: 'Full new file content' },
      },
      required: ['path', 'content'],
    },
    mutating: true,
  },
  {
    name: 'edit_file',
    description:
      'Exact-text replacement in an existing file. old_text must match exactly once (or set replace_all=true). Fails if not found or ambiguous without replace_all.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        old_text: { type: 'string' },
        new_text: { type: 'string' },
        replace_all: { type: 'boolean' },
      },
      required: ['path', 'old_text', 'new_text'],
    },
    mutating: true,
  },
  {
    name: 'delete_file',
    description: 'Delete a file from the workspace (undoable via checkpoint).',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string' } },
      required: ['path'],
    },
    mutating: true,
  },
  {
    name: 'grep',
    description: 'Regex search across workspace files. Returns path:line matches (max 200).',
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'JavaScript regular expression' },
        path: { type: 'string', description: 'Optional directory/file prefix to scope the search' },
        case_sensitive: { type: 'boolean' },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'glob',
    description: 'Find files matching a glob pattern, e.g. "**/*.ts", "src/*".',
    parameters: {
      type: 'object',
      properties: { pattern: { type: 'string' } },
      required: ['pattern'],
    },
  },
  {
    name: 'web_fetch',
    description:
      'Fetch a URL and return readable text (markdown). Uses a reader proxy first, then direct fetch. Max ~40,000 chars.',
    parameters: {
      type: 'object',
      properties: { url: { type: 'string', description: 'http(s) URL' } },
      required: ['url'],
    },
  },
  {
    name: 'run_js',
    description:
      'Execute JavaScript in the app runtime (async function body). console.log output and the return value are captured. The only execution environment — use it to verify logic, transform data, test algorithms. Returns {logs, result, error?}.',
    parameters: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'JS body; may use await; access to fetch/console/JSON/Math' },
        timeout_ms: { type: 'number', description: 'Soft timeout, default 8000' },
      },
      required: ['code'],
    },
    mutating: true,
  },
  {
    name: 'task',
    description:
      'Delegate a self-contained read/analysis/research task to a subagent with its own context (read-only tools: list/read/grep/glob/web_fetch). Returns the subagent’s final answer. Use for exploration that would flood the main context.',
    parameters: {
      type: 'object',
      properties: {
        description: { type: 'string', description: 'One line — what the subagent is doing' },
        prompt: { type: 'string', description: 'Full instructions for the subagent' },
      },
      required: ['description', 'prompt'],
    },
  },
  {
    name: 'list_skills',
    description: 'List available skills (id + description). Use load_skill to load one.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'load_skill',
    description: 'Load a skill’s full instructions by id. Do this before performing a matching task.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
    },
  },
  {
    name: 'read_team',
    description:
      'When a multi-model team discussed the task, fetch one member’s full contribution by its id (the condensed brief references these ids). Returns the model, role, phase and full text.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Team contribution id from the condensed brief' } },
      required: ['id'],
    },
  },
  {
    name: 'list_connectors',
    description:
      'List registered connectors (external plugin/connector servers) with their name, category, description, enabled state, availability, tool count and isolated storage dir. Use this to discover what external capabilities are wired in before calling connector tools (prefixed mcp__).',
    parameters: { type: 'object', properties: {} },
  },
];

const MAX_READ = 60000;

function ok(data: unknown): string {
  return JSON.stringify({ ok: true, data }, null, 1);
}
function fail(message: string): string {
  return JSON.stringify({ ok: false, error: message });
}

function stripHtml(html: string): string {
  let t = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/(p|div|li|h[1-6]|tr|pre|blockquote|section|article|br)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  const entities: Record<string, string> = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&nbsp;': ' ',
    '&apos;': "'",
    '&#x27;': "'",
    '&ldquo;': '"',
    '&rdquo;': '"',
    '&hellip;': '…',
    '&mdash;': '—',
  };
  t = t.replace(/&(?:amp|lt|gt|quot|apos|nbsp|#39|#x27|ldquo|rdquo|hellip|mdash);/g, (m) => entities[m] ?? m);
  t = t.replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));
  t = t.replace(/\n{3,}/g, '\n\n').replace(/[ \t]+\n/g, '\n');
  return t.trim();
}

async function fetchWithTimeout(url: string, ms: number, init?: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function webFetch(url: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return fail(`Invalid URL: ${url}`);
  }
  if (!/^https?:$/.test(parsed.protocol)) return fail('Only http(s) URLs are allowed');

  // 1) Reader proxy — CORS-friendly, best text extraction (works on web + native)
  try {
    const res = await fetchWithTimeout(`https://r.jina.ai/${url}`, 20000, {
      headers: { Accept: 'text/plain' },
    });
    if (res.ok) {
      const text = (await res.text()).slice(0, 40000);
      if (text.trim()) return ok({ url, via: 'reader', text });
    }
  } catch {
    /* fall through */
  }
  // 2) Direct fetch
  try {
    const res = await fetchWithTimeout(url, 15000);
    if (!res.ok) return fail(`HTTP ${res.status} fetching ${url}`);
    const ctype = res.headers.get('content-type') ?? '';
    const raw = await res.text();
    const text = /html|xml/i.test(ctype) ? stripHtml(raw) : raw;
    return ok({ url, via: 'direct', text: text.slice(0, 40000) });
  } catch (e: any) {
    return fail(`Fetch failed: ${e?.message ?? e} (web pages may block CORS from the app — try another URL)`);
  }
}

async function runJs(code: string, timeoutMs = 8000): Promise<string> {
  const logs: string[] = [];
  const push = (...args: unknown[]) => {
    if (logs.length < 200) {
      logs.push(
        args
          .map((a) => {
            if (typeof a === 'string') return a;
            try {
              const s = JSON.stringify(a);
              return s === undefined ? String(a) : s.length > 2000 ? s.slice(0, 2000) + '…' : s;
            } catch {
              return String(a);
            }
          })
          .join(' '),
      );
    }
  };
  const sandboxConsole = { log: push, info: push, warn: push, error: push, debug: push };
  const started = Date.now();
  try {
    // Async function body — await works. Not a security boundary (permission-gated).
    const fn = new Function('console', `"use strict";\nreturn (async () => {\n${code}\n})();`);
    const raced = await Promise.race([
      fn(sandboxConsole),
      new Promise((_, rej) => setTimeout(() => rej(new Error(`Timed out after ${timeoutMs}ms`)), timeoutMs)),
    ]);
    let result: string;
    if (typeof raced === 'string') result = raced;
    else {
      try {
        result = JSON.stringify(raced, null, 1) ?? String(raced);
      } catch {
        result = String(raced);
      }
    }
    return JSON.stringify(
      { ok: true, ms: Date.now() - started, logs, result: (result ?? '').slice(0, 20000) },
      null,
      1,
    );
  } catch (e: any) {
    return JSON.stringify(
      { ok: false, ms: Date.now() - started, logs, error: e?.message ?? String(e) },
      null,
      1,
    );
  }
}

export async function executeTool(name: string, rawArgs: any, ctx: ToolCtx): Promise<{ result: string; changed: boolean }> {
  const args = rawArgs ?? {};
  const ws = new Workspace(ctx.getWS());
  let changed = false;

  try {
    switch (name) {
      case 'list_files': {
        const entries = ws.list(args.path ?? '');
        return { result: entries.length ? ok(entries) : ok({ empty: true, note: 'No files at this path' }), changed };
      }
      case 'read_file': {
        const p = normalizePath(args.path ?? '');
        const content = ws.read(p);
        if (content === undefined) return { result: fail(`File not found: ${p}`), changed };
        if (content.length > MAX_READ)
          return { result: ok({ path: p, truncated: true, size: content.length, content: content.slice(0, MAX_READ) }), changed };
        return { result: ok({ path: p, content }), changed };
      }
      case 'write_file': {
        const p = normalizePath(args.path ?? '');
        if (!p) return { result: fail('Invalid path'), changed };
        if (typeof args.content !== 'string') return { result: fail('content must be a string'), changed };
        if (args.content.length > 200000) return { result: fail('File too large (200KB cap)'), changed };
        ws.write(p, args.content);
        ctx.setWS(ws.toJSON());
        changed = true;
        return { result: ok({ path: p, bytes: args.content.length }), changed };
      }
      case 'edit_file': {
        ws.edit(args.path ?? '', String(args.old_text ?? ''), String(args.new_text ?? ''), !!args.replace_all);
        ctx.setWS(ws.toJSON());
        changed = true;
        return { result: ok({ path: normalizePath(args.path), replaced: !!args.replace_all }), changed };
      }
      case 'delete_file': {
        ws.remove(args.path ?? '');
        ctx.setWS(ws.toJSON());
        changed = true;
        return { result: ok({ deleted: normalizePath(args.path) }), changed };
      }
      case 'grep': {
        const matches = ws.grep(String(args.pattern), args.path ?? '', !!args.case_sensitive);
        return {
          result: matches.length
            ? ok({ count: matches.length, matches })
            : ok({ count: 0, note: 'No matches' }),
          changed,
        };
      }
      case 'glob': {
        const files = ws.glob(String(args.pattern ?? ''));
        return { result: files.length ? ok({ count: files.length, files }) : ok({ count: 0, note: 'No matches' }), changed };
      }
      case 'web_fetch':
        return { result: await webFetch(String(args.url ?? '')), changed };
      case 'run_js':
        return { result: await runJs(String(args.code ?? ''), Number(args.timeout_ms) || 8000), changed };
      case 'list_skills': {
        const skills = allSkills(ctx.getWS().files);
        return {
          result: ok(skills.map((s) => ({ id: s.id, source: s.source, description: s.description }))),
          changed,
        };
      }
      case 'load_skill': {
        const skill = findSkill(ctx.getWS().files, String(args.id ?? ''));
        if (!skill) return { result: fail(`No skill with id "${args.id}"`), changed };
        return { result: ok({ id: skill.id, name: skill.name, instructions: skill.body }), changed };
      }
      case 'task': {
        const answer = await ctx.runSubagent(String(args.prompt ?? ''), String(args.description ?? 'subagent task'));
        return { result: ok({ description: args.description, final_answer: answer }), changed };
      }
      case 'read_team': {
        if (!ctx.teamItem) return { result: fail('read_team is only available when a team discussion is present'), changed };
        const item = ctx.teamItem(String(args.id ?? ''));
        if (!item) return { result: fail(`No team contribution with id "${args.id}"`), changed };
        return {
          result: ok({ model: item.model, role: item.role ?? 'member', phase: item.phase, text: item.text }),
          changed,
        };
      }
      case 'list_connectors': {
        const conns = listConnectors(ctx.connectors ?? []).map((c) => ({
          id: c.id,
          name: c.name,
          kind: c.kind ?? 'mcp',
          description: c.description ?? '',
          enabled: c.enabled,
          available: c.available ?? null,
          toolCount: c.toolCount ?? 0,
          dataDir: c.dataDir,
        }));
        return { result: ok(conns), changed };
      }
      default:
        return { result: fail(`Unknown tool: ${name}`), changed };
    }
  } catch (e: any) {
    return { result: fail(e?.message ?? String(e)), changed };
  }
}
