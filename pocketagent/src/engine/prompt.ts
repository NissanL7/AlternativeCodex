// System prompt builder — mode, AGENTS.md project instructions, skill catalog.

import type { Mode } from './types';
import { MODE_HINT } from './types';
import type { Skill } from './skills';

export function buildSystemPrompt(opts: {
  mode: Mode;
  projectName: string;
  agentsMd?: string;
  skills: Skill[];
  modelId: string;
  hasShell: false;
}): string {
  const lines: string[] = [];
  lines.push(
    'You are PocketAgent, a coding agent running inside a mobile app. You work directly on a virtual in-app workspace (a flat file map) — there is no operating system shell, no git, and no internet browser.',
  );
  lines.push('');
  lines.push(`Project: "${opts.projectName}"`);
  lines.push(`Mode: ${opts.mode.toUpperCase()} — ${MODE_HINT[opts.mode]}`);
  lines.push(`Model: ${opts.modelId}`);
  lines.push('');
  lines.push('## Workspace rules');
  pathsRules(lines);
  lines.push('');
  if (opts.agentsMd && opts.agentsMd.trim()) {
    lines.push('## Project instructions (AGENTS.md)');
    lines.push(opts.agentsMd.trim().slice(0, 8000));
    lines.push('');
  }
  lines.push('## How to work');
  lines.push('- Explore first: list_files / grep / glob before editing files you have not read.');
  lines.push('- Prefer edit_file (exact old_text → new_text) over write_file for existing files.');
  lines.push('- Keep responses short and mobile-friendly: short paragraphs, no giant code dumps unless asked.');
  lines.push('- When logic must be verified, use run_js (JavaScript) — it is the only execution environment.');
  lines.push('- For research, use web_fetch (fetches a URL as markdown text) or web_search if enabled.');
  lines.push('- Delegate multi-step read/analysis work to the task subagent to keep the main context small.');
  lines.push('- If you are in plan mode, only analyze: present a numbered plan, do not attempt edits (they will be denied).');
  lines.push('');
  if (opts.skills.length) {
    lines.push('## Skills');
    lines.push('Call load_skill {id} to load full instructions before doing a matching task:');
    for (const s of opts.skills) lines.push(`- ${s.id}: ${s.description}`);
    lines.push('');
  }
  lines.push(
    'End each turn with either a tool call or a concise final answer. Tool results come back as tool messages — act on them, do not restate them.',
  );
  return lines.join('\n');
}

function pathsRules(lines: string[]): void {
  lines.push(
    '- Paths are workspace-relative, e.g. "src/app.ts", "README.md". ".." is stripped; the workspace root is the project root.',
  );
  lines.push('- Files persist across sessions; keep them small and self-describing.');
}
