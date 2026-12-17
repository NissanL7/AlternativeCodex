// PocketAgent engine — shared types (pure TS, no React/RN imports)

export interface ToolCall {
  id: string;
  type?: 'function';
  function: { name: string; arguments: string };
}

export type Msg =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string; name?: string };

export interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}

export interface ORModel {
  id: string;
  name?: string;
  description?: string;
  created?: number;
  context_length?: number | null;
  pricing?: { prompt?: string; completion?: string; image?: string; request?: string };
  supported_parameters?: string[] | null;
  architecture?: { modality?: string; input_modalities?: string[]; output_modalities?: string[] };
}

export interface ToolDef {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
  /** Mutating tools are gated by permission mode. */
  mutating?: boolean;
}

export type Decision = 'allow' | 'deny';
export type ApprovalChoice = 'allow' | 'allow_always' | 'deny' | 'deny_always';

export type Mode = 'plan' | 'build' | 'auto' | 'readonly';

export interface RunUsage {
  prompt: number;
  completion: number;
  cost: number;
}

export const MODES: Mode[] = ['build', 'plan', 'auto', 'readonly'];

export const MODE_LABEL: Record<Mode, string> = {
  build: 'Build',
  plan: 'Plan',
  auto: 'Auto',
  readonly: 'Read-only',
};

export const MODE_HINT: Record<Mode, string> = {
  build: 'Reads allowed; edits, deletes and JS ask for approval',
  plan: 'Analysis only — no file changes, no JS execution',
  auto: 'Full access without approval prompts',
  readonly: 'Only read-only tools are available to the model',
};

/** Estimate tokens ≈ chars/4 (rough, same approach as most harnesses). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function estimateMessagesTokens(msgs: Msg[]): number {
  let n = 0;
  for (const m of msgs) {
    if (m.role === 'tool') n += estimateTokens(m.content) + 8;
    else if (m.role === 'assistant') n += estimateTokens(m.content ?? '') + (m.tool_calls ? 40 * m.tool_calls.length : 0) + 4;
    else n += estimateTokens(m.content) + 4;
  }
  return n;
}

export function shortModel(id: string): string {
  const parts = id.split('/');
  return parts.length > 1 ? parts.slice(1).join('/') : id;
}
