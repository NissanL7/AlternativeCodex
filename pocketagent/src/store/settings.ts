// Settings store — persisted (API key, defaults, theme).

import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { McpServerConfig } from '../engine/mcp';
import { DEFAULT_BASE_URL } from '../engine/orouter';
import type { Effect } from '../engine/permissions';
import type { Mode } from '../engine/types';

export type ThemeName = 'dark' | 'light';

interface SettingsState {
  apiKey: string;
  baseUrl: string;
  defaultModel: string;
  defaultMode: Mode;
  autoCompact: boolean;
  compactThreshold: number; // tokens
  nativeWebSearch: boolean;
  theme: ThemeName;
  attributionTitle: string;
  keyValidated: boolean;
  keyLabel?: string;
  keyUsage?: number;
  keyLimit?: number | null;
  permissionDefaults: Record<string, Effect>;
  mcpServers: McpServerConfig[];
  /** Public client id of the OAuth App used for GitHub device-flow sign-in (not a token). */
  githubClientId: string;
  onboarded: boolean;

  set(p: Partial<SettingsState>): void;
  reset(): void;
}

const defaults: Omit<SettingsState, 'set' | 'reset'> = {
  apiKey: '',
  baseUrl: DEFAULT_BASE_URL,
  defaultModel: 'openai/gpt-4o-mini',
  defaultMode: 'build',
  autoCompact: true,
  compactThreshold: 24000,
  nativeWebSearch: false,
  theme: 'dark',
  attributionTitle: 'alter Codex',
  keyValidated: false,
  permissionDefaults: {},
  mcpServers: [],
  githubClientId: '',
  onboarded: false,
};

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      ...defaults,
      set: (p) => set(p),
      reset: () => set({ ...defaults }),
    }),
    {
      name: 'pocketagent.settings',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => {
        const { set, reset, ...rest } = s;
        return rest;
      },
    },
  ),
);
