// The agent loop: stream → assemble tool calls → permission gate → execute → repeat.

import { streamChat, type StreamHandle } from './orouter';
import type { ApprovalChoice, Decision, Msg, RunUsage, ToolCall, ToolDef, Usage } from './types';

export interface LoopHooks {
  /** Called for each text chunk of the current assistant step. */
  onTextDelta(text: string): void;
  /** A new assistant step began (after the previous tool round). */
  onStepStart(step: number): void;
  /** Assistant step finished — content is final for this step. */
  onStepDone(step: number, content: string, toolCalls: ToolCall[], usage?: Usage): void;
  /** Permission needed — resolved by the UI approval sheet. */
  requestApproval(description: string, tool: string, args: unknown): Promise<ApprovalChoice>;
  onToolStart(step: number, call: ToolCall): void;
  onToolEnd(step: number, call: ToolCall, result: string, status: 'ok' | 'error' | 'denied', ms: number): void;
  /** Return true to abort between steps / abort the in-flight stream. */
  shouldAbort(): boolean;
  /** Model list for fallback (optional). */
  models?: string[];
}

export interface LoopOpts {
  apiKey: string;
  baseUrl: string;
  model: string;
  messages: Msg[];
  tools: ToolDef[];
  hooks: LoopHooks;
  maxSteps?: number;
  maxTokens?: number;
  title?: string;
  referer?: string;
  /** Resolve decisions: 'ask' effect → requestApproval; overrides handled by caller. */
  decide(tool: string, args: unknown): Promise<Decision>;
  /** Execute an allowed tool; returns serialized result string. */
  execute(tool: string, args: unknown): Promise<{ result: string; changed: boolean }>;
}

export interface LoopResult {
  messages: Msg[];
  stop: 'done' | 'max_steps' | 'aborted' | 'error';
  error?: string;
  usage: RunUsage;
  steps: number;
  /** Handle of the in-flight stream (for external abort). */
  activeStream?: StreamHandle;
}

const TOOL_RESULT_MAX = 14000;

function clipResult(s: string): string {
  return s.length > TOOL_RESULT_MAX ? s.slice(0, TOOL_RESULT_MAX) + '\n…[result truncated]' : s;
}

/** Transient statuses worth retrying (nothing streamed yet). */
const RETRYABLE = new Set([429, 408, 500, 502, 503, 504]);
const RETRY_DELAYS_MS = [1500, 4000];

function sleep(ms: number): Promise<void> {
  return new Promise((res) => setTimeout(res, ms));
}

async function streamWithRetry(
  opts: LoopOpts,
  messages: Msg[],
  setStream: (h: StreamHandle | undefined) => void,
): Promise<Awaited<StreamHandle['done']>> {
  for (let attempt = 0; ; attempt++) {
    const handle = streamChat({
      apiKey: opts.apiKey,
      baseUrl: opts.baseUrl,
      model: opts.model,
      messages,
      tools: opts.tools,
      maxTokens: opts.maxTokens,
      title: opts.title,
      referer: opts.referer,
      handlers: {
        onDelta: (t) => opts.hooks.onTextDelta(t),
        onToolCallDelta: () => {},
      },
    });
    setStream(handle);
    const res = await handle.done;
    setStream(undefined);
    const canRetry =
      !res.aborted &&
      res.error != null &&
      res.status != null &&
      RETRYABLE.has(res.status) &&
      !res.content &&
      res.toolCalls.length === 0 &&
      attempt < RETRY_DELAYS_MS.length &&
      !opts.hooks.shouldAbort();
    if (canRetry) {
      await sleep(RETRY_DELAYS_MS[attempt]);
      continue;
    }
    return res;
  }
}

export async function runLoop(opts: LoopOpts): Promise<LoopResult> {
  const maxSteps = opts.maxSteps ?? 25;
  const messages: Msg[] = [...opts.messages];
  const usage: RunUsage = { prompt: 0, completion: 0, cost: 0 };
  let activeStream: StreamHandle | undefined;
  let steps = 0;

  // Track cost from usage via closure — runner re-reads usage from step callbacks.
  const addUsage = (u?: Usage) => {
    if (!u) return;
    usage.prompt += u.prompt_tokens ?? 0;
    usage.completion += u.completion_tokens ?? 0;
  };

  while (steps < maxSteps) {
    if (opts.hooks.shouldAbort()) {
      return { messages, stop: 'aborted', usage, steps, activeStream };
    }
    opts.hooks.onStepStart(steps);

    const res = await streamWithRetry(opts, messages, (h) => {
      activeStream = h;
    });

    if (res.aborted) {
      return { messages, stop: 'aborted', usage, steps };
    }
    if (res.error) {
      return { messages, stop: 'error', error: res.error, usage, steps };
    }

    addUsage(res.usage);

    const assistant: Msg = {
      role: 'assistant',
      content: res.content || null,
      ...(res.toolCalls.length ? { tool_calls: res.toolCalls } : {}),
    };
    messages.push(assistant);
    opts.hooks.onStepDone(steps, res.content, res.toolCalls, res.usage);
    steps++;

    if (!res.toolCalls.length || res.finishReason === 'stop') {
      return { messages, stop: 'done', usage, steps, ...(activeStream ? { activeStream } : {}) };
    }

    // Execute each tool call, append one tool message per call id.
    for (const call of res.toolCalls) {
      const name = call.function.name || 'unknown';
      let args: unknown = {};
      try {
        args = call.function.arguments ? JSON.parse(call.function.arguments) : {};
      } catch {
        args = { _raw: call.function.arguments };
      }

      if (opts.hooks.shouldAbort()) {
        messages.push({ role: 'tool', tool_call_id: call.id, name, content: JSON.stringify({ ok: false, error: 'aborted' }) });
        return { messages, stop: 'aborted', usage, steps };
      }

      // Show the card immediately (status "running" while the approval sheet is open).
      opts.hooks.onToolStart(steps, call);
      const decision = await opts.decide(name, args);
      const t0 = Date.now();

      if (decision === 'deny') {
        const result = JSON.stringify({ ok: false, error: 'Denied by user' });
        messages.push({ role: 'tool', tool_call_id: call.id, name, content: result });
        opts.hooks.onToolEnd(steps, call, result, 'denied', Date.now() - t0);
        continue;
      }

      let resultStr: string;
      let status: 'ok' | 'error' = 'ok';
      try {
        const { result } = await opts.execute(name, args);
        resultStr = clipResult(result);
        try {
          const parsed = JSON.parse(resultStr.startsWith('{') ? resultStr : '{"ok":true}');
          if (parsed && parsed.ok === false) status = 'error';
        } catch {
          /* non-JSON result — treat as ok */
        }
      } catch (e: any) {
        resultStr = JSON.stringify({ ok: false, error: e?.message ?? String(e) });
        status = 'error';
      }
      messages.push({ role: 'tool', tool_call_id: call.id, name, content: resultStr });
      opts.hooks.onToolEnd(steps, call, resultStr, status, Date.now() - t0);
    }
  }

  return { messages, stop: 'max_steps', usage, steps, ...(activeStream ? { activeStream } : {}) };
}
