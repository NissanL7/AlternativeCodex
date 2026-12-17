// Sessions store — chat history, items, usage/cost, persisted.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { Effect } from '../engine/permissions';
import type { Mode, ToolCall } from '../engine/types';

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
  | { kind: 'error'; id: string; text: string; at: number };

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
              createdAt: now,
              updatedAt: now,
            },
          },
          order: [id, ...s.order],
        }));
        return id;
      },

      remove: (id) =>
        set((s) => {
          const sessions = { ...s.sessions };
          delete sessions[id];
          return { sessions, order: s.order.filter((x) => x !== id) };
        }),

      fork: (id) => {
        const src = useSessions.getState().sessions[id];
        if (!src) return undefined;
        const nid = uid('s');
        const now = Date.now();
        set((s) => ({
          sessions: {
            ...s.sessions,
            [nid]: {
              ...src,
              id: nid,
              title: src.title + ' (fork)',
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

/** Build the OpenRouter message list from display items. */
export function buildTranscript(items: Item[]): import('../engine/types').Msg[] {
  const out: import('../engine/types').Msg[] = [];
  for (const it of items) {
    if (it.kind === 'user') out.push({ role: 'user', content: it.text });
    else if (it.kind === 'assistant') {
      const msg: import('../engine/types').Msg = { role: 'assistant', content: it.text || null };
      if (it.toolCalls && it.toolCalls.length) msg.tool_calls = it.toolCalls;
      out.push(msg);
    } else if (it.kind === 'tool') {
      out.push({
        role: 'tool',
        tool_call_id: it.callId,
        name: it.name,
        content: it.result ?? JSON.stringify({ ok: false, error: 'not executed' }),
      });
    }
    // notes/errors are display-only
  }
  // OpenRouter/OpenAI: trailing tool messages without a final assistant are fine,
  // but a leading non-user message is not — ensure first is user/system.
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}
