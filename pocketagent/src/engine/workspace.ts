// Virtual workspace: a project is a flat path->content map with
// git-like snapshots powering undo/redo (checkpoints).

export type FileMap = Record<string, string>;

export interface Snapshot {
  label: string;
  at: number;
  files: FileMap;
}

export interface WSData {
  files: FileMap;
  history: Snapshot[];
  future: Snapshot[];
}

const MAX_HISTORY = 40;

export function emptyWS(): WSData {
  return { files: {}, history: [], future: [] };
}

export function normalizePath(raw: string): string {
  let p = (raw || '').trim().replace(/\\/g, '/');
  p = p.replace(/^\.\//, '').replace(/^\/+/, '');
  const parts: string[] = [];
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      parts.pop(); // stay inside the workspace — never escape
      continue;
    }
    parts.push(seg);
  }
  return parts.join('/');
}

function snapshot(d: WSData, label: string): void {
  d.history.push({ label, at: Date.now(), files: { ...d.files } });
  if (d.history.length > MAX_HISTORY) d.history.shift();
  d.future = [];
}

export class Workspace {
  data: WSData;

  constructor(data?: Partial<WSData>) {
    this.data = { files: { ...(data?.files ?? {}) }, history: [...(data?.history ?? [])], future: [...(data?.future ?? [])] };
  }

  toJSON(): WSData {
    return { files: { ...this.data.files }, history: [...this.data.history], future: [...this.data.future] };
  }

  read(path: string): string | undefined {
    return this.data.files[normalizePath(path)];
  }

  exists(path: string): boolean {
    return normalizePath(path) in this.data.files;
  }

  write(path: string, content: string, label?: string): void {
    const p = normalizePath(path);
    if (!p) throw new Error('Invalid empty path');
    if (this.data.files[p] !== content) {
      snapshot(this.data, label ?? `write ${p}`);
      this.data.files[p] = content;
    }
  }

  edit(path: string, oldText: string, newText: string, replaceAll = false): void {
    const p = normalizePath(path);
    const cur = this.data.files[p];
    if (cur === undefined) throw new Error(`File not found: ${p}`);
    if (!oldText) throw new Error('old_text is required');
    const count = cur.split(oldText).length - 1;
    if (count === 0) throw new Error(`old_text not found in ${p}`);
    if (count > 1 && !replaceAll) {
      throw new Error(`old_text matches ${count} places in ${p} — add more context or set replace_all`);
    }
    snapshot(this.data, `edit ${p}`);
    this.data.files[p] = replaceAll ? cur.split(oldText).join(newText) : cur.replace(oldText, newText);
  }

  remove(path: string): void {
    const p = normalizePath(path);
    if (!(p in this.data.files)) throw new Error(`File not found: ${p}`);
    snapshot(this.data, `delete ${p}`);
    delete this.data.files[p];
  }

  list(prefix = ''): { path: string; type: 'file' | 'dir'; size: number }[] {
    const pre = normalizePath(prefix);
    const dirs = new Set<string>();
    const out: { path: string; type: 'file' | 'dir'; size: number }[] = [];
    for (const [p, content] of Object.entries(this.data.files)) {
      if (pre && !(p === pre || p.startsWith(pre + '/'))) continue;
      const rest = pre ? p.slice(pre.length + 1) : p;
      const slash = rest.indexOf('/');
      if (slash === -1) {
        out.push({ path: p, type: 'file', size: content.length });
      } else {
        const dir = (pre ? pre + '/' : '') + rest.slice(0, slash);
        if (!dirs.has(dir)) {
          dirs.add(dir);
          out.push({ path: dir, type: 'dir', size: 0 });
        }
      }
    }
    out.sort((a, b) => (a.type === b.type ? a.path.localeCompare(b.path) : a.type === 'dir' ? -1 : 1));
    return out;
  }

  grep(pattern: string, prefix = '', caseSensitive = false, max = 200): { path: string; line: number; text: string }[] {
    const re = new RegExp(pattern, caseSensitive ? 'g' : 'gi');
    const pre = normalizePath(prefix);
    const out: { path: string; line: number; text: string }[] = [];
    for (const [p, content] of Object.entries(this.data.files)) {
      if (pre && !(p === pre || p.startsWith(pre + '/'))) continue;
      const lines = content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (re.test(lines[i])) {
          out.push({ path: p, line: i + 1, text: lines[i].slice(0, 300) });
          re.lastIndex = 0;
          if (out.length >= max) return out;
        }
      }
    }
    return out;
  }

  glob(pattern: string): string[] {
    const pre = pattern.startsWith('**') ? '' : pattern.split('*')[0].split('/')[0];
    const re = globToRegExp(pattern);
    return Object.keys(this.data.files)
      .filter((p) => (pre && !p.startsWith(pre) ? false : re.test(p)))
      .sort()
      .slice(0, 500);
  }

  undo(): Snapshot | null {
    const snap = this.data.history.pop();
    if (!snap) return null;
    this.data.future.push({ label: snap.label, at: Date.now(), files: { ...this.data.files } });
    this.data.files = { ...snap.files };
    return snap;
  }

  redo(): Snapshot | null {
    const snap = this.data.future.pop();
    if (!snap) return null;
    this.data.history.push({ label: snap.label, at: Date.now(), files: { ...this.data.files } });
    this.data.files = { ...snap.files };
    return snap;
  }

  /** Most recent snapshot that has different content for this path (for diff view). */
  previousVersion(path: string): { content: string; label: string; at: number } | null {
    const p = normalizePath(path);
    const cur = this.data.files[p];
    for (let i = this.data.history.length - 1; i >= 0; i--) {
      const snap = this.data.history[i];
      const prev = snap.files[p];
      if (prev !== cur) return { content: prev ?? '', label: snap.label, at: snap.at };
    }
    return null;
  }
}

function globToRegExp(pattern: string): RegExp {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*') {
      if (pattern[i + 1] === '*') {
        re += '.*';
        i++;
        if (pattern[i + 1] === '/') i++;
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if ('\\^$.|+()[]{}'.includes(c)) re += '\\' + c;
    else re += c;
  }
  return new RegExp('^' + re + '$');
}

// ---------- line diff (LCS) for the diff viewer ----------

export interface DiffLine {
  type: 'same' | 'add' | 'del';
  text: string;
}

export function lineDiff(a: string, b: string, maxLines = 4000): DiffLine[] {
  const A = a.split('\n');
  const B = b.split('\n');
  if (A.length > maxLines || B.length > maxLines) {
    return [
      { type: 'del', text: `— file too large to diff inline (${A.length} lines)` },
      { type: 'add', text: `+ ${B.length} lines — view content instead` },
    ];
  }
  const n = A.length;
  const m = B.length;
  // LCS table
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) {
      out.push({ type: 'same', text: A[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: 'del', text: A[i] });
      i++;
    } else {
      out.push({ type: 'add', text: B[j] });
      j++;
    }
  }
  while (i < n) out.push({ type: 'del', text: A[i++] });
  while (j < m) out.push({ type: 'add', text: B[j++] });
  return out;
}

export const DEFAULT_AGENTS_MD = `# AGENTS.md

Project instructions for PocketAgent. This file is injected into every
session's system prompt — keep it short and concrete.

## Build & test
- This is a virtual mobile workspace: there is no shell. Use run_js to
  execute JavaScript and verify logic.
- Prefer edit_file over write_file when a file already exists.

## Conventions
- Plain text / Markdown / JSON / source files only.
- Keep new files under 100 KB.
`;
