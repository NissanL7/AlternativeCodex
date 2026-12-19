// Sessions store — chat history, items, usage/cost, persisted.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { Effect } from '../engine/permissions';
import type { Mode, ToolCall } from '../engine/types';
import { condensedBrief, type TeamMemberBrief } from '../engine/team';
import { useWorkspace } from './workspaceStore';

export type Item =
  | { kind: 'user'; id: string; text: string; at: number }
  | {
      kind: 'assistant';
      id: string;
      text: string;
      at: number;
      model: string;
      toolCalls?: ToolCall[];
      usage?: { p: number; c: number };
      cost?: number;
      streaming?: boolean;
    }
  | {
      kind: 'tool';
      id: string;
      callId: string;
      name: string;
      args: string;
      result?: string;
      status: 'running' | 'ok' | 'error' | 'denied';
      at: number;
      ms?: number;
    }
  | { kind: 'note'; id: string; text: string; at: number }
  | { kind: 'error'; id: string; text: string; at: number }
  | {
      kind: 'team';
      id: string;
      /** which model produced this contribution */
      model: string;
      /** 'work' = parallel first pass, 'review' = reading the others */
      phase: 'work' | 'review';
      text: string;
      at: number;
      /** the role this member played (Architect/Builder/Reviewer) */
      role?: string;
      usage?: { p: number; c: number };
      cost?: number;
    };

export interface Session {
  id: string;
  title: string;
  projectId: string;
  model: string;
  mode: Mode;
  items: Item[];
  usageP: number;
  usageC: number;
  cost: number;
  compactions: number;
  /** extra models that join this session as a team (lead = session.model).
   *  Each entry may be a model id string, or a config with its own provider. */
  team?: (string | import('../engine/team').TeamMemberConfig)[];
  /** how much tool access team members get: 'none' (v5 default) or 'role' (enforced grants) */
  teamTools?: 'none' | 'role';
  overrides: Record<string, Effect>;
  createdAt: number;
  updatedAt: number;
}

interface SessionsState {
  sessions: Record<string, Session>;
  order: string[];
  create(projectId: string, model: string, mode: Mode): string;
  remove(id: string): void;
  fork(id: string): string | undefined;
  patch(id: string, p: Partial<Session>): void;
  addItem(sessionId: string, item: Item): void;
  updateItem(sessionId: string, itemId: string, p: Partial<Item>): void;
  appendAssistantText(sessionId: string, itemId: string, chunk: string): void;
  setOverride(sessionId: string, tool: string, effect: Effect | null): void;
}

export function uid(prefix = 'i'): string {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export const useSessions = create<SessionsState>()(
  persist(
    (set) => ({
      sessions: {},
      order: [],

      create: (projectId, model, mode) => {
        const id = uid('s');
        const now = Date.now();
        set((s) => ({
          sessions: {
            ...s.sessions,
            [id]: {
              id,
              title: 'New session',
              projectId,
              model,
              mode,
              items: [],
              usageP: 0,
              usageC: 0,
              cost: 0,
              compactions: 0,
              overrides: {},
              teamTools: 'none',
              createdAt: now,
              updatedAt: now,
            },
          },
          order: [id, ...s.order],
        }));
        return id;
      },

      remove: (id) => {
        const victim = useSessions.getState().sessions[id];
        set((s) => {
          const sessions = { ...s.sessions };
          delete sessions[id];
          return { sessions, order: s.order.filter((x) => x !== id) };
        });
        // drop the session's private workspace when nothing references it anymore
        if (victim) {
          const wss = useWorkspace.getState();
          const stillUsed = Object.values(useSessions.getState().sessions).some(
            (x) => x.projectId === victim.projectId,
          );
          if (!stillUsed && victim.projectId !== 'p-default' && wss.projects[victim.projectId]) {
            wss.removeProject(victim.projectId);
          }
        }
      },

      fork: (id) => {
        const src = useSessions.getState().sessions[id];
        if (!src) return undefined;
        const nid = uid('s');
        const now = Date.now();
        // fork = separate storage too: clone the workspace project
        const wss = useWorkspace.getState();
        const proj = wss.projects[src.projectId];
        let pid = src.projectId;
        if (proj) {
          pid = wss.createProject(proj.name + ' (fork)');
          wss.updateWS(pid, JSON.parse(JSON.stringify(proj.ws)));
        }
        set((s) => ({
          sessions: {
            ...s.sessions,
            [nid]: {
              ...src,
              id: nid,
              title: src.title + ' (fork)',
              projectId: pid,
              items: JSON.parse(JSON.stringify(src.items)),
              overrides: { ...src.overrides },
              createdAt: now,
              updatedAt: now,
            },
          },
          order: [nid, ...s.order],
        }));
        return nid;
      },

      patch: (id, p) =>
        set((s) => {
          const cur = s.sessions[id];
          if (!cur) return s;
          return { sessions: { ...s.sessions, [id]: { ...cur, ...p, updatedAt: Date.now() } } };
        }),

      addItem: (sessionId, item) =>
        set((s) => {
          const cur = s.sessions[sessionId];
          if (!cur) return s;
          return {
            sessions: { ...s.sessions, [sessionId]: { ...cur, items: [...cur.items, item], updatedAt: Date.now() } },
          };
        }),

      updateItem: (sessionId, itemId, p) =>
        set((s) => {
          const cur = s.sessions[sessionId];
          if (!cur) return s;
          return {
            sessions: {
              ...s.sessions,
              [sessionId]: {
                ...cur,
                items: cur.items.map((it) => (it.id === itemId ? ({ ...it, ...p } as Item) : it)),
                updatedAt: Date.now(),
              },
            },
          };
        }),

      appendAssistantText: (sessionId, itemId, chunk) =>
        set((s) => {
          const cur = s.sessions[sessionId];
          if (!cur) return s;
          return {
            sessions: {
              ...s.sessions,
              [sessionId]: {
                ...cur,
                items: cur.items.map((it) =>
                  it.id === itemId && it.kind === 'assistant' ? { ...it, text: it.text + chunk } : it,
                ),
              },
            },
          };
        }),

      setOverride: (sessionId, tool, effect) =>
        set((s) => {
          const cur = s.sessions[sessionId];
          if (!cur) return s;
          const overrides = { ...cur.overrides };
          if (effect === null) delete overrides[tool];
          else overrides[tool] = effect;
          return { sessions: { ...s.sessions, [sessionId]: { ...cur, overrides } } };
        }),
    }),
    {
      name: 'pocketagent.sessions',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ((s: any) => {
        const { create, remove, fork, patch, addItem, updateItem, appendAssistantText, setOverride, ...rest } = s;
        return rest;
      }) as any,
    },
  ),
);

/**
 * Build the OpenRouter message list from display items.
 *
 * Repairs tool chains so a run that was stopped mid-tool-loop (or crashed)
 * can never poison future requests: every tool_call gets exactly one answer
 * (missing ones become a synthetic "interrupted" result) and orphan tool
 * messages with no preceding call are dropped. Providers reject transcripts
 * with unanswered tool_calls with a generic 400 forever.
 */
export function buildTranscript(
  items: Item[],
  opts?: { condensedTeam?: boolean },
): import('../engine/types').Msg[] {
  const raw: import('../engine/types').Msg[] = [];

  // Stage 5/6: when condensing, fold the whole team block into one per-member
  // brief (role + model + conclusion). Full text stays in the `team` Item and is
  // reachable via the lead's read_team tool. Members themselves still get the
  // full text (condensedTeam is only set on the lead's buildTranscript call).
  let briefMsg: import('../engine/types').Msg | null = null;
  if (opts?.condensedTeam) {
    const byModel = new Map<string, TeamMemberBrief>();
    for (const it of items) {
      if (it.kind !== 'team' || !it.text) continue;
      const g = byModel.get(it.model) ?? { model: it.model, role: it.role };
      if (it.phase === 'work') g.work = it.text;
      else g.review = it.text;
      byModel.set(it.model, g);
    }
    if (byModel.size) briefMsg = { role: 'assistant', content: condensedBrief([...byModel.values()]) };
  }
  let briefEmitted = false;

  for (const it of items) {
    if (it.kind === 'user') raw.push({ role: 'user', content: it.text });
    else if (it.kind === 'assistant') {
      const hasCalls = !!(it.toolCalls && it.toolCalls.length);
      // An empty assistant (a run that errored at step start) with no tool
      // calls is invalid as `content:null` — providers reject the whole
      // transcript with a generic 400. Drop it.
      if (!it.text && !hasCalls) continue;
      const msg: import('../engine/types').Msg = { role: 'assistant', content: it.text || null };
      if (hasCalls) msg.tool_calls = it.toolCalls;
      raw.push(msg);
    } else if (it.kind === 'tool') {
      raw.push({
        role: 'tool',
        tool_call_id: it.callId,
        name: it.name,
        content: it.result ?? JSON.stringify({ ok: false, error: 'not executed' }),
      });
    } else if (it.kind === 'team') {
      // multi-model discussion — visible in the transcript so every later
      // step (including the lead's final synthesis) sees the whole team talk
      if (!it.text) continue;
      if (opts?.condensedTeam) {
        // emit the single condensed brief once, at the first team item
        if (!briefEmitted) {
          if (briefMsg) raw.push(briefMsg);
          briefEmitted = true;
        }
        continue;
      }
      raw.push({
        role: 'assistant',
        content: `[team ${it.phase === 'work' ? 'working' : 'review'} · ${it.model}]\n${it.text}`,
      });
    }
    // notes/errors are display-only
  }

  // OpenRouter/OpenAI: a leading non-user message is invalid — trim first,
  // then repair tool chains over what remains.
  while (raw.length && raw[0].role !== 'user') raw.shift();

  const synthetic = (id: string, name: string): import('../engine/types').Msg => ({
    role: 'tool',
    tool_call_id: id,
    name: name || 'unknown',
    content: JSON.stringify({ ok: false, error: 'interrupted — no result was recorded for this call' }),
  });

  const out: import('../engine/types').Msg[] = [];
  let pending: { id: string; name: string }[] = [];
  const flushPending = () => {
    for (const p of pending) out.push(synthetic(p.id, p.name));
    pending = [];
  };

  for (const msg of raw) {
    if (msg.role === 'tool') {
      const idx = pending.findIndex((p) => p.id === msg.tool_call_id);
      if (idx === -1) continue; // orphan tool result — drop
      pending.splice(idx, 1);
      out.push(msg);
      continue;
    }
    // user / assistant arrives: anything still unanswered gets synthesized
    flushPending();
    if (msg.role === 'assistant' && msg.tool_calls?.length) {
      pending = msg.tool_calls.map((c) => ({ id: c.id, name: c.function?.name ?? '' }));
    }
    out.push(msg);
  }
  flushPending();
  return out;
}
