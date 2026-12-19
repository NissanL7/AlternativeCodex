// Multi-model team ("grok bot") — pure prompt/roster helpers.
// Orchestration lives in store/runner (needs the agent loop + stores).

export type TeamRole = 'Architect' | 'Builder' | 'Reviewer';

export const TEAM_ROLES: TeamRole[] = ['Architect', 'Builder', 'Reviewer'];

const DUTY: Record<TeamRole, string> = {
  Architect:
    'design the approach: what to build, the structure, the key decisions and the order of steps',
  Builder:
    'produce the concrete working output exactly as it should be (code, text, commands) — complete and copy-paste ready',
  Reviewer:
    'find flaws, risks, missing edge cases and concrete improvements in what the others proposed',
};

/** Roster for a session: lead model first, then the extra team members (max 3). */
export function teamRoster(lead: string, members: string[] | undefined): string[] {
  const out = [lead];
  for (const m of members ?? []) {
    if (m && m !== lead && !out.includes(m)) out.push(m);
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
