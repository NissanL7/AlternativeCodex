// Context compaction — when the transcript grows past a token threshold,
// summarize the old portion into a single message (OpenCode/Gemini-style).

import { postChat } from './orouter';
import { estimateMessagesTokens, type Msg } from './types';

const RECENT_KEEP = 10; // never touch the newest messages

export function shouldCompact(messages: Msg[], thresholdTokens: number): boolean {
  return estimateMessagesTokens(messages) > thresholdTokens;
}

/** Returns a new message list with the older portion replaced by a summary. */
export async function compactMessages(opts: {
  apiKey: string;
  baseUrl: string;
  model: string;
  messages: Msg[];
  thresholdTokens: number;
  title?: string;
  referer?: string;
}): Promise<{ messages: Msg[]; compacted: boolean; summary?: string; error?: string }> {
  if (!shouldCompact(opts.messages, opts.thresholdTokens)) {
    return { messages: opts.messages, compacted: false };
  }
  const keepFrom = Math.max(1, opts.messages.length - RECENT_KEEP);
  const system = opts.messages[0]?.role === 'system' ? opts.messages[0] : null;
  const older = opts.messages.slice(system ? 1 : 0, keepFrom);
  const recent = opts.messages.slice(keepFrom);

  if (older.length < 4) return { messages: opts.messages, compacted: false };

  const transcript = older
    .map((m) => {
      if (m.role === 'assistant') {
        const tc = m.tool_calls?.map((t) => `  [tool_call ${t.function.name} ${t.function.arguments.slice(0, 300)}]`).join('\n');
        return `ASSISTANT: ${m.content ?? '(no text)'}${tc ? '\n' + tc : ''}`;
      }
      if (m.role === 'tool') return `TOOL_RESULT(${m.name ?? m.tool_call_id}): ${m.content.slice(0, 500)}`;
      return `${m.role.toUpperCase()}: ${m.content}`;
    })
    .join('\n\n');

  const res = await postChat({
    apiKey: opts.apiKey,
    baseUrl: opts.baseUrl,
    model: opts.model,
    title: opts.title,
    referer: opts.referer,
    maxTokens: 1200,
    messages: [
      {
        role: 'user',
        content:
          'Compress this agent-session transcript into a dense handoff note for the same agent continuing the work. Preserve: goal, decisions made, files created/edited (with paths), what was tried and failed, current state, and the next concrete steps. Lossless on facts, ruthless on prose. Output only the note.\n\n<transcript>\n' +
          transcript.slice(0, 60000) +
          '\n</transcript>',
      },
    ],
  });

  if (res.error) return { messages: opts.messages, compacted: false, error: res.error };

  const summaryMsg: Msg = {
    role: 'user',
    content:
      '[Earlier conversation was compacted to fit context. Handoff note from the previous segment — continue from here, do not re-read files already described unless needed:]\n\n' +
      (res.text || '(empty summary)'),
  };
  const out: Msg[] = [];
  if (system) out.push(system);
  out.push(summaryMsg, ...recent);
  return { messages: out, compacted: true, summary: res.text };
}
