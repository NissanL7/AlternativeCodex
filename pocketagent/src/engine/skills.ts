// Skills — SKILL.md style reusable instructions (Codex/OpenCode/Pi standard).
// Built-ins ship with the app; project skills are files in the workspace.

import type { FileMap } from './workspace';

export interface Skill {
  id: string;
  name: string;
  description: string;
  body: string;
  source: 'builtin' | 'project';
  path?: string;
}

export const BUILTIN_SKILLS: Skill[] = [
  {
    id: 'code-review',
    name: 'Code review',
    description: 'Review changed or specified files for bugs, security issues and style problems; output prioritized findings.',
    source: 'builtin',
    body: `# Code review

1. Identify the scope: files named by the user, or the most recently modified workspace files (check diff context if available).
2. Read each file fully. Look for: logic errors, off-by-one, null/undefined handling, injection or unsafe eval, resource leaks, dead code, naming inconsistency.
3. For each finding output:
   - severity (high/med/low)
   - file:line
   - what is wrong and why it matters
   - a concrete fix (small patch as edit_file arguments when possible)
4. End with a one-line verdict: ship / fix-first / needs-rewrite.`,
  },
  {
    id: 'debug',
    name: 'Debug helper',
    description: 'Systematic debugging: reproduce, hypothesize, instrument with run_js, isolate root cause, fix, verify.',
    source: 'builtin',
    body: `# Debugging protocol

1. Restate the symptom precisely (expected vs actual).
2. List the 3 most likely causes ranked by probability.
3. Reproduce or observe: use run_js to execute a minimal snippet that demonstrates the behavior, or grep for suspicious patterns.
4. Read the suspect code path in full before proposing a fix.
5. Apply the smallest fix with edit_file.
6. Verify: re-run the reproduction with run_js and show the output.
Never guess a fix without evidence from step 3-4.`,
  },
  {
    id: 'refactor',
    name: 'Safe refactor',
    description: 'Plan-then-execute refactors with small verifiable steps and no behavior change.',
    source: 'builtin',
    body: `# Refactor

1. State the goal and the constraint ("no behavior change").
2. Produce an ordered list of mechanical steps, each small enough to review in one screen.
3. Execute steps one file at a time with edit_file (never whole-file rewrites unless the file is < 100 lines).
4. After each step, grep for the old symbol to catch stragglers.
5. Finish with a summary of touched files and a run_js smoke test if JS code was involved.`,
  },
  {
    id: 'summarize',
    name: 'Summarize for mobile',
    description: 'Turn long content (docs, logs, code) into a tight mobile-readable brief.',
    source: 'builtin',
    body: `# Summarize

Produce a brief optimized for reading on a phone:
- Lead with the answer/conclusion in one sentence.
- Then at most 5 bullets of supporting facts.
- Numbers and names preserved exactly; prose compressed.
- No preamble, no "Here is a summary". Max ~150 words unless asked.`,
  },
];

function parseFrontmatter(raw: string): { meta: Record<string, string>; body: string } {
  const meta: Record<string, string> = {};
  let body = raw;
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (m) {
    for (const line of m[1].split('\n')) {
      const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
      if (kv) meta[kv[1].toLowerCase()] = kv[2].trim();
    }
    body = raw.slice(m[0].length);
  }
  return { meta, body };
}

/** Discover project skills: skills/<id>/SKILL.md and .agents/skills/<id>/SKILL.md */
export function projectSkills(files: FileMap): Skill[] {
  const out: Skill[] = [];
  const re = /^(?:\.agents\/)?skills\/([^/]+)\/SKILL\.md$/i;
  for (const [path, raw] of Object.entries(files)) {
    const m = path.match(re);
    if (!m) continue;
    const { meta, body } = parseFrontmatter(raw);
    out.push({
      id: m[1].toLowerCase(),
      name: meta.name ?? m[1],
      description: meta.description ?? body.split('\n').find((l) => l.trim())?.slice(0, 160) ?? '',
      body,
      source: 'project',
      path,
    });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

export function allSkills(files: FileMap): Skill[] {
  const proj = projectSkills(files);
  const byId = new Map<string, Skill>();
  for (const s of BUILTIN_SKILLS) byId.set(s.id, s);
  for (const s of proj) byId.set(s.id, s); // project overrides builtin
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export function findSkill(files: FileMap, id: string): Skill | undefined {
  return allSkills(files).find((s) => s.id === id.toLowerCase());
}
