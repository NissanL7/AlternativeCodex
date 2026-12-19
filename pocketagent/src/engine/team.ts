// Multi-model team ("grok bot") — pure prompt/roster helpers.
// Orchestration lives in store/runner (needs the agent loop + stores).

import type { ToolDef } from './types';

export type TeamRole = 'Architect' | 'Builder' | 'Reviewer';

export const TEAM_ROLES: TeamRole[] = ['Architect', 'Builder', 'Reviewer'];

/** A team member entry: a model id, optionally with its own provider creds. */
export interface TeamMemberConfig {
  model: string;
  baseUrl?: string;
  apiKey?: string;
}

const DUTY: Record<TeamRole, string> = {
  Architect:
    'design the approach: what to build, the structure, the key decisions and the order of steps',
  Builder:
    'produce the concrete working output exactly as it should be (code, text, commands) — complete and copy-paste ready',
  Reviewer:
    'find flaws, risks, missing edge cases and concrete improvements in what the others proposed',
};

/** Roster for a session: lead model first, then the extra team members (max 3). */
export function teamRoster(lead: string, members: (string | TeamMemberConfig)[] | undefined): string[] {
  const out = [lead];
  for (const m of members ?? []) {
    const model = typeof m === 'string' ? m : m.model;
    if (model && model !== lead && !out.includes(model)) out.push(model);
    if (out.length >= 3) break;
  }
  return out;
}

export function roleForIndex(i: number): TeamRole {
  return TEAM_ROLES[i % TEAM_ROLES.length];
}

/** System prompt for the parallel "do your part" round. */
export function memberWorkPrompt(opts: {
  role: TeamRole;
  model: string;
  roster: string[];
  task: string;
}): string {
  return [
    `You are ${opts.model}, the ${opts.role} on a small team of AI models working together on ONE task.`,
    `Team: ${opts.roster.join(', ')}.`,
    `Your job this round: ${DUTY[opts.role]}.`,
    'The user message below carries the task and context. Reply with ONLY your contribution in markdown — no preamble, no sign-off, no restating the task. The other models will review it next.',
    `Task: ${opts.task}`,
  ].join('\n');
}

/** System prompt for the cross-review round (everyone reads everyone). */
export function memberReviewPrompt(opts: {
  role: TeamRole;
  model: string;
  roster: string[];
  task: string;
}): string {
  return [
    `You are ${opts.model}, the ${opts.role} on a team of AI models: ${opts.roster.join(', ')}.`,
    'Round 2: every member has posted their working contribution (visible in the conversation below).',
    'Critique the OTHER members\' contributions — concrete flaws and improvements — then state any revision to your own part.',
    'Reply in markdown, concise, no preamble. This discussion is then synthesized by the lead model into the final answer.',
    `Task: ${opts.task}`,
  ].join('\n');
}

/** Human label for the team status line. */
export function teamStatusLabel(phase: 'work' | 'review', model: string, i: number, n: number): string {
  return phase === 'work' ? `Team · ${model} working (${i + 1}/${n})` : `Team · ${model} reviewing (${i + 1}/${n})`;
}

// ---------- team member runner contracts (used by store/runner) ----------

export interface MemberBudget {
  maxSteps: number;
  maxTokens: number;
  timeoutMs: number;
}

export const DEFAULT_MEMBER_BUDGET: MemberBudget = { maxSteps: 1, maxTokens: 1500, timeoutMs: 60_000 };

export interface TeamMemberSpec {
  model: string;
  role: TeamRole;
  baseUrl?: string;
  apiKey?: string;
  budget?: MemberBudget;
}

export type MemberOutcomeKind = 'auth' | 'empty' | 'timeout' | 'error';

/** Type-based failure classification (port Hermes: auth is non-retryable). */
export function classifyMemberError(err: unknown): MemberOutcomeKind {
  const msg = String((err as any)?.message ?? err ?? '').toLowerCase();
  if (/401|403|unauthor|forbidden|invalid.*key|api[ _-]?key|authentication|incorrect api/i.test(msg)) return 'auth';
  return 'error';
}

// ---------- role-enforced tool grants (port Hermes toolset blast-radius) ----------
// Roles used to live only in the prompt; now they gate which tools a member may
// see. Default session mode keeps members tool-less (v5 behavior) unless the user
// opts into `role` grants.
export function roleToolGrant(role: TeamRole, tools: ToolDef[]): ToolDef[] {
  if (role === 'Architect') return []; // design only — no tool surface
  if (role === 'Reviewer') return tools.filter((t) => !t.mutating); // read-only
  return tools; // Builder: full tool surface
}

// ---------- lead hint (port Hermes platform_hint) ----------
export interface TeamRosterEntry {
  model: string;
  role: TeamRole;
}

/** Structured hint injected into the lead's system prompt so it knows it is
 *  synthesizing a multi-model discussion and that detail is available on demand. */
export function teamHint(roster: TeamRosterEntry[]): string {
  if (!roster.length) return '';
  const lead = roster[0];
  const lines = [
    '## Team synthesis',
    `You are the lead model (${lead.model}) on a small team of AI models. Before your turn, every member worked the task in parallel and then reviewed each other.`,
    `Team roles: ${roster.map((r) => `${r.role} (${r.model})`).join(' · ')}.`,
    'Their full working contributions are summarized above as a condensed brief (one line per member).',
    "To read a member's complete text, call read_team with that contribution's id. Synthesize the discussion into your final answer — do not just restate the brief.",
  ];
  return lines.join('\n');
}

// ---------- condensed lead brief (port Hermes zero-context-cost pipeline) ----------
export interface TeamMemberBrief {
  model: string;
  role?: string;
  work?: string;
  review?: string;
}

function firstSentences(text: string, max = 220): string {
  const clean = (text ?? '').trim().replace(/\s+/g, ' ');
  if (!clean) return '';
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return (lastStop > 40 ? cut.slice(0, lastStop + 1) : cut).trim() + '…';
}

/** One condensed line per member (role + model + conclusion). The full text
 *  stays in the `team` Item; the lead pulls it via read_team only when needed. */
export function condensedBrief(members: TeamMemberBrief[]): string {
  if (!members.length) return '';
  const lines: string[] = ['### Team discussion (condensed)'];
  for (const m of members) {
    const role = m.role ? `${m.role}` : 'member';
    let line = `- ${role} · ${m.model}: ${firstSentences(m.work ?? '')}`;
    if (m.review) line += ` Review note: ${firstSentences(m.review, 140)}`;
    lines.push(line);
  }
  return lines.join('\n');
}
