// Permission engine: mode × per-tool rules × session overrides × settings defaults.
// Mirrors OpenCode's allow/ask/deny model, adapted to a phone.

import type { ApprovalChoice, Mode, ToolDef } from './types';

export type Effect = 'allow' | 'ask' | 'deny';

/** Tools that change state (files, execute code). */
export const MUTATING_TOOLS = new Set([
  'write_file',
  'edit_file',
  'delete_file',
  'run_js',
  'clear_workspace',
]);

/** Tools that are safe in every mode. */
export const READ_TOOLS = new Set([
  'list_files',
  'read_file',
  'grep',
  'glob',
  'web_fetch',
  'load_skill',
  'list_skills',
]);

export function isReadTool(name: string): boolean {
  return READ_TOOLS.has(name);
}

export function isMutating(name: string): boolean {
  return MUTATING_TOOLS.has(name);
}

/** MCP tools (mcp__server__tool) can have external side effects. */
export function isMcpToolName(name: string): boolean {
  return name.startsWith('mcp__');
}

/** Filter the full tool list for what the model may even see in this mode. */
export function toolsForMode(all: ToolDef[], mode: Mode): ToolDef[] {
  if (mode === 'readonly') return all.filter((t) => isReadTool(t.name) || t.name === 'task');
  // plan = analysis only: no file writes, no JS, no external MCP calls
  if (mode === 'plan') return all.filter((t) => !isMutating(t.name) && !isMcpToolName(t.name));
  return all;
}

/** Baseline decision for a tool under a mode (before overrides). */
export function modeDecision(mode: Mode, tool: string): Effect {
  if (isMutating(tool)) {
    if (mode === 'plan') return 'deny';
    if (mode === 'auto') return 'allow';
    if (mode === 'readonly') return 'deny';
    return 'ask'; // build
  }
  // MCP tools hit external systems — always confirm outside of auto mode
  if (isMcpToolName(tool)) {
    if (mode === 'auto') return 'allow';
    if (mode === 'plan' || mode === 'readonly') return 'deny';
    return 'ask';
  }
  // task (subagent) — read-only child loop; still worth confirming in build mode
  if (tool === 'task') return mode === 'auto' || mode === 'plan' ? 'allow' : 'ask';
  if (tool === 'web_search') return mode === 'auto' ? 'allow' : 'ask';
  return 'allow';
}

export interface PermissionState {
  mode: Mode;
  /** session-level "always" decisions, e.g. { write_file: 'allow' } */
  sessionOverrides: Record<string, Effect>;
  /** persisted user defaults from settings */
  settingsDefaults: Record<string, Effect>;
}

export function effectiveEffect(state: PermissionState, tool: string): Effect {
  const s = state.sessionOverrides[tool];
  if (s) return s;
  const d = state.settingsDefaults[tool];
  if (d) return d;
  return modeDecision(state.mode, tool);
}

export function choiceFor(effect: Effect, choice: ApprovalChoice): Effect | 'sticky' {
  if (choice === 'allow') return 'allow';
  if (choice === 'deny') return 'deny';
  return choice === 'allow_always' ? 'allow' : 'deny';
}
