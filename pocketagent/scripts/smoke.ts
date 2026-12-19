/**
 * PocketAgent engine smoke test — runs the real agent loop in Node with a
 * scripted fake XHR SSE transport (no network, no UI).
 * Run: npx tsx scripts/smoke.ts
 */
import { runLoop } from '../src/engine/agent';
import { Workspace, lineDiff, normalizePath } from '../src/engine/workspace';
import { effectiveEffect, modeDecision, toolsForMode, type PermissionState } from '../src/engine/permissions';
import { collectMcpTools, executeMcpTool, mcpInitialize, mcpListTools, mcpCacheSnapshot, type McpServerConfig } from '../src/engine/mcp';
import {
  listConnectors,
  registerConnector,
  removeConnector,
  enableConnector,
  disableConnector,
  defaultConnector,
  selectedConnector,
  setDefaultConnector,
  probeConnector,
  connectConnector,
  connectAllEnabled,
  finalizeConnector,
  finalizeAllConnectors,
  getActiveConnector,
  activeConnectorIds,
  connectorDataDir,
  readConnectorData,
  writeConnectorData,
} from '../src/engine/connectors';
import { TOOLS, executeTool, type ToolCtx } from '../src/engine/tools';
import { buildSystemPrompt } from '../src/engine/prompt';
import { allSkills } from '../src/engine/skills';
import { buildTranscript, useSessions } from '../src/store/sessions';
import { useWorkspace } from '../src/store/workspaceStore';
import { createSession, runTurn, sendMessage, loadModels, getRun } from '../src/store/runner';
import { teamRoster, roleForIndex, classifyMemberError, DEFAULT_MEMBER_BUDGET } from '../src/engine/team';
import { useSettings } from '../src/store/settings';
import { streamChat } from '../src/engine/orouter';
import {
  buildAuthorizeUrl,
  devicePoll,
  deviceStart,
  discoverAuth,
  exchangeCode,
  pkcePair,
  registerClient,
  sha256Hex,
} from '../src/engine/mcpAuth';
import type { Msg } from '../src/engine/types';

// minimal window.localStorage so zustand persist (AsyncStorage) works in Node
(globalThis as any).window = (globalThis as any).window || {};
(globalThis as any).window.localStorage = (() => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => { m.set(k, String(v)); },
    removeItem: (k: string) => { m.delete(k); },
  };
})();

let passed = 0;
let failed = 0;
function assert(cond: boolean, label: string) {
  if (cond) {
    passed++;
    console.log(`  [ok] ${label}`);
  } else {
    failed++;
    console.log(`  [x]  ${label}`);
  }
}

// ---------- fake XHR ----------
type Script = { body?: any; status?: number; message?: string; raw?: string }[];
let scripts: Script[] = [];

class FakeXHR {
  readyState = 0;
  status = 0;
  responseText = '';
  timeout = 0;
  responseType = '';
  onprogress: (() => void) | null = null;
  onreadystatechange: (() => void) | null = null;
  onabort: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  private url = '';
  private sent: any = null;
  static sentBodies: any[] = [];
  static sentUrls: string[] = [];

  open(_m: string, url: string) {
    this.url = url;
    FakeXHR.sentUrls.push(url);
  }
  setRequestHeader() {}
  abort() {
    this.onabort?.();
  }
  send(body: string) {
    this.sent = JSON.parse(body);
    FakeXHR.sentBodies.push(this.sent);
    const script: any = scripts.shift();
    if (!script) throw new Error('No scripted response left for ' + this.url);
    const first = script[0];
    if (first && first.status && first.status >= 400) {
      // non-SSE error response (what XHR reports for 4xx/5xx)
      this.readyState = 4;
      this.status = first.status;
      this.responseText = first.raw ?? JSON.stringify({ error: { message: first.message ?? 'err' } });
      setTimeout(() => this.onreadystatechange?.(), 1);
      return;
    }
    const lines: string[] = [];
    for (const step of script) lines.push('data: ' + JSON.stringify(step.body));
    lines.push('data: [DONE]');
    let i = 0;
    const pump = () => {
      if (i >= lines.length) {
        this.readyState = 4;
        this.status = 200;
        this.onreadystatechange?.();
        return;
      }
      this.responseText += lines[i++] + '\n';
      this.onprogress?.();
      this.readyState = 3;
      this.onreadystatechange?.();
      setTimeout(pump, 1);
    };
    setTimeout(pump, 1);
  }
  get body() {
    return this.sent;
  }
}
(globalThis as any).XMLHttpRequest = FakeXHR as any;

function sse(obj: any) {
  return { body: obj };
}

// ---------- 1. workspace ----------
console.log('\n[1] Workspace');
{
  const w = new Workspace();
  w.write('src/app.ts', 'export const a = 1;\n');
  w.write('README.md', '# hi\n');
  assert(w.read('src/app.ts') === 'export const a = 1;\n', 'write/read');
  assert(normalizePath('./src/../src/app.ts') === 'src/app.ts', 'path normalization strips ..');
  w.edit('src/app.ts', 'const a = 1', 'const a = 2');
  assert(w.read('src/app.ts')!.includes('const a = 2'), 'edit_file exact replace');
  let threw = false;
  try {
    w.edit('src/app.ts', 'NOPE', 'x');
  } catch {
    threw = true;
  }
  assert(threw, 'edit fails on missing old_text');
  assert(w.grep('export').length === 1, 'grep finds match');
  assert(w.glob('**/*.ts').length === 1, 'glob **/*.ts');
  assert(w.list('').some((e) => e.type === 'dir' && e.path === 'src'), 'list shows src dir');
  const prev = w.previousVersion('src/app.ts');
  assert(prev !== null && prev.content.includes('const a = 1'), 'previousVersion for diff');
  w.undo();
  assert(w.read('src/app.ts')!.includes('const a = 1'), 'undo restores');
  w.redo();
  assert(w.read('src/app.ts')!.includes('const a = 2'), 'redo reapplies');
  w.remove('README.md');
  assert(!w.exists('README.md'), 'delete');
  const d = lineDiff('a\nb\nc', 'a\nB\nc');
  assert(d.filter((l) => l.type === 'add').length === 1 && d.filter((l) => l.type === 'del').length === 1, 'lineDiff add/del');
}

// ---------- 2. permissions ----------
console.log('\n[2] Permissions');
{
  const state = (mode: any, over: any = {}, def: any = {}): PermissionState => ({
    mode,
    sessionOverrides: over,
    settingsDefaults: def,
  });
  assert(effectiveEffect(state('build'), 'read_file') === 'allow', 'build: read allow');
  assert(effectiveEffect(state('build'), 'edit_file') === 'ask', 'build: edit ask');
  assert(effectiveEffect(state('plan'), 'edit_file') === 'deny', 'plan: edit deny');
  assert(effectiveEffect(state('auto'), 'edit_file') === 'allow', 'auto: edit allow');
  assert(effectiveEffect(state('build', { edit_file: 'allow' }), 'edit_file') === 'allow', 'session override wins');
  assert(effectiveEffect(state('build', {}, { edit_file: 'deny' }), 'edit_file') === 'deny', 'settings default applies');
  const readonlyTools = toolsForMode(TOOLS, 'readonly');
  assert(!readonlyTools.some((t) => t.mutating), 'readonly filters mutating tools');
  const planTools = toolsForMode(TOOLS, 'plan');
  assert(planTools.some((t) => t.name === 'read_file') && !planTools.some((t) => t.name === 'write_file'), 'plan keeps reads');
}

// ---------- 3. tools ----------
console.log('\n[3] Tools');
{
  let files: any = { files: { 'a.txt': 'hello world' }, history: [], future: [] };
  const ctx: ToolCtx = {
    getWS: () => files,
    setWS: (d) => (files = d),
    runSubagent: async () => 'subagent answer',
    webSearchEnabled: () => false,
  };
  let r = await executeTool('list_files', {}, ctx);
  assert(r.result.includes('a.txt'), 'list_files');
  r = await executeTool('read_file', { path: 'a.txt' }, ctx);
  assert(r.result.includes('hello world'), 'read_file');
  r = await executeTool('write_file', { path: 'b.txt', content: 'new' }, ctx);
  assert(r.changed && files.files['b.txt'] === 'new', 'write_file + changed flag');
  r = await executeTool('edit_file', { path: 'a.txt', old_text: 'world', new_text: 'there' }, ctx);
  assert(files.files['a.txt'] === 'hello there', 'edit_file');
  r = await executeTool('grep', { pattern: 'hello' }, ctx);
  assert(r.result.includes('a.txt'), 'grep');
  r = await executeTool('run_js', { code: 'return 21 * 2' }, ctx);
  assert(r.result.includes('42'), 'run_js computes');
  r = await executeTool('run_js', { code: 'console.log("x"); return "y"' }, ctx);
  assert(r.result.includes('"x"') && r.result.includes('"y"'), 'run_js captures logs + result');
  r = await executeTool('run_js', { code: 'throw new Error("boom")' }, ctx);
  assert(r.result.includes('boom'), 'run_js error captured');
  r = await executeTool('list_skills', {}, ctx);
  assert(r.result.includes('code-review'), 'list_skills shows builtins');
  r = await executeTool('load_skill', { id: 'debug' }, ctx);
  assert(r.result.includes('Debugging protocol'), 'load_skill returns body');
  r = await executeTool('task', { description: 'd', prompt: 'p' }, ctx);
  assert(r.result.includes('subagent answer'), 'task delegates');
}

// ---------- 4. prompt ----------
console.log('\n[4] Prompt');
{
  const skills = allSkills({ 'skills/my-skill/SKILL.md': '---\nname: my-skill\ndescription: test thing\n---\nDo the thing.' });
  const prompt = buildSystemPrompt({
    mode: 'build',
    projectName: 'demo',
    agentsMd: '# Rules\nUse tabs.',
    skills,
    modelId: 'openai/gpt-4o-mini',
    hasShell: false,
  });
  assert(prompt.includes('alter Codex') && prompt.includes('Mode: BUILD'), 'prompt identity + mode');
  assert(prompt.includes('Use tabs.'), 'AGENTS.md injected');
  assert(prompt.includes('my-skill: test thing'), 'skill catalog advertised');
}

// ---------- 5. agent loop (mocked transport) ----------
console.log('\n[5] Agent loop — tool call → execute → final answer');
{
  scripts = [
    // turn 1: model asks to write a file
    [
      sse({ choices: [{ delta: { content: 'I will create it. ' } }] }),
      sse({
        choices: [
          {
            delta: {
              tool_calls: [{ index: 0, id: 'call_1', function: { name: 'write_file', arguments: '' } }],
            },
          },
        ],
      }),
      sse({
        choices: [
          {
            delta: { tool_calls: [{ index: 0, function: { arguments: '{"path":"hello.txt","content":"hi there"}' } }] },
            finish_reason: 'tool_calls',
          },
        ],
      }),
      sse({ choices: [{ delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 100, completion_tokens: 20 } }),
    ],
    // turn 2: final text
    [
      sse({ choices: [{ delta: { content: 'Created hello.txt for you.' } }] }),
      sse({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 150, completion_tokens: 10 } }),
    ],
  ];

  let files: any = { files: {}, history: [], future: [] };
  const ctx: ToolCtx = {
    getWS: () => files,
    setWS: (d) => (files = d),
    runSubagent: async () => 'x',
    webSearchEnabled: () => false,
  };
  const events: string[] = [];
  let streamed = '';

  const result = await runLoop({
    apiKey: 'test',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'openai/gpt-4o-mini',
    messages: [{ role: 'user', content: 'create hello.txt saying hi there' }],
    tools: TOOLS,
    decide: async () => 'allow',
    execute: (t, a) => executeTool(t, a, ctx),
    hooks: {
      onTextDelta: (t) => (streamed += t),
      onStepStart: (n) => events.push(`step${n}`),
      onStepDone: (_s, _c, tc) => events.push(`done(${tc.length} tools)`),
      requestApproval: async () => 'allow',
      onToolStart: (_s, c) => events.push(`tool_start:${c.function.name}`),
      onToolEnd: (_s, c, _r, st) => events.push(`tool_end:${c.function.name}:${st}`),
      shouldAbort: () => false,
    },
    maxSteps: 5,
  });

  assert(result.stop === 'done', `loop stopped as done (got ${result.stop})`);
  assert(files.files['hello.txt'] === 'hi there', 'tool actually wrote the file');
  assert(streamed.includes('I will create it.') && streamed.includes('Created hello.txt'), 'streamed both text steps');
  assert(events.includes('tool_start:write_file') && events.includes('tool_end:write_file:ok'), 'tool events fired');
  assert(result.usage.prompt === 250 && result.usage.completion === 30, `usage accumulated (${result.usage.prompt}/${result.usage.completion})`);
  assert(result.messages.length === 4, `transcript: user+assistant+tool+assistant (${result.messages.length})`);
  const toolMsg: any = result.messages[2];
  assert(toolMsg.role === 'tool' && toolMsg.tool_call_id === 'call_1' && toolMsg.content.includes('ok'), 'tool message has call id + result');
}

// ---------- 6. deny path ----------
console.log('\n[6] Agent loop — denied tool');
{
  scripts = [
    [
      sse({
        choices: [
          {
            delta: { tool_calls: [{ index: 0, id: 'call_d', function: { name: 'write_file', arguments: '{"path":"evil.txt","content":"x"}' } }] },
            finish_reason: 'tool_calls',
          },
        ],
      }),
      sse({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }),
    ],
    [
      sse({ choices: [{ delta: { content: 'Understood, I will not write that.' } }] }),
      sse({ choices: [{ delta: {}, finish_reason: 'stop' }] }),
    ],
  ];
  let files: any = { files: {}, history: [], future: [] };
  const ctx: ToolCtx = {
    getWS: () => files,
    setWS: (d) => (files = d),
    runSubagent: async () => 'x',
    webSearchEnabled: () => false,
  };
  const result = await runLoop({
    apiKey: 'test',
    baseUrl: 'https://x',
    model: 'm',
    messages: [{ role: 'user', content: 'do it' }],
    tools: TOOLS,
    decide: async () => 'deny',
    execute: (t, a) => executeTool(t, a, ctx),
    hooks: {
      onTextDelta: () => {},
      onStepStart: () => {},
      onStepDone: () => {},
      requestApproval: async () => 'deny',
      onToolStart: () => {},
      onToolEnd: () => {},
      shouldAbort: () => false,
    },
    maxSteps: 5,
  });
  assert(result.stop === 'done', 'loop completes after denial');
  assert(!('evil.txt' in files.files), 'denied write did not touch workspace');
  const toolMsg: any = result.messages[2];
  assert(toolMsg?.role === 'tool' && toolMsg.content.includes('Denied by user'), 'denial surfaced to model');
}

// ---------- 7. transcript builder ----------
console.log('\n[7] Transcript builder');
{
  const items: any = [
    { kind: 'user', id: '1', text: 'hi', at: 1 },
    { kind: 'assistant', id: '2', text: '', at: 2, model: 'm', toolCalls: [{ id: 'c1', function: { name: 'read_file', arguments: '{}' } }] },
    { kind: 'tool', id: '3', callId: 'c1', name: 'read_file', args: '{}', result: '{"ok":true}', status: 'ok', at: 3 },
    { kind: 'assistant', id: '4', text: 'answer', at: 4, model: 'm' },
    { kind: 'note', id: '5', text: 'display only', at: 5 },
  ];
  const msgs: Msg[] = buildTranscript(items);
  assert(msgs.length === 4, `notes excluded, 4 msgs (${msgs.length})`);
  assert((msgs[1] as any).tool_calls?.[0]?.id === 'c1', 'assistant keeps tool_calls');
  assert(msgs[2].role === 'tool', 'tool result placed after assistant');
  assert(msgs[3].role === 'assistant' && (msgs[3] as any).content === 'answer', 'final assistant text');
}

// ---------- 8. MCP client (mocked streamable-HTTP server) ----------
console.log('\n[8] MCP client');
{
  const origFetch = (globalThis as any).fetch;
  const seen: { method: string; sid: string | null }[] = [];
  const jsonRes = (obj: any, sid: string | null = null, ct = 'application/json') => ({
    status: 200,
    headers: {
      get: (h: string) => {
        const k = h.toLowerCase();
        if (k === 'content-type') return ct;
        if (k === 'mcp-session-id') return sid;
        return null;
      },
    },
    text: async () => JSON.stringify(obj),
  });

  (globalThis as any).fetch = async (_url: string, init: any) => {
    const body = JSON.parse(init.body);
    const sid: string | null = init.headers?.['Mcp-Session-Id'] ?? null;
    seen.push({ method: body.method, sid });
    if (body.method === 'initialize') {
      return jsonRes(
        {
          jsonrpc: '2.0',
          id: body.id,
          result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'MockMCP', version: '9.9.0' } },
        },
        'sess-42',
      );
    }
    if (body.method === 'notifications/initialized') return { status: 202, headers: { get: () => null }, text: async () => '' };
    if (body.method === 'tools/list') {
      const payload = {
        jsonrpc: '2.0',
        id: body.id,
        result: {
          tools: [
            {
              name: 'search_docs',
              description: 'search the docs',
              inputSchema: { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] },
            },
          ],
        },
      };
      return {
        status: 200,
        headers: { get: (h: string) => (h.toLowerCase() === 'content-type' ? 'text/event-stream' : null) },
        text: async () => `event: message\ndata: ${JSON.stringify(payload)}\n\n`,
      };
    }
    if (body.method === 'tools/call') {
      return jsonRes({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: 'MCP_RESULT_OK' }] } });
    }
    throw new Error('unexpected JSON-RPC method: ' + body.method);
  };

  const srv: McpServerConfig = { id: 'm1', name: 'mock', url: 'https://example.test/mcp', enabled: true };

  const init = await mcpInitialize(srv);
  assert(init.ok && (init.info ?? '').includes('MockMCP'), `initialize handshake (${init.info ?? init.error})`);

  const listed = await mcpListTools(srv, true);
  assert(listed.ok && listed.tools.length === 1, 'tools/list parsed from SSE body');
  assert(seen.find((s) => s.method === 'tools/list')?.sid === 'sess-42', 'Mcp-Session-Id sent on follow-up call');

  const defs = await collectMcpTools([srv]);
  assert(defs.length === 1 && defs[0].name === 'mcp__m1__search_docs', 'tool surfaced as mcp__m1__search_docs');
  assert(Array.isArray(defs[0].parameters.required) && defs[0].parameters.required[0] === 'q', 'inputSchema normalized');

  const call = await executeMcpTool([srv], 'mcp__m1__search_docs', { q: 'x' });
  assert(call.includes('MCP_RESULT_OK'), 'tools/call returns tool output');

  const missing = await executeMcpTool([], 'mcp__ghost__t', {});
  assert(missing.includes('not configured'), 'unknown server → clear error, no crash');

  assert(modeDecision('build', 'mcp__m1__search_docs') === 'ask', 'MCP asks for permission in build');
  assert(modeDecision('auto', 'mcp__m1__search_docs') === 'allow', 'MCP auto-allowed in auto mode');
  assert(modeDecision('plan', 'mcp__m1__search_docs') === 'deny', 'MCP denied in plan mode');
  const planTools = toolsForMode([...TOOLS, ...defs], 'plan');
  assert(!planTools.some((t) => t.name.startsWith('mcp__')), 'plan mode hides MCP tools');
  const roTools = toolsForMode([...TOOLS, ...defs], 'readonly');
  assert(!roTools.some((t) => t.name.startsWith('mcp__')), 'readonly mode hides MCP tools');
  const buildTools = toolsForMode([...TOOLS, ...defs], 'build');
  assert(buildTools.some((t) => t.name === 'mcp__m1__search_docs'), 'build mode includes MCP tools');

  (globalThis as any).fetch = origFetch;
}

// ---------- 9. wire format (the400 "tools must be type function" fix) ----------
console.log('\n[9] Wire format');
{
  scripts = [[sse({ choices: [{ delta: { content: 'hi' }, finish_reason: 'stop' }] })]];
  const handle = streamChat({
    apiKey: 'k',
    baseUrl: 'https://example.test',
    model: 'm',
    messages: [{ role: 'user', content: 'hi' }],
    tools: [{ name: 'read_file', description: 'd', parameters: { type: 'object', properties: {} } }],
  });
  const res = await handle.done;
  const sent = FakeXHR.sentBodies[FakeXHR.sentBodies.length - 1];
  assert(!res.error, 'stream ok');
  assert(
    sent.tools?.[0]?.type === 'function' && sent.tools[0].function?.name === 'read_file',
    'tools wrapped as {type:"function", function:{…}}',
  );
  assert(sent.tools[0].function.parameters.type === 'object', 'parameters live under function');

  // already-wrapped tools pass through unchanged
  scripts = [[sse({ choices: [{ delta: { content: 'x' }, finish_reason: 'stop' }] })]];
  await streamChat({
    apiKey: 'k',
    baseUrl: 'https://example.test',
    model: 'm',
    messages: [{ role: 'user', content: 'hi' }],
    tools: [{ type: 'function', function: { name: 'a', description: '', parameters: { type: 'object', properties: {} } } }],
  }).done;
  const sent2 = FakeXHR.sentBodies[FakeXHR.sentBodies.length - 1];
  assert(sent2.tools[0].type === 'function' && !('name' in sent2.tools[0]), 'pre-wrapped tools not double-wrapped');
}

// ---------- 10. transcript repair (the "works once, then400 forever" fix) ----------
console.log('\n[10] Transcript repair');
{
  // unanswered tool_calls → synthetic result appended
  const t1 = buildTranscript([
    { kind: 'user', id: '1', text: 'go', at: 1 },
    {
      kind: 'assistant',
      id: '2',
      text: '',
      at: 2,
      model: 'm',
      toolCalls: [{ id: 'c1', function: { name: 'write_file', arguments: '{}' } }],
    },
    { kind: 'error', id: '3', text: '400 boom', at: 3 },
  ] as any);
  assert(t1.length === 3, `unanswered call repaired to user+assistant+tool (got ${t1.length})`);
  assert(
    t1.some((m) => m.role === 'tool' && m.tool_call_id === 'c1' && String((m as any).content).includes('interrupted')),
    'synthetic interrupted tool result present',
  );

  // orphan tool result (assistant item was an empty one that got dropped) → removed
  const t2 = buildTranscript([
    { kind: 'user', id: '1', text: 'go', at: 1 },
    { kind: 'assistant', id: '2', text: '', at: 2, model: 'm' }, // empty assistant dropped
    { kind: 'tool', id: '4', callId: 'ghost', name: 'x', args: '{}', result: '{}', status: 'ok', at: 4 },
    { kind: 'user', id: '5', text: 'again', at: 5 },
  ] as any);
  assert(t2.length === 2 && t2.every((m) => m.role === 'user'), 'empty assistant + orphan tool dropped');
  assert(t2[0].role === 'user' && t2[1].role === 'user', 'both user messages survive');

  // answered chain stays intact
  const t3 = buildTranscript([
    { kind: 'user', id: '1', text: 'go', at: 1 },
    { kind: 'assistant', id: '2', text: '', at: 2, model: 'm', toolCalls: [{ id: 'c1', function: { name: 'read_file', arguments: '{}' } }] },
    { kind: 'tool', id: '3', callId: 'c1', name: 'read_file', args: '{}', result: '{"ok":true}', status: 'ok', at: 3 },
    { kind: 'assistant', id: '4', text: 'done', at: 4, model: 'm' },
  ] as any);
  assert(t3.length === 4 && t3[2].role === 'tool' && (t3[3] as any).content === 'done', 'healthy chain untouched');
}

// ---------- 11. retry on transient statuses (the429 fix) ----------
console.log('\n[11] Retry on429');
{
  scripts = [
    [{ status: 429, message: 'Rate limited by provider' }],
    [sse({ choices: [{ delta: { content: 'recovered' }, finish_reason: 'stop' }] })],
  ];
  const result = await runLoop({
    apiKey: 'k',
    baseUrl: 'https://example.test',
    model: 'm',
    messages: [{ role: 'user', content: 'hi' }],
    tools: [],
    hooks: {
      onTextDelta: () => {},
      onStepStart: () => {},
      onStepDone: () => {},
      requestApproval: async () => 'allow',
      onToolStart: () => {},
      onToolEnd: () => {},
      shouldAbort: () => false,
    },
    decide: async () => 'allow',
    execute: async () => ({ result: '{}', changed: false }),
  });
  assert(result.stop === 'done', `retry recovers from429 (stop=${result.stop}, err=${result.error ?? '-'})`);
  assert(
    result.messages.some((m) => m.role === 'assistant' && String(m.content ?? '').includes('recovered')),
    'retried response content present',
  );

  //400 must NOT retry (permanent — one shot)
  scripts = [[{ status: 400, message: 'bad request' }]];
  const r2 = await runLoop({
    apiKey: 'k',
    baseUrl: 'https://example.test',
    model: 'm',
    messages: [{ role: 'user', content: 'hi' }],
    tools: [],
    hooks: {
      onTextDelta: () => {},
      onStepStart: () => {},
      onStepDone: () => {},
      requestApproval: async () => 'allow',
      onToolStart: () => {},
      onToolEnd: () => {},
      shouldAbort: () => false,
    },
    decide: async () => 'allow',
    execute: async () => ({ result: '{}', changed: false }),
  });
  assert(r2.stop === 'error' && scripts.length === 0, '400 fails fast without retry');
}

// ---------- 12. MCP OAuth: crypto vectors + discovery + DCR + device + PKCE ----------
console.log('\n[12] MCP OAuth (Claude-style auto sign-in)');
{
  // -- SHA-256 vectors (pure TS, RN/Hermes-safe) --
  assert(
    (await sha256Hex('')) === 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    'sha256 empty vector',
  );
  assert(
    (await sha256Hex('abc')) === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    'sha256 abc vector',
  );

  // -- PKCE RFC 7636 appendix B --
  const pk = pkcePair('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
  assert(
    pk.challenge === 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    'PKCE S256 RFC 7636 vector',
  );

  const origFetch = (globalThis as any).fetch;
  const asMeta = {
    issuer: 'https://as.example',
    authorization_endpoint: 'https://as.example/authorize',
    token_endpoint: 'https://as.example/token',
    device_authorization_endpoint: 'https://as.example/device',
    registration_endpoint: 'https://as.example/register',
    scopes_supported: ['repo'],
  };

  try {
    // -- discovery: RFC 9728 protected-resource → RFC 8414 AS metadata --
    (globalThis as any).fetch = async (url: any) => {
      const u = String(url);
      if (u.includes('/.well-known/oauth-protected-resource')) {
        return {
          ok: true, status: 200, headers: { get: () => null },
          json: async () => ({ authorization_servers: ['https://as.example'] }),
        };
      }
      if (u === 'https://as.example/.well-known/oauth-authorization-server') {
        return { ok: true, status: 200, headers: { get: () => null }, json: async () => asMeta };
      }
      return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
    };
    const disc = await discoverAuth('https://mcp.example/mcp');
    assert(disc.ok && !!disc.meta, 'OAuth discovery resolves AS metadata');
    assert(disc.meta?.device_authorization_endpoint === 'https://as.example/device', 'discovery keeps device endpoint');
    assert(disc.meta?.registration_endpoint === 'https://as.example/register', 'discovery keeps registration endpoint');

    // -- dynamic client registration (public client — no id/secret typed) --
    (globalThis as any).fetch = async (url: any, init?: any) => {
      const u = String(url);
      let body: any = {};
      if (init?.body) {
        try { body = JSON.parse(init.body); } catch { body = {}; }
      }
      if (u === 'https://as.example/register') {
        assert(body.token_endpoint_auth_method === 'none', 'DCR registers a public client');
        assert(body.application_type === 'native', 'DCR declares application_type native');
        assert(
          Array.isArray(body.redirect_uris) && body.redirect_uris[0] === 'altercodex://oauth/callback',
          'DCR redirect is altercodex://oauth/callback',
        );
        return { ok: true, status: 201, headers: { get: () => null }, json: async () => ({ client_id: 'cli-123' }) };
      }
      if (u === 'https://as.example/device') {
        const form = Object.fromEntries(new URLSearchParams(init?.body ?? ''));
        assert(form.client_id === 'cli-123', 'device start uses registered client id');
        return {
          ok: true, status: 200, headers: { get: () => null },
          json: async () => ({ device_code: 'dev-1', user_code: 'ABCD-1234', verification_uri: 'https://as.example/activate', interval: 1, expires_in: 60 }),
        };
      }
      return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
    };
    const reg = await registerClient(disc.meta!);
    assert(reg.ok && reg.clientId === 'cli-123', 'registerClient returns client_id');

    // -- device flow: start + poll (pending → ok) --
    const start = await deviceStart(disc.meta!, 'cli-123');
    assert(start.ok && start.data?.user_code === 'ABCD-1234', 'deviceStart parses user_code');
    const session = start.data!;

    let devSteps = 0;
    (globalThis as any).fetch = async (url: any, init?: any) => {
      const u = String(url);
      const body = init?.body ? new URLSearchParams(init.body) : null;
      if (u === 'https://as.example/token') {
        assert(body?.get('grant_type')?.includes('device_code') === true, 'device poll uses device_code grant');
        devSteps++;
        if (devSteps === 1) {
          return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ error: 'authorization_pending' }) };
        }
        return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ access_token: 'at-1', refresh_token: 'rt-1', expires_in: 3600 }) };
      }
      return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
    };
    const poll1 = await devicePoll(disc.meta!, session);
    assert(poll1.status === 'pending', 'device poll surfaces authorization_pending');
    const poll2 = await devicePoll(disc.meta!, session);
    assert(poll2.status === 'ok' && (poll2 as any).token === 'at-1' && (poll2 as any).refreshToken === 'rt-1', 'device poll returns tokens');
    assert(typeof (poll2 as any).expiresIn === 'number', 'device poll parses expires_in');

    // -- authorize URL + PKCE exchange --
    const { verifier, challenge } = pkcePair();
    const authUrl = buildAuthorizeUrl(disc.meta!, 'cli-123', challenge, 'st-1', { resource: 'https://mcp.example/mcp' });
    assert(authUrl.startsWith('https://as.example/authorize?'), 'authorize URL points at AS');
    assert(authUrl.includes('code_challenge=' + encodeURIComponent(challenge)), 'authorize URL carries S256 challenge');
    assert(authUrl.includes('redirect_uri=' + encodeURIComponent('altercodex://oauth/callback')), 'authorize URL redirect is the deep link');
    assert(authUrl.includes('resource=' + encodeURIComponent('https://mcp.example/mcp')), 'authorize URL carries RFC 8707 resource');

    (globalThis as any).fetch = async (url: any, init?: any) => {
      const u = String(url);
      const body = init?.body ? new URLSearchParams(init.body) : null;
      if (u === 'https://as.example/token') {
        assert(body?.get('grant_type') === 'authorization_code', 'exchange uses authorization_code grant');
        assert(body?.get('code_verifier') === verifier, 'exchange sends the PKCE verifier');
        assert(body?.get('resource') === 'https://mcp.example/mcp', 'token exchange carries the resource indicator');
        return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ access_token: 'at-2', refresh_token: 'rt-2', expires_in: 1800 }) };
      }
      return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
    };
    const ex = await exchangeCode(disc.meta!, 'cli-123', 'code-1', verifier, 'https://mcp.example/mcp');
    assert(ex.ok && (ex as any).token === 'at-2' && (ex as any).refreshToken === 'rt-2', 'exchangeCode returns tokens');
  } finally {
    (globalThis as any).fetch = origFetch;
  }
}

// ---------- 13. separate storage per session (own project, fork clone, cleanup) ----------
console.log('\n[13] Per-session storage');
{
  const id = createSession();
  const st = useSessions.getState();
  const sess = st.sessions[id];
  assert(!!sess, 'session created');
  assert(!!sess && sess.projectId !== 'p-default', 'session owns a private project');

  const wss = useWorkspace.getState();
  const pid = sess!.projectId;
  assert(!!wss.projects[pid], 'private project exists');

  // write a file into this session's storage
  const proj = useWorkspace.getState().projects[pid];
  const w = new Workspace(proj.ws);
  w.write('agent-note.txt', 'hello-from-session');
  useWorkspace.getState().updateWS(pid, w.toJSON());

  // another session must NOT see that file (separate storage)
  const id2 = createSession();
  const sess2 = useSessions.getState().sessions[id2];
  assert(sess2.projectId !== pid, 'second session has a different project');
  const proj2 = useWorkspace.getState().projects[sess2.projectId];
  assert(!('agent-note.txt' in proj2.ws.files), 'storage is not shared between sessions');

  // fork clones the storage
  const fid = useSessions.getState().fork(id)!;
  const fsess = useSessions.getState().sessions[fid];
  assert(fsess.projectId !== pid, 'fork gets its own project');
  const fproj = useWorkspace.getState().projects[fsess.projectId];
  assert(fproj.ws.files['agent-note.txt'] === 'hello-from-session', 'fork cloned the files');

  // deleting the source session cleans up its orphaned project
  useSessions.getState().remove(id);
  assert(!useWorkspace.getState().projects[pid], 'orphan project removed with session');

  // fork keeps its clone
  assert(!!useWorkspace.getState().projects[fsess.projectId], 'fork storage survives');
  useSessions.getState().remove(fid);
  useSessions.getState().remove(id2);
}

// ---------- 14. multi-model team ("grok bot") ----------
console.log('\n[14] Multi-model team');
{
  // needs a real API config so the agent loop runs
  useSettings.getState().set({
    apiKey: 'test-key',
    baseUrl: 'https://openrouter.ai/api/v1',
    mcpServers: [],
    autoCompact: false,
  });

  const id = createSession();
  // lead = default model, plus two extra team members (3 total)
  const lead = useSessions.getState().sessions[id].model;
  const m2 = 'anthropic/claude-3.5-sonnet';
  const m3 = 'google/gemini-flash-1.5';
  useSessions.getState().patch(id, { team: [m2, m3] });
  const roster = [lead, m2, m3];

  // queue: round 1 work (lead, m2, m3), round 2 review (lead, m2, m3), then lead synthesis
  const work = (tag: string) => [
    sse({ choices: [{ delta: { content: tag, role: 'assistant' }, finish_reason: 'stop' }], usage: { prompt_tokens: 40, completion_tokens: 30 } }),
  ];
  const review = (tag: string) => [
    sse({ choices: [{ delta: { content: tag, role: 'assistant' }, finish_reason: 'stop' }], usage: { prompt_tokens: 20, completion_tokens: 15 } }),
  ];
  scripts = [
    work('LEAD_WORK'),
    work('M2_WORK'),
    work('M3_WORK'),
    review('LEAD_REVIEW'),
    review('M2_REVIEW'),
    review('M3_REVIEW'),
    [sse({ choices: [{ delta: { content: 'FINAL_ANSWER', role: 'assistant' }, finish_reason: 'stop' }], usage: { prompt_tokens: 60, completion_tokens: 25 } })],
  ];

  FakeXHR.sentBodies = [];
  await sendMessage(id, 'Build a tiny CLI todo app');

  const sess = useSessions.getState().sessions[id];
  const team = sess.items.filter((i: any) => i.kind === 'team');
  assert(team.length === 6, `6 team contributions (3 work + 3 review) (got ${team.length})`);
  assert(team.filter((i: any) => i.phase === 'work').length === 3, 'three work items');
  assert(team.filter((i: any) => i.phase === 'review').length === 3, 'three review items');
  assert(team.some((i: any) => i.model === m2) && team.some((i: any) => i.model === m3), 'both members contributed');
  assert(team.every((i: any) => i.usage && i.usage.p > 0), 'per-model usage captured');

  const assistant = sess.items.filter((i: any) => i.kind === 'assistant');
  assert(assistant.length >= 1 && (assistant[assistant.length - 1] as any).text.includes('FINAL_ANSWER'), 'lead synthesized a final answer');

  // usage from the team rounds must be credited to the session
  assert(sess.usageP > 0 && sess.usageC > 0, `session usage credited (p=${sess.usageP}, c=${sess.usageC})`);

  // the lead turn's request must have seen the team discussion in its transcript
  const lastBody: any = FakeXHR.sentBodies[FakeXHR.sentBodies.length - 1];
  const transcript = JSON.stringify(lastBody?.messages ?? []);
  assert(transcript.includes('LEAD_WORK') && transcript.includes('M3_REVIEW'), 'lead turn sees the team discussion');

  // continue must NOT re-run the team rounds
  const before = team.length;
  scripts = [[sse({ choices: [{ delta: { content: 'MORE', role: 'assistant' }, finish_reason: 'stop' }] })]];
  await runTurn(id);
  const after = useSessions.getState().sessions[id].items.filter((i: any) => i.kind === 'team').length;
  assert(after === before, 'continue does not add new team rounds');

  useSessions.getState().remove(id);
}


// ---------- 15. team hardening (v6 Stage 1): roster/role logic, error class, pre-flight probe ----------
console.log('\n[15] Team hardening (v6 Stage 1)');
{
  // (a) pure roster + role + budget logic
  const r1 = teamRoster('a', ['b', 'c', 'd', 'e']);
  assert(r1.length === 3 && r1[0] === 'a' && r1[1] === 'b' && r1[2] === 'c', 'teamRoster caps at 3, lead first');
  const r2 = teamRoster('a', ['a', 'b', 'b']);
  assert(r2.length === 2 && r2[0] === 'a' && !r2.includes('a', 1), 'teamRoster dedups lead from members');
  assert(
    roleForIndex(0) === 'Architect' && roleForIndex(1) === 'Builder' && roleForIndex(2) === 'Reviewer' && roleForIndex(3) === 'Architect',
    'roleForIndex cycles Architect/Builder/Reviewer',
  );
  assert(classifyMemberError({ message: '401 Unauthorized' }) === 'auth', '401 → auth (non-retryable)');
  assert(classifyMemberError({ message: 'Incorrect API key provided' }) === 'auth', 'bad key → auth');
  assert(classifyMemberError({ message: 'network timeout' }) === 'error', 'generic error stays error (retryable)');
  assert(DEFAULT_MEMBER_BUDGET.maxSteps === 1 && DEFAULT_MEMBER_BUDGET.timeoutMs === 60_000, 'default member budget sane');

  // (b) runtime: a member absent from the loaded model catalog is skipped, the turn still completes
  const origFetch = (globalThis as any).fetch;
  (globalThis as any).fetch = async (url: string) => {
    if (String(url).endsWith('/models')) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          data: [
            { id: 'openai/gpt-4o-mini', name: 'GPT-4o mini' },
            { id: 'anthropic/claude-3.5-sonnet', name: 'Claude 3.5 Sonnet' },
          ],
        }),
      };
    }
    return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
  };
  await loadModels(true);
  const catalog = getRun().models;
  assert(!!catalog && catalog.length === 2, 'model catalog loaded for pre-flight probe');

  const id = createSession();
  const m2 = 'anthropic/claude-3.5-sonnet'; // in catalog
  const m3 = 'google/gemini-flash-1.5'; // NOT in catalog → must be skipped
  useSessions.getState().patch(id, { team: [m2, m3] });

  const tag = (t: string) => [
    sse({ choices: [{ delta: { content: t, role: 'assistant' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 10 } }),
  ];
  // surviving members in Promise.all order: lead work, m2 work, lead review, m2 review, then lead synthesis
  scripts = [tag('LW'), tag('M2W'), tag('LR'), tag('M2R'), tag('FINAL')];

  FakeXHR.sentBodies = [];
  await sendMessage(id, 'Write a haiku');

  const sess = useSessions.getState().sessions[id];
  const team = sess.items.filter((i: any) => i.kind === 'team');
  const notes = sess.items.filter((i: any) => i.kind === 'note');
  assert(team.length === 4, `only in-catalog members run: 4 contributions (got ${team.length})`);
  assert(team.filter((i: any) => i.model === m2).length === 2, 'in-catalog member m2 contributed (work + review)');
  assert(!team.some((i: any) => i.model === m3), 'absent member m3 did not contribute');
  assert(
    notes.some((i: any) => String(i.text).includes('not in your model list') && String(i.text).includes(m3)),
    'a note explains the skip',
  );
  const assistant = sess.items.filter((i: any) => i.kind === 'assistant');
  assert(assistant.length > 0 && String((assistant[assistant.length - 1] as any).text).includes('FINAL'), 'lead synthesized despite the skip');

  (globalThis as any).fetch = origFetch;
  useSessions.getState().remove(id);
}


// ---------- 16. team hardening (v6 Stages 4–9): broken member, condensed brief, team_hint ----------
console.log('\n[16] Team hardening (v6 Stages 4–9)');
{
  useSettings.getState().set({ apiKey: 'test-key', baseUrl: 'https://openrouter.ai/api/v1', mcpServers: [], autoCompact: false });
  const id = createSession();
  const lead = useSessions.getState().sessions[id].model; // openai/gpt-4o-mini (in catalog loaded by [15])
  const m2 = 'anthropic/claude-3.5-sonnet'; // in catalog
  useSessions.getState().patch(id, { team: [m2] });

  const work = (tag: string) => [sse({ choices: [{ delta: { content: tag, role: 'assistant' }, finish_reason: 'stop' }], usage: { prompt_tokens: 30, completion_tokens: 20 } })];
  const err400 = [{ status: 400, message: 'Bad request from provider' }];
  // lead succeeds both rounds; m2 400s every attempt. The supervisor retries once then
  // skips (the same retry-once-then-skip path a 429 member takes — runLoop's internal
  // 429 backoff is covered by [11]). 400 is used here to keep the test fast.
  scripts = [
    work('LEAD_WORK'), // 0 lead work
    err400, // 1 m2 work attempt 1
    err400, // 2 m2 work attempt 2 (supervisor retry)
    work('LEAD_REVIEW'), // 3 lead review
    err400, // 4 m2 review attempt 1
    err400, // 5 m2 review attempt 2
    work('FINAL'), // 6 lead synthesis
  ];

  FakeXHR.sentBodies = [];
  await sendMessage(id, 'Build a tiny CLI todo app');

  const sess = useSessions.getState().sessions[id];
  const team = sess.items.filter((i: any) => i.kind === 'team');
  const notes = sess.items.filter((i: any) => i.kind === 'note');
  // (a) a broken member must not stall the turn
  assert(team.length === 2, `only the healthy lead contributed (got ${team.length})`);
  assert(team.every((i: any) => i.model === lead), 'the failing member produced no team items');
  assert(
    notes.some((i: any) => String(i.text).includes(m2) && /failed|timed out/.test(i.text)),
    'the failing member is noted and skipped',
  );
  const assistant = sess.items.filter((i: any) => i.kind === 'assistant');
  assert(assistant.length > 0 && String((assistant[assistant.length - 1] as any).text).includes('FINAL'), 'lead still synthesized despite the failure');
  // (c) lead transcript is condensed (brief only) and carries the team_hint (Stage 9)
  const lastBody: any = FakeXHR.sentBodies[FakeXHR.sentBodies.length - 1];
  const messages: any[] = lastBody?.messages ?? [];
  const asst = messages.filter((m) => m.role === 'assistant');
  assert(asst.length === 1, `lead request carries only the condensed brief, not the full fold (got ${asst.length} assistant msgs)`);
  const transcript = JSON.stringify(messages);
  assert(transcript.includes('### Team discussion (condensed)'), 'lead transcript carries the condensed brief');
  assert(transcript.includes('Team synthesis'), 'lead system prompt carries the team_hint');
  useSessions.getState().remove(id);
}

// ---------- 17. read_team lead tool (Stage 6) ----------
console.log('\n[17] read_team tool');
{
  const id = createSession();
  useSessions.getState().addItem(id, {
    kind: 'team',
    id: 'tm-x',
    model: 'anthropic/claude-3.5-sonnet',
    role: 'Builder',
    phase: 'work',
    text: 'FULL MEMBER TEXT',
    at: Date.now(),
  } as any);
  const ctx: ToolCtx = {
    getWS: () => ({ files: {}, history: [], future: [] }),
    setWS: () => {},
    runSubagent: async () => 'x',
    webSearchEnabled: () => false,
    teamItem: (tid) => {
      const it: any = useSessions.getState().sessions[id]?.items.find((i: any) => i.kind === 'team' && i.id === tid);
      return it && it.kind === 'team' ? { model: it.model, phase: it.phase, role: it.role, text: it.text } : null;
    },
  };
  const ok = await executeTool('read_team', { id: 'tm-x' }, ctx);
  assert(ok.result.includes('FULL MEMBER TEXT') && ok.result.includes('Builder'), 'read_team returns full text + role');
  const miss = await executeTool('read_team', { id: 'ghost' }, ctx);
  assert(miss.result.includes('No team contribution'), 'read_team errors on unknown id');
  useSessions.getState().remove(id);
}

// ---------- 18. per-member provider override (Stage 10 UI→engine) ----------
console.log('\n[18] Per-member provider override');
{
  useSettings.getState().set({ apiKey: 'test-key', baseUrl: 'https://openrouter.ai/api/v1', mcpServers: [], autoCompact: false });
  const id = createSession();
  const m2 = 'anthropic/claude-3.5-sonnet'; // in catalog loaded by [15]
  // m2 uses a local provider instead of the session's cloud settings
  useSessions.getState().patch(id, { team: [{ model: m2, baseUrl: 'http://localhost:1234/v1', apiKey: 'local-key' }] });

  const work = (tag: string) => [sse({ choices: [{ delta: { content: tag, role: 'assistant' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 10 } })];
  scripts = [work('LW'), work('M2W'), work('LR'), work('M2R'), work('FINAL')];

  FakeXHR.sentBodies = [];
  FakeXHR.sentUrls = [];
  await sendMessage(id, 'Summarize this repo');

  const sess = useSessions.getState().sessions[id];
  const team = sess.items.filter((i: any) => i.kind === 'team');
  assert(team.length === 4, `member with custom provider still ran both rounds (got ${team.length})`);
  assert(team.filter((i: any) => i.model === m2).length === 2, 'custom-provider member contributed work + review');
  // the custom baseUrl must have actually been used for that member's requests
  assert(FakeXHR.sentUrls.some((u) => u.includes('localhost:1234')), 'member request routed to its custom baseUrl');
  assert(FakeXHR.sentUrls.some((u) => u.includes('openrouter.ai')), 'lead request still uses session settings');
  useSessions.getState().remove(id);
}

// ---------- 19. custom-provider member not in cloud catalog must NOT be skipped ----------
console.log('\n[19] Custom-provider member outside cloud catalog');
{
  useSettings.getState().set({ apiKey: 'test-key', baseUrl: 'https://openrouter.ai/api/v1', mcpServers: [], autoCompact: false });
  const id = createSession();
  // 'local/llama-3' is NOT in the loaded OpenRouter catalog, but it has its own
  // baseUrl, so the pre-flight probe must not skip it (the catalog can't know
  // about a local server's models).
  useSessions.getState().patch(id, { team: [{ model: 'local/llama-3', baseUrl: 'http://localhost:1234/v1', apiKey: 'x' }] });

  const work = (tag: string) => [sse({ choices: [{ delta: { content: tag, role: 'assistant' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 10 } })];
  scripts = [work('LW'), work('M2W'), work('LR'), work('M2R'), work('FINAL')];

  FakeXHR.sentBodies = [];
  FakeXHR.sentUrls = [];
  await sendMessage(id, 'Local model test');

  const team = useSessions.getState().sessions[id].items.filter((i: any) => i.kind === 'team');
  assert(team.length === 4, `local-provider member ran despite absent from cloud catalog (got ${team.length})`);
  assert(team.some((i: any) => i.model === 'local/llama-3'), 'local model contributed (not skipped)');
  assert(FakeXHR.sentUrls.some((u) => u.includes('localhost:1234')), 'local member routed to its own baseUrl');
  useSessions.getState().remove(id);
}

// ---------- 20. connector framework: manifest + passive availability ----------
console.log('\n[20] Connector framework — manifest + passive availability');
{
  const origFetch = (globalThis as any).fetch;
  let calls = 0;
  (globalThis as any).fetch = async (_url: string, init: any) => {
    calls++;
    const body = JSON.parse(init.body);
    if (body.method === 'initialize')
      return { status: 200, headers: { get: (h: string) => (h.toLowerCase() === 'mcp-session-id' ? 'sess-42' : h.toLowerCase() === 'content-type' ? 'application/json' : null) }, text: async () => JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'MockMCP', version: '9.9.0' } } }) };
    if (body.method === 'notifications/initialized') return { status: 202, headers: { get: () => null }, text: async () => '' };
    if (body.method === 'tools/list')
      return { status: 200, headers: { get: (h: string) => (h.toLowerCase() === 'content-type' ? 'text/event-stream' : null) }, text: async () => `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { tools: [{ name: 'search_docs', description: 'search', inputSchema: { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] } }] } })}\n\n` };
    if (body.method === 'tools/call') return { status: 200, headers: { get: () => null }, text: async () => JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: 'OK' }] } }) };
    throw new Error('unexpected ' + body.method);
  };

  const srv: McpServerConfig = { id: 'm1', name: 'docs', url: 'https://example.test/mcp', enabled: true, description: 'Documentation search', kind: 'mcp', default: true };

  // passive listing of an UNprobed connector must NOT touch the network
  calls = 0;
  const unprobed: McpServerConfig = { id: 'm-unprobed', name: 'ghost', url: 'https://x.test/mcp', enabled: true };
  const passive = listConnectors([unprobed]);
  assert(passive.length === 1 && passive[0].available === undefined, 'unprobed connector shows no availability (passive, no network)');
  assert(calls === 0, 'passive listing made zero network calls');

  // active probe populates the cache + exposes availability
  const probe = await probeConnector(srv, true);
  assert(probe.available && probe.toolCount === 1, 'probe reports available with 1 tool');

  const listed = listConnectors([srv])[0];
  assert(listed.available === true, 'manifest lists connector as available after probe');
  assert(listed.toolCount === 1, 'toolCount surfaced');
  assert(listed.description === 'Documentation search', 'manifest description carried');
  assert(listed.dataDir === 'connector-data/m1/', 'isolated data dir derived from id');

  (globalThis as any).fetch = origFetch;
}

// ---------- 21. enable/disable + selection registry ----------
console.log('\n[21] Connector framework — enable/disable + selection registry');
{
  let servers: McpServerConfig[] = [
    { id: 'a', name: 'A', url: 'https://a/mcp', enabled: true, default: true },
    { id: 'b', name: 'B', url: 'https://b/mcp', enabled: false },
    { id: 'c', name: 'C', url: 'https://c/mcp', enabled: true, kind: 'platform' },
  ];
  servers = enableConnector(servers, 'b');
  assert(servers.find((s) => s.id === 'b')!.enabled === true, 'enableConnector turns b on');
  servers = disableConnector(servers, 'a');
  assert(servers.find((s) => s.id === 'a')!.enabled === false, 'disableConnector turns a off');
  assert(defaultConnector(servers)?.id === 'b', 'defaultConnector falls back to first enabled when default is off');
  assert(selectedConnector(servers, 'platform')?.id === 'c', 'selectedConnector picks by kind');
  servers = enableConnector(servers, 'a'); // bring a back before selecting it as default
  servers = setDefaultConnector(servers, 'a');
  assert(servers.find((s) => s.id === 'a')!.default === true && servers.find((s) => s.id === 'b')!.default === false, 'setDefaultConnector is exclusive');
  assert(defaultConnector(servers)?.id === 'a', 'defaultConnector now a');
  const before = servers.length;
  servers = registerConnector(servers, { id: 'a', name: 'dup', url: 'https://dup/mcp', enabled: true });
  assert(servers.length === before, 'registerConnector rejects duplicate id');
  servers = registerConnector(servers, { name: 'D', url: 'https://d/mcp', enabled: true });
  assert(servers.length === before + 1 && servers[servers.length - 1].id.startsWith('conn-'), 'registerConnector mints a new id');
  const newId = servers[servers.length - 1].id;
  servers = removeConnector(servers, newId);
  assert(servers.length === before, 'removeConnector drops the connector');
}

// ---------- 22. connect/register + finalize lifecycle ----------
console.log('\n[22] Connector framework — connect/register + finalize lifecycle');
{
  const origFetch = (globalThis as any).fetch;
  let initCalls = 0;
  let listCalls = 0;
  (globalThis as any).fetch = async (_url: string, init: any) => {
    const body = JSON.parse(init.body);
    if (body.method === 'initialize') { initCalls++; return { status: 200, headers: { get: (h: string) => (h.toLowerCase() === 'mcp-session-id' ? 'sess-42' : null) }, text: async () => JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'MockMCP', version: '1' } } }) }; }
    if (body.method === 'notifications/initialized') return { status: 202, headers: { get: () => null }, text: async () => '' };
    if (body.method === 'tools/list') { listCalls++; return { status: 200, headers: { get: (h: string) => (h.toLowerCase() === 'content-type' ? 'text/event-stream' : null) }, text: async () => `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { tools: [{ name: 't', description: 'd', inputSchema: { type: 'object', properties: {} } }] } })}\n\n` }; }
    return { status: 200, headers: { get: () => null }, text: async () => JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { content: [] } }) };
  };

  const srv: McpServerConfig = { id: 'lc1', name: 'L', url: 'https://l/mcp', enabled: true };
  const off: McpServerConfig = { id: 'lc2', name: 'Off', url: 'https://off/mcp', enabled: false };

  const r = await connectConnector(srv);
  assert(r.ok && r.sessionId === 'sess-42', 'connectConnector registers and captures session id');
  assert(getActiveConnector('lc1')?.sessionId === 'sess-42', 'active registry holds the connector');
  assert(initCalls === 1 && listCalls === 1, 'connect does exactly one handshake + list');

  await connectConnector(srv); // warm cache → idempotent
  assert(initCalls === 1 && listCalls === 1, 'second connect reuses warm cache (no second handshake)');

  const summary = await connectAllEnabled([srv, off]);
  assert(summary['lc1'].ok && summary['lc2'] === undefined, 'connectAllEnabled skips disabled connectors');

  finalizeConnector('lc1');
  assert(getActiveConnector('lc1') === undefined, 'finalizeConnector drops from active registry');
  assert(mcpCacheSnapshot('lc1') === null, 'finalizeConnector invalidates the tool cache');

  await connectConnector(srv);
  assert(getActiveConnector('lc1') !== undefined, 'reconnect registers again after finalize');
  finalizeAllConnectors();
  assert(activeConnectorIds().length === 0, 'finalizeAllConnectors clears the registry');

  (globalThis as any).fetch = origFetch;
}

// ---------- 23. per-connector isolated storage ----------
console.log('\n[23] Connector framework — per-connector isolated storage');
{
  const ws = new Workspace();
  writeConnectorData(ws, 'c1', 'state.json', '{"x":1}');
  assert(readConnectorData(ws, 'c1', 'state.json') === '{"x":1}', 'write/read connector data round-trips');

  writeConnectorData(ws, 'c1', '../escape.json', 'bad');
  assert(readConnectorData(ws, 'c1', 'escape.json') === 'bad', 'traversal normalized to connector dir');
  assert(ws.read('escape.json') === undefined, 'traversal cannot write outside connector-data/<id>/');

  assert(connectorDataDir('weird id!') === 'connector-data/weird_id_/', 'connector id sanitized for storage path');

  writeConnectorData(ws, 'c2', 'state.json', '{"y":2}');
  assert(readConnectorData(ws, 'c1', 'state.json') === '{"x":1}' && readConnectorData(ws, 'c2', 'state.json') === '{"y":2}', 'connector store is isolated per id');
}

console.log(`\n${failed === 0 ? 'ALL PASSED' : 'FAILURES'} — ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
