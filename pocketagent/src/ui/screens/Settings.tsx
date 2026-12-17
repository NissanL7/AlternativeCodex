// Settings — API key, defaults, permissions, theme, data.

import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { Effect } from '../../engine/permissions';
import { MODES, MODE_LABEL, type Mode } from '../../engine/types';
import { validateKey } from '../../store/runner';
import { useSettings } from '../../store/settings';
import { useSessions } from '../../store/sessions';
import { useWorkspace } from '../../store/workspaceStore';
import { radius, usePalette } from '../theme';

const GATED_TOOLS: { id: string; label: string }[] = [
  { id: 'write_file', label: 'write_file' },
  { id: 'edit_file', label: 'edit_file' },
  { id: 'delete_file', label: 'delete_file' },
  { id: 'run_js', label: 'run_js' },
  { id: 'web_fetch', label: 'web_fetch' },
  { id: 'task', label: 'task (subagent)' },
];

export default function SettingsScreen({ onOpenModels }: { onOpenModels(): void }) {
  const p = usePalette();
  const s = useSettings();
  const [keyVisible, setKeyVisible] = useState(false);
  const [testMsg, setTestMsg] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  const runTest = async () => {
    setTesting(true);
    setTestMsg(null);
    const res = await validateKey();
    setTestMsg((res.ok ? '✅ ' : '❌ ') + res.message);
    setTesting(false);
  };

  const cycleDefault = (t: string, cur: Effect): Effect => {
    const order: Effect[] = ['ask', 'allow', 'deny'];
    const next = order[(order.indexOf(cur) + 1) % order.length];
    s.set({ permissionDefaults: { ...s.permissionDefaults, [t]: next } });
    return next;
  };

  const exportData = () => {
    const ws = useWorkspace.getState();
    const sessions = useSessions.getState();
    const blob = JSON.stringify({ projects: ws.projects, sessions: sessions.sessions }, null, 1);
    // On web, trigger a download; on native, show it in a modal-ish alert (truncated)
    try {
      const anyGlobal = globalThis as any;
      if (typeof document !== 'undefined') {
        const el = document.createElement('a');
        el.href = URL.createObjectURL(new Blob([blob], { type: 'application/json' }));
        el.download = 'pocketagent-backup.json';
        el.click();
        setTestMsg('⬇️ Exported pocketagent-backup.json');
        return;
      }
      void anyGlobal;
      setTestMsg(`Export size: ${blob.length} chars (web download unavailable here)`);
    } catch (e: any) {
      setTestMsg('Export failed: ' + (e?.message ?? e));
    }
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: p.bg }} contentContainerStyle={{ padding: 16, paddingBottom: 120 }}>
      <Section title="OpenRouter" p={p}>
        <Text style={[styles.label, { color: p.sub }]}>API key</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput
            value={s.apiKey}
            onChangeText={(v) => s.set({ apiKey: v.trim(), keyValidated: false })}
            placeholder="sk-or-v1-…"
            placeholderTextColor={p.sub}
            secureTextEntry={!keyVisible}
            autoCapitalize="none"
            autoCorrect={false}
            style={[styles.input, { backgroundColor: p.card, borderColor: p.border, color: p.text, flex: 1 }]}
          />
          <Pressable onPress={() => setKeyVisible(!keyVisible)} style={[styles.smallBtn, { borderColor: p.border }]}>
            <Text style={{ color: p.sub, fontSize: 12 }}>{keyVisible ? 'hide' : 'show'}</Text>
          </Pressable>
        </View>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
          <Pressable onPress={runTest} style={[styles.btn, { backgroundColor: p.accent }]}>
            <Text style={{ color: p.accentText, fontWeight: '600', fontSize: 13 }}>
              {testing ? 'Testing…' : 'Validate key'}
            </Text>
          </Pressable>
          <Pressable onPress={() => setKeyVisible(!keyVisible)} style={[styles.btn, { backgroundColor: p.bg2, borderColor: p.border, borderWidth: 1 }]}>
            <Text style={{ color: p.text, fontSize: 13 }}>Get a key ↗</Text>
          </Pressable>
        </View>
        {testMsg && (
          <Text style={{ color: testMsg.startsWith('✅') ? p.green : p.red, fontSize: 12.5, marginTop: 8 }}>{testMsg}</Text>
        )}
        <Text style={[styles.hint, { color: p.sub }]}>
          Stored only on this device. Never shared except with {s.baseUrl}. Keys can be created free at
          openrouter.ai/keys with per-key credit limits.
        </Text>

        <Text style={[styles.label, { color: p.sub, marginTop: 14 }]}>API base URL (proxy override)</Text>
        <TextInput
          value={s.baseUrl}
          onChangeText={(v) => s.set({ baseUrl: v.trim() })}
          autoCapitalize="none"
          autoCorrect={false}
          style={[styles.input, { backgroundColor: p.card, borderColor: p.border, color: p.text }]}
        />

        <Text style={[styles.label, { color: p.sub, marginTop: 14 }]}>Default model</Text>
        <Pressable onPress={onOpenModels} style={[styles.btn, { backgroundColor: p.bg2, borderColor: p.border, borderWidth: 1, alignItems: 'flex-start', paddingHorizontal: 14 }]}>
          <Text style={{ color: p.text, fontSize: 14 }}>{s.defaultModel}</Text>
        </Pressable>
      </Section>

      <Section title="Agent defaults" p={p}>
        <Text style={[styles.label, { color: p.sub }]}>Default mode for new sessions</Text>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {MODES.map((m) => (
            <Pressable
              key={m}
              onPress={() => s.set({ defaultMode: m })}
              style={{
                borderWidth: 1,
                borderColor: s.defaultMode === m ? p.accent : p.border,
                backgroundColor: s.defaultMode === m ? 'rgba(47,129,247,0.12)' : p.card,
                borderRadius: 20,
                paddingHorizontal: 14,
                paddingVertical: 7,
              }}
            >
              <Text style={{ color: s.defaultMode === m ? p.accent : p.sub, fontWeight: '600', fontSize: 13 }}>
                {MODE_LABEL[m]}
              </Text>
            </Pressable>
          ))}
        </View>

        <Row label="Auto-compact long contexts" value={s.autoCompact} onChange={(v) => s.set({ autoCompact: v })} p={p} />
        <Text style={[styles.hint, { color: p.sub }]}>
          Threshold: {s.compactThreshold.toLocaleString()} tokens (old turns get summarized automatically)
        </Text>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
          {[16000, 24000, 40000].map((t) => (
            <Pressable
              key={t}
              onPress={() => s.set({ compactThreshold: t })}
              style={[styles.smallBtn, { borderColor: s.compactThreshold === t ? p.accent : p.border }]}
            >
              <Text style={{ color: s.compactThreshold === t ? p.accent : p.sub, fontSize: 12 }}>{t / 1000}k</Text>
            </Pressable>
          ))}
        </View>

        <Row
          label="Native web_search tool (OpenRouter)"
          value={s.nativeWebSearch}
          onChange={(v) => s.set({ nativeWebSearch: v })}
          p={p}
        />
        <Text style={[styles.hint, { color: p.sub }]}>
          Adds OpenRouter's built-in web search (billed per search by the provider).
        </Text>
      </Section>

      <Section title="Permission defaults" p={p}>
        <Text style={[styles.hint, { color: p.sub, marginTop: 0 }]}>
          Baseline for tools in Build mode (session & “always” choices override these).
        </Text>
        {GATED_TOOLS.map((t) => {
          const eff = s.permissionDefaults[t.id] ?? 'ask';
          return (
            <Pressable key={t.id} onPress={() => cycleDefault(t.id, eff)} style={styles.permRow}>
              <Text style={{ color: p.text, fontSize: 14, fontFamily: 'Menlo, monospace' }}>{t.label}</Text>
              <View
                style={{
                  borderWidth: 1,
                  borderColor: eff === 'allow' ? p.green : eff === 'deny' ? p.red : p.yellow,
                  borderRadius: 14,
                  paddingHorizontal: 10,
                  paddingVertical: 3,
                }}
              >
                <Text style={{ color: eff === 'allow' ? p.green : eff === 'deny' ? p.red : p.yellow, fontSize: 12, fontWeight: '700' }}>
                  {eff.toUpperCase()}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </Section>

      <Section title="Appearance" p={p}>
        <Row
          label="Light theme"
          value={s.theme === 'light'}
          onChange={(v) => s.set({ theme: v ? 'light' : 'dark' })}
          p={p}
        />
        <Text style={[styles.label, { color: p.sub, marginTop: 10 }]}>Attribution header (X-Title)</Text>
        <TextInput
          value={s.attributionTitle}
          onChangeText={(v) => s.set({ attributionTitle: v })}
          style={[styles.input, { backgroundColor: p.card, borderColor: p.border, color: p.text }]}
        />
      </Section>

      <Section title="Data" p={p}>
        <Pressable onPress={exportData} style={[styles.btn, { backgroundColor: p.bg2, borderColor: p.border, borderWidth: 1 }]}>
          <Text style={{ color: p.text, fontSize: 14 }}>⬇️ Export backup (sessions + workspace)</Text>
        </Pressable>
        <Text style={[styles.hint, { color: p.sub }]}>
          Everything lives in device storage (AsyncStorage). Clearing app data removes sessions and files permanently.
        </Text>
      </Section>

      <Text style={{ color: p.sub, fontSize: 11.5, textAlign: 'center', marginTop: 18, lineHeight: 17 }}>
        PocketAgent v1.0 — standalone mobile coding agent{'\n'}Features modeled on OpenCode, Cline, Goose, Pi, Qwen
        Code, Grok Build, xibe, Aider, Kilo & OpenHands.
      </Text>
    </ScrollView>
  );
}

function Section({ title, children, p }: { title: string; children: React.ReactNode; p: ReturnType<typeof usePalette> }) {
  return (
    <View style={[styles.section, { backgroundColor: p.card, borderColor: p.border }]}>
      <Text style={[styles.sectionTitle, { color: p.accent }]}>{title}</Text>
      {children}
    </View>
  );
}

function Row({ label, value, onChange, p }: { label: string; value: boolean; onChange(v: boolean): void; p: ReturnType<typeof usePalette> }) {
  return (
    <View style={styles.permRow}>
      <Text style={{ color: p.text, fontSize: 14, flex: 1 }}>{label}</Text>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: p.accent }} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { borderWidth: 1, borderRadius: radius, padding: 14, marginBottom: 14 },
  sectionTitle: { fontSize: 13, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 10 },
  label: { fontSize: 12, fontWeight: '600', marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: radius, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  btn: { borderRadius: radius, paddingVertical: 11, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  smallBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, alignItems: 'center', justifyContent: 'center' },
  hint: { fontSize: 11.5, lineHeight: 16, marginTop: 8 },
  permRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, gap: 10 },
});
