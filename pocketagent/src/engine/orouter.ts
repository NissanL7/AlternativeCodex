// OpenRouter transport — XHR-based SSE (works on React Native *and* web,
// unlike fetch ReadableStream). Handles tool-call delta assembly, usage
// chunks, in-stream errors and cancellation.

import type { Msg, ORModel, ToolCall, Usage } from './types';

export const DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1';

export interface StreamHandlers {
  onDelta(text: string): void;
  /** Called once per completed tool call slot as deltas arrive (may be partial). */
  onToolCallDelta(index: number, id: string | undefined, name: string | undefined, argsDelta: string): void;
}

export interface StreamResult {
  finishReason: string | null;
  usage?: Usage;
  toolCalls: ToolCall[];
  content: string;
  error?: string;
  /** HTTP status when the error came from a non-2xx response (for retry logic). */
  status?: number;
  aborted?: boolean;
}

export interface StreamOpts {
  apiKey: string;
  baseUrl: string;
  model: string;
  messages: Msg[];
  tools?: unknown[];
  toolChoice?: unknown;
  maxTokens?: number;
  handlers?: StreamHandlers;
  timeoutMs?: number;
  title?: string;
  referer?: string;
}

export interface StreamHandle {
  done: Promise<StreamResult>;
  abort(): void;
}

function headers(apiKey: string, title?: string, referer?: string): Record<string, string> {
  const h: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
  };
  if (title) h['X-Title'] = title;
  if (referer) h['HTTP-Referer'] = referer;
  return h;
}

/** POST /chat/completions with stream:true, parsed incrementally via XHR. */
export function streamChat(opts: StreamOpts): StreamHandle {
  const toolCalls: ToolCall[] = [];
  let content = '';
  let finishReason: string | null = null;
  let usage: Usage | undefined;
  let errorMsg: string | undefined;
  let httpStatus: number | undefined;
  let aborted = false;
  let doneFlag = false;

  const xhr = new XMLHttpRequest();
  let resolveFn: (r: StreamResult) => void = () => {};
  const done = new Promise<StreamResult>((res) => {
    resolveFn = res;
  });

  const finish = () => {
    if (doneFlag) return;
    doneFlag = true;
    resolveFn({ finishReason, usage, toolCalls, content, error: errorMsg, status: httpStatus, aborted });
  };

  const handleObj = (obj: any) => {
    if (obj?.error) {
      errorMsg = typeof obj.error === 'string' ? obj.error : obj.error.message || JSON.stringify(obj.error);
      return;
    }
    if (obj?.usage) usage = { ...(usage ?? {}), ...obj.usage };
    const choice = obj?.choices?.[0];
    if (!choice) return;
    const delta = choice.delta ?? {};
    if (typeof delta.content === 'string' && delta.content) {
      content += delta.content;
      opts.handlers?.onDelta(delta.content);
    }
    if (Array.isArray(delta.tool_calls)) {
      for (const tc of delta.tool_calls) {
        const idx = typeof tc.index === 'number' ? tc.index : 0;
        while (toolCalls.length <= idx) toolCalls.push({ id: `call_${toolCalls.length}`, function: { name: '', arguments: '' } });
        const slot = toolCalls[idx];
        if (tc.id) slot.id = tc.id;
        if (tc.function?.name) slot.function.name += tc.function.name;
        if (tc.function?.arguments) {
          slot.function.arguments += tc.function.arguments;
          opts.handlers?.onToolCallDelta(idx, tc.id, tc.function.name, tc.function.arguments);
        }
      }
    }
    if (choice.finish_reason) finishReason = choice.finish_reason;
  };

  let buf = '';
  let pos = 0;

  const pump = () => {
    let text: string;
    try {
      text = xhr.responseText ?? '';
    } catch {
      return;
    }
    buf += text.slice(pos);
    pos = text.length;
    let idx: number;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line.startsWith('data:')) continue; // ignore comments / event: lines
      const data = line.slice(5).trim();
      if (data === '[DONE]') {
        finish();
        return;
      }
      try {
        handleObj(JSON.parse(data));
      } catch {
        /* partial/garbled line — skip */
      }
    }
  };

  try {
    xhr.open('POST', `${opts.baseUrl.replace(/\/$/, '')}/chat/completions`);
  } catch (e: any) {
    resolveFn({ finishReason: null, toolCalls, content, error: `Cannot reach ${opts.baseUrl}: ${e?.message ?? e}` });
    return { done, abort: () => {} };
  }
  for (const [k, v] of Object.entries(headers(opts.apiKey, opts.title, opts.referer))) xhr.setRequestHeader(k, v);
  xhr.timeout = opts.timeoutMs ?? 300000;
  xhr.responseType = 'text';

  xhr.onprogress = () => pump();
  xhr.onreadystatechange = () => {
    if (xhr.readyState === 4) {
      pump();
      if (!doneFlag) {
        if (xhr.status === 0) {
          if (aborted) finish();
          else {
            errorMsg = 'Network error — check your connection (or CORS/proxy settings in Settings).';
            finish();
          }
        } else if (xhr.status >= 400) {
          httpStatus = xhr.status;
          errorMsg = extractError(xhr.responseText, xhr.status, opts.model);
          finish();
        } else finish();
      }
    }
  };
  xhr.ontimeout = () => {
    errorMsg = 'Request timed out (5 min).';
    finish();
  };
  xhr.onabort = () => {
    aborted = true;
    finish();
  };
  xhr.onerror = () => {
    if (!aborted && !errorMsg) errorMsg = 'Network error reaching OpenRouter.';
    finish();
  };

  const body: Record<string, unknown> = {
    model: opts.model,
    messages: opts.messages,
    stream: true,
  };
  if (opts.tools && opts.tools.length > 0) {
    body.tools = opts.tools.map(wireTool);
    if (opts.toolChoice) body.tool_choice = wireToolChoice(opts.toolChoice);
  }
  if (opts.maxTokens) body.max_tokens = opts.maxTokens;

  try {
    xhr.send(JSON.stringify(body));
  } catch (e: any) {
    errorMsg = `Send failed: ${e?.message ?? e}`;
    finish();
  }

  return {
    done,
    abort: () => {
      aborted = true;
      try {
        xhr.abort();
      } catch {
        finish();
      }
    },
  };
}

/**
 * Chat-Completions tools are `{type:"function", function:{…}}` — providers
 * behind OpenRouter validate this strictly (`0.type: expected "function"`),
 * so normalize whatever we hold into the exact wire shape.
 */
export function wireTool(t: any): unknown {
  if (t && t.type === 'function' && t.function) return t;
  if (t && t.function) return { type: 'function', function: t.function };
  return {
    type: 'function',
    function: {
      name: t?.name ?? 'unknown',
      description: t?.description ?? '',
      parameters: t?.parameters ?? { type: 'object', properties: {} },
    },
  };
}

function wireToolChoice(tc: any): unknown {
  if (typeof tc === 'string') return tc;
  if (tc && tc.type === 'function' && tc.function) return tc;
  if (tc && tc.name) return { type: 'function', function: { name: tc.name } };
  return tc;
}

function extractError(responseText: string, status: number, model?: string): string {
  const modelBit = model ? ` (model: ${model})` : '';
  try {
    const obj = JSON.parse(responseText);
    const msg = obj?.error?.message ?? obj?.message ?? JSON.stringify(obj);
    if (status === 401) return `401 — invalid OpenRouter API key. ${msg}`;
    if (status === 404 && /tool/i.test(msg)) {
      return 'This model does not support tool calling (404 no endpoints support tool use). Pick a tool-capable model in the model picker.';
    }
    if (status === 402) {
      return (
        `402 — insufficient OpenRouter credits${modelBit}. ${msg} ` +
        `Your account has no credit balance: add credits at openrouter.ai/settings/credits, ` +
        `or pick a $0 model — open the model picker and choose the FREE group.`
      );
    }
    if (status === 429) return `429 — rate limited by the provider${modelBit}. ${msg}`;
    if (status >= 500) return `${status} — provider error${modelBit}. ${msg}`;
    if (status === 400 && /type.*function|expected\s*["']function["']/i.test(msg)) {
      return `400 — the provider rejected our tool format${modelBit}. ${msg} (fixed in v3 — if you see this, update the app.)`;
    }
    return `${status} — ${msg}`;
  } catch {
    return `${status} — ${responseText.slice(0, 400)}`;
  }
}

/** Non-streaming completion (used for compaction summaries). */
export async function postChat(opts: {
  apiKey: string;
  baseUrl: string;
  model: string;
  messages: Msg[];
  maxTokens?: number;
  title?: string;
  referer?: string;
}): Promise<{ text: string; usage?: Usage; error?: string }> {
  try {
    const res = await fetch(`${opts.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: headers(opts.apiKey, opts.title, opts.referer),
      body: JSON.stringify({
        model: opts.model,
        messages: opts.messages,
        max_tokens: opts.maxTokens ?? 1024,
      }),
    });
    const obj = await res.json();
    if (!res.ok) return { text: '', error: obj?.error?.message ?? `${res.status}` };
    return { text: obj?.choices?.[0]?.message?.content ?? '', usage: obj?.usage };
  } catch (e: any) {
    return { text: '', error: e?.message ?? String(e) };
  }
}

/** GET /models — full catalog. */
export async function listModels(baseUrl: string): Promise<ORModel[]> {
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/models`);
  if (!res.ok) throw new Error(`Model catalog request failed (${res.status})`);
  const obj = await res.json();
  return (obj?.data ?? []) as ORModel[];
}

/** GET /key — validate the key and show credit usage. */
export async function getKeyInfo(
  baseUrl: string,
  apiKey: string,
): Promise<{ ok: boolean; label?: string; usage?: number; limit?: number | null; error?: string }> {
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/key`, { headers: headers(apiKey) });
    if (!res.ok) return { ok: false, error: res.status === 401 ? 'Invalid API key' : `HTTP ${res.status}` };
    const obj = await res.json();
    return {
      ok: true,
      label: obj?.label,
      usage: obj?.usage,
      limit: obj?.limit ?? null,
    };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? String(e) };
  }
}

/** Does this model advertise tool support? undefined = unknown. */
export function modelSupportsTools(m: ORModel | undefined): boolean | undefined {
  if (!m) return undefined;
  const p = m.supported_parameters;
  if (Array.isArray(p)) return p.includes('tools');
  return undefined;
}

/** USD cost of a usage delta from pricing (price is per token, string). */
export function costOf(model: ORModel | undefined, usage: Usage | undefined): number {
  if (!model?.pricing || !usage) return 0;
  const p = parseFloat(model.pricing.prompt ?? '0') || 0;
  const c = parseFloat(model.pricing.completion ?? '0') || 0;
  return (usage.prompt_tokens ?? 0) * p + (usage.completion_tokens ?? 0) * c;
}
