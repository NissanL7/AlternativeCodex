// Theme — dark / light palettes (GitHub-ish, mobile contrast)

import { useSettings } from '../store/settings';

export interface Palette {
  name: 'dark' | 'light';
  bg: string;
  bg2: string;
  card: string;
  border: string;
  text: string;
  sub: string;
  accent: string;
  accentText: string;
  green: string;
  red: string;
  yellow: string;
  purple: string;
  bubbleUser: string;
  code: string;
}

export const dark: Palette = {
  name: 'dark',
  bg: '#0d1117',
  bg2: '#010409',
  card: '#161b22',
  border: '#30363d',
  text: '#e6edf3',
  sub: '#8b949e',
  accent: '#2f81f7',
  accentText: '#ffffff',
  green: '#3fb950',
  red: '#f85149',
  yellow: '#d29922',
  purple: '#a371f7',
  bubbleUser: '#1f6feb',
  code: '#0d1117',
};

export const light: Palette = {
  name: 'light',
  bg: '#ffffff',
  bg2: '#f6f8fa',
  card: '#f6f8fa',
  border: '#d0d7de',
  text: '#1f2328',
  sub: '#656d76',
  accent: '#0969da',
  accentText: '#ffffff',
  green: '#1a7f37',
  red: '#cf222e',
  yellow: '#9a6700',
  purple: '#8250df',
  bubbleUser: '#0969da',
  code: '#f6f8fa',
};

export function usePalette(): Palette {
  const theme = useSettings((s) => s.theme);
  return theme === 'light' ? light : dark;
}

export const mono = 'Menlo, Monaco, "Courier New", monospace';
export const radius = 12;
export const gap = 12;
