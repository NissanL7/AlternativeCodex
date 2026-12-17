// PocketAgent v2 — Liquid Glass design tokens.
// Deep backdrop + translucent glass surfaces + single vivid accent.

import { Platform, StatusBar } from 'react-native';
import { useSettings } from '../store/settings';

/** Safe top padding below the status bar / notch — shared by all screen headers. */
export const PAD_TOP = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) + 14 : 54;

export interface Palette {
  name: 'dark' | 'light';
  /** base backdrop behind the glows */
  bg: string;
  bgDeep: string;
  /** glass surfaces */
  glassTint: string; // translucent fill
  glassTintStrong: string; // slightly more opaque (headers, sheets)
  glassBorder: string; // 1px specular edge
  glassBorderStrong: string;
  /** content */
  text: string;
  sub: string;
  faint: string;
  /** accent */
  accent: string;
  accentSoft: string; // rgba fill for selected states
  accentText: string;
  gradA: string; // gradient start (primary buttons)
  gradB: string; // gradient end
  /** semantic */
  green: string;
  red: string;
  yellow: string;
  purple: string;
  cyan: string;
  /** glow blobs */
  glow1: string;
  glow2: string;
  glow3: string;
  /** misc */
  code: string;
  tabActive: string;
}

export const dark: Palette = {
  name: 'dark',
  bg: '#070b14',
  bgDeep: '#04070e',
  glassTint: 'rgba(255,255,255,0.055)',
  glassTintStrong: 'rgba(18,24,38,0.72)',
  glassBorder: 'rgba(255,255,255,0.12)',
  glassBorderStrong: 'rgba(255,255,255,0.2)',
  text: '#eef2f8',
  sub: '#93a0b4',
  faint: '#5d6a7e',
  accent: '#4f8cff',
  accentSoft: 'rgba(79,140,255,0.16)',
  accentText: '#ffffff',
  gradA: '#4f8cff',
  gradB: '#38c8ff',
  green: '#3ddc97',
  red: '#ff6b6b',
  yellow: '#ffc857',
  purple: '#b48cff',
  cyan: '#38c8ff',
  glow1: 'rgba(79,140,255,0.42)',
  glow2: 'rgba(180,140,255,0.32)',
  glow3: 'rgba(56,200,255,0.25)',
  code: '#0b1120',
  tabActive: 'rgba(79,140,255,0.18)',
};

export const light: Palette = {
  name: 'light',
  bg: '#eef2f8',
  bgDeep: '#e4eaf3',
  glassTint: 'rgba(255,255,255,0.62)',
  glassTintStrong: 'rgba(255,255,255,0.82)',
  glassBorder: 'rgba(255,255,255,0.9)',
  glassBorderStrong: 'rgba(255,255,255,1)',
  text: '#101725',
  sub: '#5a6779',
  faint: '#8b97a8',
  accent: '#2f6fe4',
  accentSoft: 'rgba(47,111,228,0.12)',
  accentText: '#ffffff',
  gradA: '#2f6fe4',
  gradB: '#1fa9e0',
  green: '#18a86c',
  red: '#e5484d',
  yellow: '#c98a00',
  purple: '#7c4dff',
  cyan: '#1fa9e0',
  glow1: 'rgba(47,111,228,0.25)',
  glow2: 'rgba(124,77,255,0.18)',
  glow3: 'rgba(31,169,224,0.18)',
  code: '#f2f5fa',
  tabActive: 'rgba(47,111,228,0.14)',
};

export function usePalette(): Palette {
  const theme = useSettings((s) => s.theme);
  return theme === 'light' ? light : dark;
}

export const mono = 'Menlo, Monaco, "Courier New", monospace';

/** Radii */
export const R = { xl: 24, lg: 20, md: 16, sm: 12, pill: 999 };

/** Float shadow (for glass panels) */
export function floatShadow(p: Palette) {
  return {
    shadowColor: '#000',
    shadowOpacity: p.name === 'dark' ? 0.35 : 0.12,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  } as const;
}
