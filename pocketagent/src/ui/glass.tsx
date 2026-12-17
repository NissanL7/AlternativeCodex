// Liquid Glass primitives — Glass panels (blur + specular border + float shadow),
// glow backdrop, gradient button, icons (Ionicons only — no emoji anywhere).

import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { R, floatShadow, usePalette, type Palette } from './theme';

export type IconName = keyof typeof Ionicons.glyphMap;

export function Icon({
  name,
  size = 18,
  color,
  style,
}: {
  name: IconName;
  size?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const p = usePalette();
  return <Ionicons name={name} size={size} color={color ?? p.text} style={style as any} />;
}

/**
 * Glass panel. Outer view carries the float shadow (so it isn't clipped),
 * inner view clips + tints + blurs. Children flow normally on top.
 */
export function Glass({
  children,
  style,
  contentStyle,
  radius = R.lg,
  strong = false,
  intensity,
  glow = false,
}: {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  radius?: number;
  /** stronger tint for headers/sheets */
  strong?: boolean;
  /** blur intensity override (0 disables blur) */
  intensity?: number;
  /** apply float shadow */
  glow?: boolean;
}) {
  const p = usePalette();
  const blurIntensity = intensity ?? (strong ? 45 : 28);
  const tint: 'dark' | 'light' = p.name === 'dark' ? 'dark' : 'light';
  return (
    <View style={[glow && floatShadow(p), { borderRadius: radius }, style]}>
      <View
        style={[
          styles.clip,
          {
            borderRadius: radius,
            backgroundColor: strong ? p.glassTintStrong : p.glassTint,
            borderColor: p.glassBorder,
            borderWidth: StyleSheet.hairlineWidth,
          },
          glow && { borderColor: p.glassBorderStrong, borderWidth: 1 },
        ]}
      >
        {blurIntensity > 0 && (
          <BlurView
            intensity={blurIntensity}
            tint={tint}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
        )}
        {/* specular top edge */}
        <View
          pointerEvents="none"
          style={[styles.specular, { borderTopColor: 'rgba(255,255,255,0.28)' }]}
        />
        <View style={contentStyle}>{children}</View>
      </View>
    </View>
  );
}

/** Primary gradient button (send, FAB, create). */
export function GradientButton({
  children,
  onPress,
  size = 48,
  disabled,
  danger,
  style,
}: {
  children: React.ReactNode;
  onPress?: () => void;
  size?: number;
  disabled?: boolean;
  danger?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const p = usePalette();
  const colors: [string, string] = danger ? [p.red, '#ff8e53'] : [p.gradA, p.gradB];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        floatShadow(p),
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          opacity: disabled ? 0.4 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      <LinearGradient
        colors={colors}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ width: '100%', height: '100%', borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }}
      >
        {children}
      </LinearGradient>
    </Pressable>
  );
}

/** Small glass pill (header controls, chips, badges). */
export function Pill({
  children,
  onPress,
  active,
  tone = 'neutral',
  style,
}: {
  children: React.ReactNode;
  onPress?: () => void;
  active?: boolean;
  tone?: 'neutral' | 'accent' | 'danger' | 'ok' | 'warn';
  style?: StyleProp<ViewStyle>;
}) {
  const p = usePalette();
  const tones: Record<string, { fg: string; bg: string; bd: string }> = {
    neutral: { fg: p.sub, bg: 'transparent', bd: p.glassBorder },
    accent: { fg: p.accent, bg: p.accentSoft, bd: p.accent },
    danger: { fg: p.red, bg: 'rgba(255,107,107,0.12)', bd: p.red },
    ok: { fg: p.green, bg: 'rgba(61,220,151,0.12)', bd: p.green },
    warn: { fg: p.yellow, bg: 'rgba(255,200,87,0.12)', bd: p.yellow },
  };
  const t = tones[active ? 'accent' : tone];
  const Wrapper: any = onPress ? Pressable : View;
  return (
    <Wrapper
      onPress={onPress}
      style={[
        styles.pill,
        { backgroundColor: t.bg, borderColor: t.bd, borderWidth: StyleSheet.hairlineWidth },
        style,
      ]}
    >
      <Text style={{ color: t.fg, fontSize: 11.5, fontWeight: '600' }} numberOfLines={1}>
        {children}
      </Text>
    </Wrapper>
  );
}

/** Uppercase micro section label. */
export function SectionLabel({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const p = usePalette();
  return (
    <Text
      style={[
        {
          color: p.faint,
          fontSize: 11,
          fontWeight: '700',
          letterSpacing: 1.2,
          textTransform: 'uppercase',
          marginBottom: 8,
          marginTop: 4,
        },
        style as any,
      ]}
    >
      {children}
    </Text>
  );
}

/** Icon-only glass circle button. */
export function IconButton({
  name,
  onPress,
  size = 36,
  iconSize = 18,
  tone = 'neutral',
  disabled,
}: {
  name: IconName;
  onPress?: () => void;
  size?: number;
  iconSize?: number;
  tone?: 'neutral' | 'accent' | 'danger';
  disabled?: boolean;
}) {
  const p = usePalette();
  const color = tone === 'accent' ? p.accent : tone === 'danger' ? p.red : p.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.iconBtn,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: p.glassTint,
          borderColor: p.glassBorder,
          opacity: disabled ? 0.35 : pressed ? 0.7 : 1,
        },
      ]}
    >
      <Ionicons name={name} size={iconSize} color={color} />
    </Pressable>
  );
}

/**
 * App backdrop: deep base + three soft glow blobs, frosted by a blur layer.
 * Content renders above this.
 */
export function GlowBackdrop() {
  const p = usePalette();
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: p.bg }} />
      <View style={[styles.blob, { backgroundColor: p.glow1, top: -110, left: -90 }]} />
      <View style={[styles.blob, { backgroundColor: p.glow2, top: 180, right: -130 }]} />
      <View style={[styles.blob, { backgroundColor: p.glow3, bottom: -60, left: 40 }]} />
      <BlurView intensity={55} tint={p.name === 'dark' ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
    </View>
  );
}

export function TextTone({ children, tone, style }: { children: React.ReactNode; tone: 'sub' | 'faint' | 'accent' | 'green' | 'red' | 'yellow'; style?: any }) {
  const p = usePalette();
  const color = p[tone];
  return <Text style={[{ color, fontSize: 13 }, style]}>{children}</Text>;
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  specular: { position: 'absolute', top: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth * 2, borderTopWidth: 1, zIndex: 5 },
  pill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: R.pill, flexDirection: 'row', alignItems: 'center', gap: 5 },
  iconBtn: { alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  blob: { position: 'absolute', width: 340, height: 340, borderRadius: 170, opacity: 0.55 },
});

export { LinearGradient };
