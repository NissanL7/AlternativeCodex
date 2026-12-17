/**
 * PocketAgent engine smoke test — runs the real agent loop in Node with a
 * scripted fake XHR SSE transport (no network, no UI).
 * Run: npx tsx scripts/smoke.ts
 */
import { runLoop } from '../src/engine/agent';
import { Workspace, lineDiff, normalizePath } from '../src/engine/workspace';
import { effectiveEffect, modeDecision, toolsForMode, type PermissionState } from '../src/engine/permissions';
import { collectMcpTools, executeMcpTool, mcpInitialize, mcpListTools, type McpServerConfig } from '../src/engine/mcp';
import { TOOLS, executeTool, type ToolCtx } from '../src/engine/tools';
import { buildSystemPrompt } from '../src/engine/prompt';
import { allSkills } from '../src/engine/skills';
import { buildTranscript } from '../src/store/sessions';
import type { Msg } from '../src/engine/types';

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
type Script = { body: any }[];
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

  open(_m: string, url: string) {
    this.url = url;
  }
  setRequestHeader() {}
  abort() {
    this.onabort?.();
  }
  send(body: string) {
    this.sent = JSON.parse(body);
    const script = scripts.shift();
    if (!script) throw new Error('No scripted response left for ' + this.url);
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
  assert(prompt.includes('PocketAgent') && prompt.includes('Mode: BUILD'), 'prompt identity + mode');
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

console.log(`\n${failed === 0 ? 'ALL PASSED' : 'FAILURES'} — ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
