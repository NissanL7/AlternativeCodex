// Settings — appearance, model + key, MCP servers, permissions.


import React, { useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { shortModel } from '../../engine/types';
import { mcpInitialize, mcpListTools, mcpInvalidate, type McpServerConfig } from '../../engine/mcp';
import { clearSessionApprovals, validateKey } from '../../store/runner';
import { useSettings } from '../../store/settings';
import { mono, PAD_TOP, R, usePalette } from '../theme';
import { Glass, Icon, IconButton, SectionLabel } from '../glass';

const MODES = ['build', 'plan', 'auto', 'readonly'] as const;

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
  const [showKey, setShowKey] = useState(false);
  const [keyDraft, setKeyDraft] = useState('');
  const [keyMsg, setKeyMsg] = useState<string | null>(null);
  const [keyState, setKeyState] = useState<'idle' | 'checking' | 'ok' | 'bad'>('idle');
  const [mcpForm, setMcpForm] = useState({ name: '', url: '', auth: '' });
  const [mcpStatus, setMcpStatus] = useState<Record<string, { busy?: boolean; msg?: string; ok?: boolean }>>({});

  const runKeyTest = async () => {
    setKeyState('checking');
    const res = await validateKey();
    setKeyMsg(res.message);
    setKeyState(res.ok ? 'ok' : 'bad');
  };

  const saveKey = (v: string) => {
    setKeyDraft(v);
    setKeyState('idle');
    setKeyMsg(null);
    s.set({ apiKey: v.trim(), keyValidated: false });
  };

  const cycleDefault = (tool: string, cur: import('../../engine/permissions').Effect) => {
    const order: import('../../engine/permissions').Effect[] = ['ask', 'allow', 'deny'];
    const next = order[(order.indexOf(cur) + 1) % order.length];
    s.set({ permissionDefaults: { ...s.permissionDefaults, [tool]: next } });
  };

  const testMcp = async (srv: McpServerConfig) => {
    setMcpStatus((m) => ({ ...m, [srv.id]: { busy: true, msg: 'connecting…' } }));
    mcpInvalidate(srv.id);
    const init = await mcpInitialize(srv);
    if (!init.ok) {
      setMcpStatus((m) => ({ ...m, [srv.id]: { msg: init.error ?? 'failed', ok: false } }));
      return;
    }
    const listed = await mcpListTools(srv, true);
    setMcpStatus((m) => ({
      ...m,
      [srv.id]: listed.ok
        ? { msg: `${listed.tools.length} tools · ${init.info}`, ok: true }
        : { msg: listed.error ?? 'tools/list failed', ok: false },
    }));
  };

  const addMcp = async () => {
    const name = mcpForm.name.trim();
    const url = mcpForm.url.trim();
    if (!name || !url) return;
    const srv: McpServerConfig = {
      id: 'mcp-' + Date.now().toString(36),
      name,
      url,
      auth: mcpForm.auth.trim() || undefined,
      enabled: true,
    };
    s.set({ mcpServers: [...s.mcpServers, srv] });
    setMcpForm({ name: '', url: '', auth: '' });
    await testMcp(srv);
  };

  const removeMcp = (id: string) => {
    mcpInvalidate(id);
    s.set({ mcpServers: s.mcpServers.filter((x) => x.id !== id) });
  };

  const toggleMcp = (id: string, enabled: boolean) => {
    mcpInvalidate(id);
    s.set({ mcpServers: s.mcpServers.map((x) => (x.id === id ? { ...x, enabled } : x)) });
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.header}>
        <View>
          <Text style={[styles.kicker, { color: p.faint }]}>CONFIG</Text>
          <Text style={[styles.title, { color: p.text }]}>Settings</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 170 }}>
        {/* appearance */}
        <SectionLabel>Appearance</SectionLabel>
        <Glass radius={R.lg} style={{ marginBottom: 16 }} contentStyle={styles.group}>
          <View style={styles.rowBetween}>
            <View style={styles.rowLeft}>
              <Icon name={s.theme === 'dark' ? 'moon' : 'sunny'} size={17} color={p.accent} />
              <View>
                <Text style={[styles.label, { color: p.text }]}>Theme</Text>
                <Text style={[styles.hint, { color: p.faint }]}>liquid glass dark or light</Text>
              </View>
            </View>
            <View style={[styles.seg, { backgroundColor: p.code, borderColor: p.glassBorder }]}>
              {(['dark', 'light'] as const).map((t) => (
                <Pressable
                  key={t}
                  onPress={() => s.set({ theme: t })}
                  style={[styles.segItem, s.theme === t && { backgroundColor: p.accent }]}
                >
                  <Text style={{ color: s.theme === t ? '#fff' : p.sub, fontWeight: '700', fontSize: 12.5 }}>
                    {t === 'dark' ? 'Dark' : 'Light'}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        </Glass>

        {/* model + key */}
        <SectionLabel>Model &amp; key</SectionLabel>
        <Glass radius={R.lg} style={{ marginBottom: 16 }} contentStyle={styles.group}>
          <Pressable onPress={onOpenModels} style={styles.rowBetween}>
            <View style={styles.rowLeft}>
              <Icon name="sparkles" size={17} color={p.accent} />
              <View>
                <Text style={[styles.label, { color: p.text }]}>Default model</Text>
                <Text style={[styles.hint, { color: p.accent, fontFamily: mono }]}>{shortModel(s.defaultModel)}</Text>
              </View>
            </View>
            <Icon name="chevron-forward" size={16} color={p.faint} />
          </Pressable>

          <View style={[styles.divider, { backgroundColor: p.glassBorder }]} />

          <View style={styles.rowLeft}>
            <Icon name="key" size={17} color={p.accent} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.label, { color: p.text }]}>OpenRouter API key</Text>
              <TextInput
                value={keyDraft || (showKey ? s.apiKey : '')}
                onChangeText={saveKey}
                placeholder="sk-or-…"
                placeholderTextColor={p.faint}
                secureTextEntry={!showKey}
                autoCapitalize="none"
                autoCorrect={false}
                style={[styles.input, { color: p.text, backgroundColor: p.code, borderColor: p.glassBorder }]}
              />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2, flexWrap: 'wrap' }}>
                <Pressable onPress={() => setShowKey(!showKey)} hitSlop={8}>
                  <Text style={{ color: p.accent, fontSize: 12, fontWeight: '600' }}>
                    {showKey ? 'hide' : 'show'}
                  </Text>
                </Pressable>
                {keyState === 'checking' && <Text style={{ color: p.faint, fontSize: 12 }}>checking…</Text>}
                {keyState === 'ok' && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Icon name="checkmark-circle" size={13} color={p.green} />
                    <Text style={{ color: p.green, fontSize: 12, fontWeight: '600' }} numberOfLines={2}>
                      {keyMsg ?? 'key valid'}
                    </Text>
                  </View>
                )}
                {keyState === 'bad' && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flex: 1 }}>
                    <Icon name="close-circle" size={13} color={p.red} />
                    <Text style={{ color: p.red, fontSize: 12, fontWeight: '600', flex: 1 }} numberOfLines={2}>
                      {keyMsg ?? 'invalid key'}
                    </Text>
                  </View>
                )}
                <Pressable onPress={runKeyTest} style={[styles.linkBtn, { borderColor: p.accent }]}>
                  <Icon name="flash" size={11} color={p.accent} />
                  <Text style={{ color: p.accent, fontSize: 11.5, fontWeight: '700' }}>Test</Text>
                </Pressable>
                <Pressable
                  onPress={() => Linking.openURL('https://openrouter.ai/settings/keys')}
                  style={[styles.linkBtn, { borderColor: p.accent }]}
                >
                  <Icon name="open-outline" size={11} color={p.accent} />
                  <Text style={{ color: p.accent, fontSize: 11.5, fontWeight: '700' }}>Open OpenRouter</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Glass>

        {/* MCP */}
        <SectionLabel>MCP servers</SectionLabel>
        <Glass radius={R.lg} style={{ marginBottom: 16 }} contentStyle={{ padding: 13 }}>
          <Text style={{ color: p.sub, fontSize: 12, lineHeight: 17, marginBottom: 10 }}>
            Model Context Protocol over streamable HTTP. Tools show up as{' '}
            <Text style={{ color: p.accent, fontFamily: mono }}>mcp__server__tool</Text> and always ask for permission
            (auto mode skips the prompt).
          </Text>

          {s.mcpServers.map((srv) => {
            const st = mcpStatus[srv.id];
            return (
              <View key={srv.id} style={[styles.mcpCard, { borderColor: p.glassBorder, backgroundColor: p.glassTint }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                  <View style={[styles.mcpIcon, { backgroundColor: srv.enabled ? p.accentSoft : p.code }]}>
                    <Icon name="extension-puzzle" size={15} color={srv.enabled ? p.accent : p.faint} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: p.text, fontWeight: '700', fontSize: 14 }}>{srv.name}</Text>
                    <Text style={{ color: p.faint, fontSize: 11, fontFamily: mono }} numberOfLines={1}>
                      {srv.url}
                    </Text>
                  </View>
                  <Switch
                    value={srv.enabled}
                    onValueChange={(v) => toggleMcp(srv.id, v)}
                    trackColor={{ true: p.accent, false: p.glassBorder }}
                    thumbColor="#fff"
                  />
                  <IconButton name="trash-outline" tone="danger" size={30} iconSize={15} onPress={() => removeMcp(srv.id)} />
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 9 }}>
                  <Pressable
                    onPress={() => testMcp(srv)}
                    disabled={st?.busy}
                    style={[styles.smallBtn, { borderColor: p.accent, opacity: st?.busy ? 0.5 : 1 }]}
                  >
                    <Icon name={st?.busy ? 'time' : 'flash'} size={12} color={p.accent} />
                    <Text style={{ color: p.accent, fontSize: 12, fontWeight: '700' }}>
                      {st?.busy ? 'Testing' : 'Test'}
                    </Text>
                  </Pressable>
                  {st?.msg && (
                    <Text style={{ color: st.ok ? p.green : p.red, fontSize: 11.5, flex: 1 }} numberOfLines={2}>
                      {st.msg}
                    </Text>
                  )}
                  {!st?.msg && <Text style={{ color: p.faint, fontSize: 11.5 }}>not tested yet</Text>}
                </View>
              </View>
            );
          })}

          <View style={[styles.divider, { backgroundColor: p.glassBorder, marginVertical: 12 }]} />
          <Text style={{ color: p.text, fontWeight: '700', fontSize: 13.5, marginBottom: 9 }}>Add server</Text>
          <TextInput
            value={mcpForm.name}
            onChangeText={(v) => setMcpForm({ ...mcpForm, name: v })}
            placeholder="name — e.g. context7"
            placeholderTextColor={p.faint}
            autoCapitalize="none"
            autoCorrect={false}
            style={[styles.input, { color: p.text, backgroundColor: p.code, borderColor: p.glassBorder }]}
          />
          <TextInput
            value={mcpForm.url}
            onChangeText={(v) => setMcpForm({ ...mcpForm, url: v })}
            placeholder="https://…/mcp"
            placeholderTextColor={p.faint}
            autoCapitalize="none"
            autoCorrect={false}
            style={[styles.input, { color: p.text, backgroundColor: p.code, borderColor: p.glassBorder }]}
          />
          <TextInput
            value={mcpForm.auth}
            onChangeText={(v) => setMcpForm({ ...mcpForm, auth: v })}
            placeholder="Authorization header (optional) — Bearer …"
            placeholderTextColor={p.faint}
            autoCapitalize="none"
            autoCorrect={false}
            style={[styles.input, { color: p.text, backgroundColor: p.code, borderColor: p.glassBorder }]}
          />
          <Pressable onPress={addMcp} style={[styles.saveBtn, { backgroundColor: p.accent }]}>
            <Icon name="add-circle" size={15} color="#fff" />
            <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13.5 }}>Add &amp; test</Text>
          </Pressable>
        </Glass>

        {/* permissions */}
        <SectionLabel>Permissions</SectionLabel>
        <Glass radius={R.lg} style={{ marginBottom: 16 }} contentStyle={styles.group}>
          <Text style={{ color: p.sub, fontSize: 12.5, lineHeight: 17.5, paddingVertical: 10 }}>
            Default mode for new sessions. Sessions can override it from the chat header.
          </Text>
          <View style={[styles.modeRow, { backgroundColor: p.code, borderColor: p.glassBorder }]}>
            {MODES.map((mode) => {
              const on = s.defaultMode === mode;
              return (
                <Pressable
                  key={mode}
                  onPress={() => s.set({ defaultMode: mode })}
                  style={[styles.modeChip, on && { backgroundColor: p.accent }]}
                >
                  <Text style={{ color: on ? '#fff' : p.sub, fontWeight: '700', fontSize: 12.5 }}>
                    {MODE_DESC[mode].label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={{ color: p.faint, fontSize: 12, lineHeight: 16.5, marginTop: 8 }}>
            {MODE_DESC[s.defaultMode].hint}
          </Text>

          <View style={[styles.divider, { backgroundColor: p.glassBorder, marginVertical: 12 }]} />
          <Text style={{ color: p.text, fontWeight: '700', fontSize: 13.5, marginBottom: 4 }}>
            Build-mode tool defaults
          </Text>
          <Text style={{ color: p.faint, fontSize: 11.5, lineHeight: 16, marginBottom: 6 }}>
            Baseline before prompts. Session and “always” choices override these.
          </Text>
          {GATED_TOOLS.map((t) => {
            const eff = s.permissionDefaults[t.id] ?? 'ask';
            const tone = eff === 'allow' ? p.green : eff === 'deny' ? p.red : p.yellow;
            return (
              <Pressable key={t.id} onPress={() => cycleDefault(t.id, eff)} style={styles.permRow}>
                <Text style={{ color: p.text, fontSize: 13.5, fontFamily: mono, flex: 1 }}>{t.label}</Text>
                <View style={[styles.permBadge, { borderColor: tone }]}>
                  <Text style={{ color: tone, fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8 }}>
                    {eff.toUpperCase()}
                  </Text>
                </View>
                <Icon name="sync" size={13} color={p.faint} />
              </Pressable>
            );
          })}

          <View style={[styles.divider, { backgroundColor: p.glassBorder, marginVertical: 12 }]} />
          <Pressable
            onPress={() => {
              clearSessionApprovals();
              Alert.alert('Cleared', 'Session-wide always-allow/deny grants reset.');
            }}
            style={[styles.dangerBtn, { borderColor: p.red }]}
          >
            <Icon name="refresh" size={13} color={p.red} />
            <Text style={{ color: p.red, fontWeight: '700', fontSize: 13 }}>Reset session grants</Text>
          </Pressable>
        </Glass>

        <Text style={{ color: p.faint, fontSize: 11, textAlign: 'center', marginTop: 6, lineHeight: 16 }}>
          alter Codex v2.0.0 · standalone agent · runs on OpenRouter
        </Text>
      </ScrollView>
    </View>
  );
}

const MODE_DESC: Record<'build' | 'plan' | 'auto' | 'readonly', { label: string; hint: string }> = {
  build: { label: 'Build', hint: 'Ask before edits, JS, external calls, MCP tools.' },
  plan: { label: 'Plan', hint: 'Read-only analysis — no writes, no MCP calls.' },
  auto: { label: 'Auto', hint: 'No prompts — every tool runs without confirmation.' },
  readonly: { label: 'Read only', hint: 'Read tools and subagent only.' },
};

const styles = StyleSheet.create({
  header: { paddingHorizontal: 18, paddingTop: PAD_TOP, paddingBottom: 12 },
  kicker: { fontSize: 10, fontWeight: '800', letterSpacing: 1.6 },
  title: { fontSize: 26, fontWeight: '800', marginTop: 3 },
  group: { paddingHorizontal: 14, paddingVertical: 6 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, gap: 10 },
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: 11, flex: 1 },
  label: { fontSize: 14.5, fontWeight: '700' },
  hint: { fontSize: 12, marginTop: 2, lineHeight: 16.5 },
  divider: { height: StyleSheet.hairlineWidth, width: '100%' },
  seg: { flexDirection: 'row', borderRadius: 9, borderWidth: StyleSheet.hairlineWidth, padding: 2.5, gap: 2 },
  segItem: { paddingHorizontal: 13, paddingVertical: 6.5, borderRadius: 7, alignItems: 'center' },
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: R.sm, paddingHorizontal: 13, paddingVertical: 11, fontSize: 13.5, marginTop: 9 },
  linkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4.5,
    marginLeft: 'auto',
  },
  saveBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: R.sm, paddingVertical: 12.5, marginTop: 3 },
  dangerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderWidth: 1,
    borderRadius: R.sm,
    paddingVertical: 11,
    marginTop: 12,
  },
  modeRow: { flexDirection: 'row', borderRadius: R.sm, borderWidth: StyleSheet.hairlineWidth, padding: 3, gap: 3 },
  modeChip: { flex: 1, alignItems: 'center', paddingVertical: 8.5, borderRadius: 9 },
  permRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10.5 },
  permBadge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3.5 },
  mcpCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: R.md, padding: 12, marginBottom: 9 },
  mcpIcon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
});
