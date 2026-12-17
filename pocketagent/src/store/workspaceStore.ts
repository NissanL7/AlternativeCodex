// Workspace store — projects (name → WSData), persisted.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { DEFAULT_AGENTS_MD, emptyWS, normalizePath, type WSData } from '../engine/workspace';

export interface Project {
  id: string;
  name: string;
  ws: WSData;
  createdAt: number;
}

interface WorkspaceState {
  projects: Record<string, Project>;
  activeId: string;
  createProject(name: string): string;
  removeProject(id: string): void;
  renameProject(id: string, name: string): void;
  setActive(id: string): void;
  updateWS(id: string, ws: WSData): void;
  ensureAgentsMd(id: string): void;
}

function newId(): string {
  return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function seedWS(): WSData {
  const ws = emptyWS();
  ws.files['AGENTS.md'] = DEFAULT_AGENTS_MD;
  ws.files['README.md'] = `# my-project\n\nCreated in PocketAgent — a standalone mobile coding agent.\n`;
  ws.files['src/index.js'] = `// Try asking the agent: "write a fibonacci function in src/index.js and verify it with run_js"\nexport function fib(n) {\n  if (n < 2) return n;\n  return fib(n - 1) + fib(n - 2);\n}\n`;
  return ws;
}

export const useWorkspace = create<WorkspaceState>()(
  persist(
    (set, get) => ({
      projects: (() => {
        const id = 'p-default';
        return { [id]: { id, name: 'my-project', ws: seedWS(), createdAt: Date.now() } };
      })(),
      activeId: 'p-default',

      createProject: (name) => {
        const id = newId();
        set((s) => ({
          projects: { ...s.projects, [id]: { id, name: name.trim() || 'project', ws: seedWS(), createdAt: Date.now() } },
          activeId: id,
        }));
        return id;
      },
      removeProject: (id) =>
        set((s) => {
          if (Object.keys(s.projects).length <= 1) return s; // keep at least one
          const projects = { ...s.projects };
          delete projects[id];
          const activeId = s.activeId === id ? Object.keys(projects)[0] : s.activeId;
          return { projects, activeId };
        }),
      renameProject: (id, name) =>
        set((s) => (s.projects[id] ? { projects: { ...s.projects, [id]: { ...s.projects[id], name } } } : s)),
      setActive: (id) => set({ activeId: id }),
      updateWS: (id, ws) =>
        set((s) => (s.projects[id] ? { projects: { ...s.projects, [id]: { ...s.projects[id], ws } } } : s)),
      ensureAgentsMd: (id) => {
        const p = get().projects[id];
        if (p && !('AGENTS.md' in p.ws.files)) {
          p.ws.files['AGENTS.md'] = DEFAULT_AGENTS_MD;
          get().updateWS(id, { ...p.ws, files: { ...p.ws.files } });
        }
      },
    }),
    {
      name: 'pocketagent.workspace',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ((s: any) => {
        const { createProject, removeProject, renameProject, setActive, updateWS, ensureAgentsMd, ...rest } = s;
        return rest;
      }) as any,
    },
  ),
);

export function activeProject(s: WorkspaceState): Project {
  return s.projects[s.activeId] ?? Object.values(s.projects)[0];
}

export { normalizePath };
