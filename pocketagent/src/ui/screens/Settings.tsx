// Settings — appearance, model + key, MCP servers (presets + GitHub sign-in),
// permissions, data backup.

import React, { useRef, useState } from 'react';
import { Alert, Linking, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { File } from 'expo-file-system';
import { StorageAccessFramework } from 'expo-file-system/legacy';
import { shortModel } from '../../engine/types';
import { mcpInitialize, mcpListTools, mcpInvalidate, type McpServerConfig } from '../../engine/mcp';
import {
  buildAuthorizeUrl,
  devicePoll,
  deviceStart,
  discoverAuth,
  exchangeCode,
  pkcePair,
  randomString,
  registerClient,
  refreshTokenCall,
  type AsMetadata,
  type DeviceSession,
} from '../../engine/mcpAuth';
import { clearSessionApprovals, validateKey } from '../../store/runner';
import { useSettings } from '../../store/settings';
import { useSessions } from '../../store/sessions';
import { useWorkspace } from '../../store/workspaceStore';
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
  const [mcpForm, setMcpForm] = useState({ name: '', url: '', auth: '', description: '', kind: '' });
  const [mcpStatus, setMcpStatus] = useState<Record<string, { busy?: boolean; msg?: string; ok?: boolean }>>({});
  const [auth, setAuth] = useState<{
    serverId: string;
    serverName: string;
    phase: 'device' | 'code';
    userCode?: string;
    verificationUri?: string;
    msg?: string;
    ok?: boolean;
    needsClientId?: boolean;
  } | null>(null);
  const [clientIdInput, setClientIdInput] = useState('');
  const authRef = useRef<{
    serverId: string;
    verifier?: string;
    state?: string;
    meta: AsMetadata;
    clientId: string;
    resource?: string;
  } | null>(null);
  const authTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [dataMsg, setDataMsg] = useState<string | null>(null);

  // ---- MCP preset (one-tap) ----
  const addMcpPreset = async (kind: 'context7') => {
    const def = { name: 'Context7', url: 'https://mcp.context7.com/mcp', description: 'Up-to-date code docs & libraries for any prompt', kind: 'mcp' };
    const existing = s.mcpServers.find((x) => x.url === def.url);
    if (existing) {
      await testMcp(existing);
      return;
    }
    const srv: McpServerConfig = { id: `ctx7-${Date.now().toString(36)}`, ...def, enabled: true };
    s.set({ mcpServers: [...s.mcpServers, srv] });
    await testMcp(srv);
  };

  // ---- attach an OAuth token to a server and verify tools ----
  const attachToken = async (serverId: string, token: string, extra?: { refreshToken?: string; expiresIn?: number; tokenEndpoint?: string; clientId?: string }) => {
    const st = useSettings.getState();
    const servers = st.mcpServers.map((x) =>
      x.id === serverId
        ? {
            ...x,
            auth: `Bearer ${token}`,
            refreshToken: extra?.refreshToken ?? x.refreshToken,
            tokenEndpoint: extra?.tokenEndpoint ?? x.tokenEndpoint,
            clientId: extra?.clientId ?? x.clientId,
            expiresAt: extra?.expiresIn ? Date.now() + extra.expiresIn * 1000 : x.expiresAt,
          }
        : x,
    );
    st.set({ mcpServers: servers });
    mcpInvalidate(serverId);
    const srv = servers.find((x) => x.id === serverId)!;
    const listed = await mcpListTools(srv, true);
    setMcpStatus((m) => ({
      ...m,
      [serverId]: listed.ok
        ? { msg: `signed in · ${listed.tools.length} tools`, ok: true }
        : { msg: listed.error ?? 'signed in, but tools/list failed', ok: false },
    }));
    setAuth(null);
    if (authTimer.current) clearTimeout(authTimer.current);
    authRef.current = null;
    setAuth({ serverId, serverName: srv.name, phase: 'device', ok: true, msg: listed.ok ? `Connected — ${listed.tools.length} tools.` : (listed.error ?? 'Connected.') });
    setTimeout(() => setAuth((a) => (a?.ok ? null : a)), 4000);
  };

  // ---- Claude-style auto sign-in for ANY custom MCP server ----
  const signInFlow = async (srv: McpServerConfig, wwwAuth?: string | null) => {
    const fail = (msg: string, opts?: { needsClientId?: boolean }) => {
      setAuth({ serverId: srv.id, serverName: srv.name, phase: 'code', msg, ok: false, needsClientId: opts?.needsClientId });
      setMcpStatus((m) => ({ ...m, [srv.id]: { busy: false, msg: 'sign-in required', ok: false } }));
    };
    setAuth({ serverId: srv.id, serverName: srv.name, phase: 'code', msg: 'Discovering sign-in…' });
    setMcpStatus((m) => ({ ...m, [srv.id]: { busy: false, msg: 'sign-in required…', ok: false } }));

    const disc = await discoverAuth(srv.url, wwwAuth);
    if (!disc.ok || !disc.meta) {
      fail(disc.error ?? 'Sign-in discovery failed.');
      return;
    }
    const meta = disc.meta;

    // 1) a client id the user already stored → straight to the browser/device flow
    let clientId: string | undefined = srv.oauthClientId?.trim() || undefined;
    let regError: string | undefined;
    let regStatus: number | undefined;

    // 2) dynamic registration — the zero-entry path (Claude-style)
    if (!clientId && meta.registration_endpoint) {
      const reg = await registerClient(meta);
      if (reg.ok) clientId = reg.clientId;
      else {
        regError = reg.error;
        regStatus = reg.status;
      }
    } else if (!clientId && !meta.registration_endpoint) {
      regError = 'Server offers no automatic registration.';
    }

    // 3) device flow preferred — a code on screen, sign in on any browser
    if (clientId && meta.device_authorization_endpoint) {
      const start = await deviceStart(meta, clientId);
      if (!start.ok || !start.data) {
        fail(start.error ?? 'Could not start sign-in.');
        return;
      }
      const session = start.data;
      authRef.current = { serverId: srv.id, meta, clientId, resource: srv.url };
      setAuth({ serverId: srv.id, serverName: srv.name, phase: 'device', userCode: session.user_code, verificationUri: session.verification_uri, msg: 'Waiting for approval…' });
      let intervalMs = session.interval * 1000;
      const tick = async () => {
        if (Date.now() > session.expiresAt) {
          fail('Sign-in code expired — tap the server again.');
          authRef.current = null;
          return;
        }
        const r = await devicePoll(meta, session);
        if (r.status === 'pending') {
          authTimer.current = setTimeout(tick, intervalMs);
          return;
        }
        if (r.status === 'slow_down') {
          intervalMs = r.interval * 1000;
          authTimer.current = setTimeout(tick, intervalMs);
          return;
        }
        if (r.status === 'ok') {
          await attachToken(srv.id, r.token, { refreshToken: r.refreshToken, expiresIn: r.expiresIn, tokenEndpoint: meta.token_endpoint, clientId });
          return;
        }
        fail(r.error);
        authRef.current = null;
      };
      authTimer.current = setTimeout(tick, intervalMs);
      return;
    }

    // 4) authorization code + PKCE — opens the browser directly
    if (clientId && meta.authorization_endpoint) {
      const { verifier, challenge } = pkcePair();
      const state = randomString(16);
      authRef.current = { serverId: srv.id, verifier, state, meta, clientId, resource: srv.url };
      const url = buildAuthorizeUrl(meta, clientId, challenge, state, { resource: srv.url });
      setAuth({ serverId: srv.id, serverName: srv.name, phase: 'code', msg: 'Complete sign-in in your browser…' });
      setMcpStatus((m) => ({ ...m, [srv.id]: { busy: false, msg: 'waiting for browser sign-in…', ok: false } }));
      try {
        await Linking.openURL(url);
      } catch {
        fail('Could not open the browser.');
      }
      return;
    }

    // 5) server refused automatic registration (e.g. Dropbox only trusts known
    //    clients like Claude/Cursor) → ask for its public client id, once.
    if (meta.authorization_endpoint) {
      const detail = regError
        ? regStatus === 403 || (regError ?? '').includes('registration_not_supported')
          ? 'This server refused automatic registration (it only trusts known MCP clients like Claude or Cursor).'
          : `Registration failed: ${regError}`
        : 'This server needs sign-in but offers no automatic registration or device flow.';
      setClientIdInput(srv.oauthClientId ?? '');
      setAuth({
        serverId: srv.id,
        serverName: srv.name,
        phase: 'code',
        needsClientId: true,
        msg: `${detail} Paste this server's OAuth client id (a public app key — never a secret) to open the sign-in window.`,
        ok: false,
      });
      setMcpStatus((m) => ({ ...m, [srv.id]: { busy: false, msg: 'sign-in needs a client id', ok: false } }));
      return;
    }

    fail(regError ?? 'This server needs sign-in but does not offer automatic login.');
  };

  // user pasted a public client id for a server that refuses DCR → save + resume
  const continueWithClientId = async () => {
    const cid = clientIdInput.trim();
    const srvId = auth?.serverId;
    if (!cid || !srvId) return;
    const st = useSettings.getState();
    const servers = st.mcpServers.map((x) => (x.id === srvId ? { ...x, oauthClientId: cid } : x));
    st.set({ mcpServers: servers });
    const srv = servers.find((x) => x.id === srvId)!;
    setAuth({ serverId: srvId, serverName: srv.name, phase: 'code', msg: 'Continuing sign-in…' });
    await signInFlow(srv);
  };

  // catch altercodex://oauth/callback (PKCE redirect)
  const handleCallback = async (url: string) => {
    const pending = authRef.current;
    if (!pending || !url.startsWith('altercodex://oauth')) return;
    try {
      const q = url.split('?')[1] ?? '';
      const params = new URLSearchParams(q);
      const code = params.get('code');
      const state = params.get('state');
      const err = params.get('error');
      if (err) {
        setAuth({ serverId: pending.serverId, serverName: '', phase: 'code', msg: params.get('error_description') ?? err, ok: false });
        authRef.current = null;
        return;
      }
      if (!code || !state || state !== pending.state || !pending.verifier) {
        setAuth({ serverId: pending.serverId, serverName: '', phase: 'code', msg: 'Sign-in callback mismatched — try again.', ok: false });
        authRef.current = null;
        return;
      }
      setAuth({ serverId: pending.serverId, serverName: '', phase: 'code', msg: 'Completing sign-in…' });
      const ex = await exchangeCode(pending.meta, pending.clientId, code, pending.verifier, pending.resource);
      if (!ex.ok || !ex.token) {
        setAuth({ serverId: pending.serverId, serverName: '', phase: 'code', msg: ex.error ?? 'Token exchange failed.', ok: false });
        authRef.current = null;
        return;
      }
      await attachToken(pending.serverId, ex.token, { refreshToken: ex.refreshToken, expiresIn: ex.expiresIn, tokenEndpoint: pending.meta.token_endpoint, clientId: pending.clientId });
    } catch (e: any) {
      setAuth({ serverId: pending?.serverId ?? '', serverName: '', phase: 'code', msg: e?.message ?? String(e), ok: false });
    }
  };

  // ---- Data backup: export to / import from device storage (Android SAF) ----
  const exportData = async () => {
    try {
      const perm = await StorageAccessFramework.requestDirectoryPermissionsAsync();
      if (!perm.granted) {
        setDataMsg('Export cancelled — no folder chosen.');
        return;
      }
      const ws = useWorkspace.getState();
      const ss = useSessions.getState();
      const payload = JSON.stringify(
        {
          app: 'alter-codex',
          version: 1,
          exportedAt: new Date().toISOString(),
          note: 'Sessions + AI workspace files. API key intentionally excluded.',
          sessions: ss.sessions,
          order: ss.order,
          projects: ws.projects,
          activeId: ws.activeId,
        },
        null,
        1,
      );
      let uri = await StorageAccessFramework.createFileAsync(perm.directoryUri, 'altercodex-backup.json', 'application/json').catch(async () => {
        // some Android builds want the name without extension
        return StorageAccessFramework.createFileAsync(perm.directoryUri, 'altercodex-backup', 'application/json');
      });
      await StorageAccessFramework.writeAsStringAsync(uri, payload);
      const fileCount = Object.values(ws.projects).reduce((n, pr) => n + Object.keys(pr.ws.files).length, 0);
      setDataMsg(`Exported ${ss.order.length} sessions + ${fileCount} files to the folder you picked.`);
    } catch (e: any) {
      setDataMsg(`Export failed: ${e?.message ?? e}`);
    }
  };

  const importData = async () => {
    try {
      const pick = await File.pickFileAsync();
      if (pick.canceled || !pick.result) {
        setDataMsg('Import cancelled.');
        return;
      }
      const data = await pick.result.json();
      if (data?.app !== 'alter-codex' || !data.sessions || !data.projects) {
        setDataMsg('That file is not an alter Codex backup.');
        return;
      }
      const nSessions = Object.keys(data.sessions).length;
      const nFiles = Object.values<any>(data.projects).reduce((n: number, pr: any) => n + Object.keys(pr?.ws?.files ?? {}).length, 0);
      Alert.alert(
        'Restore backup?',
        `This replaces current sessions and workspace files with the backup:\n\n${nSessions} sessions · ${nFiles} workspace files\n\nAPI key and settings stay as they are.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Restore',
            style: 'destructive',
            onPress: () => {
              useSessions.setState({ sessions: data.sessions, order: data.order ?? Object.keys(data.sessions) });
              useWorkspace.setState({ projects: data.projects, activeId: data.activeId ?? Object.keys(data.projects)[0] });
              setDataMsg(`Restored ${nSessions} sessions and ${nFiles} files.`);
            },
          },
        ],
      );
    } catch (e: any) {
      setDataMsg(`Import failed: ${e?.message ?? e}`);
    }
  };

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
    let init = await mcpInitialize(srv);
    if (!init.ok && (init.status === 401 || init.status === 403)) {
      // stored refresh token first (silent), then the auto sign-in flow
      if (srv.refreshToken && srv.tokenEndpoint && srv.clientId) {
        const refreshed = await refreshTokenCall({ token_endpoint: srv.tokenEndpoint }, srv.clientId, srv.refreshToken);
        if (refreshed.ok && refreshed.token) {
          await attachToken(srv.id, refreshed.token, {
            refreshToken: refreshed.refreshToken ?? srv.refreshToken,
            expiresIn: refreshed.expiresIn,
            tokenEndpoint: srv.tokenEndpoint,
            clientId: srv.clientId,
          });
          return;
        }
      }
      await signInFlow(srv, init.wwwAuth);
      return;
    }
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
      description: mcpForm.description.trim() || undefined,
      kind: mcpForm.kind.trim().toLowerCase() || undefined,
    };
    s.set({ mcpServers: [...s.mcpServers, srv] });
    setMcpForm({ name: '', url: '', auth: '', description: '', kind: '' });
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

  // Hermes-style per-category `provider` selection: mark one connector as the default
  // (exclusive). Mirrors setDefaultConnector in engine/connectors.
  const setDefaultMcp = (id: string) => {
    s.set({ mcpServers: s.mcpServers.map((x) => ({ ...x, default: x.id === id })) });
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

          {/* one-tap presets */}
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
            <Pressable onPress={() => addMcpPreset('context7')} style={[styles.presetBtn, { borderColor: p.accent }]}>
              <Icon name="library" size={14} color={p.accent} />
              <Text style={{ color: p.accent, fontSize: 12.5, fontWeight: '700' }}>Context7 docs</Text>
            </Pressable>
            <View style={[styles.presetBtn, { borderColor: p.glassBorder, opacity: 0.7 }]}>
              <Icon name="help-circle" size={14} color={p.sub} />
              <Text style={{ color: p.sub, fontSize: 12.5, fontWeight: '600' }}>or add any URL</Text>
            </View>
          </View>

          {/* Automatic sign-in — Claude custom-connector style: paste a URL,
              the app discovers OAuth and signs you in. No tokens, ever. */}
          <View style={[styles.mcpCard, { borderColor: p.glassBorder, backgroundColor: p.glassTint }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
              <View style={[styles.mcpIcon, { backgroundColor: p.accentSoft }]}>
                <Icon name="key" size={15} color={p.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: p.text, fontWeight: '700', fontSize: 14 }}>Automatic sign-in</Text>
                <Text style={{ color: p.sub, fontSize: 12, lineHeight: 16, marginTop: 3 }}>
                  Add any MCP URL below — if the server requires login, the app opens the
                  sign-in (browser or a code you approve anywhere) by itself. No token,
                  client id or secret is ever entered.
                </Text>
              </View>
            </View>

            {auth && (
              <View style={{ marginTop: 10, borderTopWidth: 1, borderTopColor: p.glassBorder, paddingTop: 10 }}>
                {auth.phase === 'device' && auth.userCode && !auth.ok && (
                  <>
                    <Text style={{ color: p.sub, fontSize: 12, marginBottom: 7 }}>
                      Sign in to {auth.serverName} — enter this code:
                    </Text>
                    <View style={[styles.codeBox, { borderColor: p.glassBorder }]}>
                      <Text style={{ color: p.text, fontFamily: mono, fontSize: 19, fontWeight: '700', letterSpacing: 2 }}>
                        {auth.userCode}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 9 }}>
                      <Pressable
                        onPress={() => {
                          if (auth.verificationUri) Linking.openURL(auth.verificationUri).catch(() => {});
                        }}
                        style={[styles.smallBtn, { borderColor: p.glassBorder, backgroundColor: p.glassTint }]}
                      >
                        <Text style={{ color: p.accent, fontSize: 12, fontWeight: '700' }}>Open browser</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          if (authTimer.current) clearTimeout(authTimer.current);
                          authRef.current = null;
                          setAuth(null);
                        }}
                        style={[styles.smallBtn, { borderColor: p.glassBorder }]}
                      >
                        <Text style={{ color: p.sub, fontSize: 12, fontWeight: '700' }}>Cancel</Text>
                      </Pressable>
                    </View>
                  </>
                )}
                {auth.msg && (
                  <Text style={{ color: auth.ok ? p.green : p.red, fontSize: 12, marginTop: 7, lineHeight: 17 }} numberOfLines={6}>
                    {auth.msg}
                  </Text>
                )}
                {auth.needsClientId && (
                  <>
                    <TextInput
                      value={clientIdInput}
                      onChangeText={setClientIdInput}
                      placeholder="client id / app key (public)"
                      placeholderTextColor={p.faint}
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={[styles.clientIdInput, { borderColor: p.glassBorder, color: p.text }]}
                    />
                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                      <Pressable
                        onPress={continueWithClientId}
                        disabled={!clientIdInput.trim()}
                        style={({ pressed }) => [
                          styles.smallBtn,
                          {
                            borderColor: p.glassBorder,
                            backgroundColor: p.accent,
                            opacity: !clientIdInput.trim() ? 0.5 : pressed ? 0.85 : 1,
                          },
                        ]}
                      >
                        <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>Open sign-in window</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          if (authTimer.current) clearTimeout(authTimer.current);
                          authRef.current = null;
                          setAuth(null);
                        }}
                        style={[styles.smallBtn, { borderColor: p.glassBorder }]}
                      >
                        <Text style={{ color: p.sub, fontSize: 12, fontWeight: '700' }}>Cancel</Text>
                      </Pressable>
                    </View>
                  </>
                )}
              </View>
            )}
          </View>

          {s.mcpServers.map((srv) => {
            const st = mcpStatus[srv.id];
            return (
              <View key={srv.id} style={[styles.mcpCard, { borderColor: p.glassBorder, backgroundColor: p.glassTint }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                  <View style={[styles.mcpIcon, { backgroundColor: srv.enabled ? p.accentSoft : p.code }]}>
                    <Icon name="extension-puzzle" size={15} color={srv.enabled ? p.accent : p.faint} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Text style={{ color: p.text, fontWeight: '700', fontSize: 14 }}>{srv.name}</Text>
                      {srv.kind ? (
                        <View style={[styles.kindPill, { borderColor: p.glassBorder, backgroundColor: p.code }]}>
                          <Text style={{ color: p.sub, fontSize: 9.5, fontWeight: '800', letterSpacing: 0.6 }}>
                            {srv.kind.toUpperCase()}
                          </Text>
                        </View>
                      ) : null}
                      {srv.default ? (
                        <View style={[styles.kindPill, { borderColor: p.accent, backgroundColor: p.accentSoft }]}>
                          <Text style={{ color: p.accent, fontSize: 9.5, fontWeight: '800', letterSpacing: 0.6 }}>DEFAULT</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={{ color: p.faint, fontSize: 11, fontFamily: mono }} numberOfLines={1}>
                      {srv.url}
                    </Text>
                    {srv.description ? (
                      <Text style={{ color: p.sub, fontSize: 11.5, marginTop: 2 }} numberOfLines={2}>
                        {srv.description}
                      </Text>
                    ) : null}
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
                  <Pressable
                    onPress={() => setDefaultMcp(srv.id)}
                    style={[styles.smallBtn, { borderColor: srv.default ? p.accent : p.glassBorder, opacity: srv.default ? 1 : 0.85 }]}
                  >
                    <Icon name={srv.default ? 'star' : 'star-outline'} size={12} color={srv.default ? p.accent : p.faint} />
                    <Text style={{ color: srv.default ? p.accent : p.faint, fontSize: 12, fontWeight: '700' }}>Default</Text>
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
          <TextInput
            value={mcpForm.description}
            onChangeText={(v) => setMcpForm({ ...mcpForm, description: v })}
            placeholder="description (optional) — what this connector provides"
            placeholderTextColor={p.faint}
            autoCapitalize="none"
            autoCorrect={false}
            style={[styles.input, { color: p.text, backgroundColor: p.code, borderColor: p.glassBorder }]}
          />
          <TextInput
            value={mcpForm.kind}
            onChangeText={(v) => setMcpForm({ ...mcpForm, kind: v })}
            placeholder="kind (optional) — e.g. mcp, platform, memory"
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

        {/* data & backup */}
        <SectionLabel>Data &amp; backup</SectionLabel>
        <Glass radius={R.lg} style={{ marginBottom: 16 }} contentStyle={{ padding: 14 }}>
          <Text style={{ color: p.sub, fontSize: 12.5, lineHeight: 18 }}>
            Sessions, settings and every file the AI writes live in the app's private storage
            (<Text style={{ color: p.accent, fontFamily: mono, fontSize: 11.5 }}>data/data/com.altercodex.app</Text>)
            — persistent across restarts, but removed if the app is uninstalled. Export makes a copy in any folder you
            pick (e.g. Documents/alterCodex) so your data survives independently. The API key is never written to the
            backup.
          </Text>
          {Platform.OS === 'android' ? (
            <View style={{ flexDirection: 'row', gap: 9, marginTop: 12 }}>
              <Pressable onPress={exportData} style={[styles.saveBtn, { backgroundColor: p.accent, flex: 1, marginTop: 0 }]}>
                <Icon name="download-outline" size={15} color="#fff" />
                <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>Export backup</Text>
              </Pressable>
              <Pressable onPress={importData} style={[styles.dangerBtn, { flex: 1, marginTop: 0, borderColor: p.accent }]}>
                <Icon name="cloud-upload-outline" size={15} color={p.accent} />
                <Text style={{ color: p.accent, fontWeight: '700', fontSize: 13 }}>Restore</Text>
              </Pressable>
            </View>
          ) : (
            <Text style={{ color: p.faint, fontSize: 12, marginTop: 10 }}>
              Backup / restore is available on the Android app.
            </Text>
          )}
          {dataMsg && (
            <Text style={{ color: p.sub, fontSize: 12, marginTop: 10 }} numberOfLines={4}>
              {dataMsg}
            </Text>
          )}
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
  kindPill: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  presetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  clientIdInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 13,
    fontFamily: mono,
    marginTop: 9,
  },
  codeBox: {
    borderWidth: 1.5,
    borderRadius: R.md,
    paddingHorizontal: 22,
    paddingVertical: 13,
    marginTop: 8,
    alignItems: 'center',
  },
});
