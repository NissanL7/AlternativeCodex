// Sessions — glass cards (title / storage path / status), session storage
// browser with per-file edit + download, floating New Session + Sort bar.

import React, { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Sharing from 'expo-sharing';
import * as FS from 'expo-file-system/legacy';
import { shortModel } from '../../engine/types';
import { Workspace } from '../../engine/workspace';
import { createSession, removeSession } from '../../store/runner';
import { useSessions, type Session } from '../../store/sessions';
import { useSettings } from '../../store/settings';
import { useWorkspace } from '../../store/workspaceStore';
import { mono, PAD_TOP, R, usePalette } from '../theme';
import { Glass, Icon, IconButton } from '../glass';

function timeAgo(ts: number): string {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

export default function SessionsScreen({ onOpen }: { onOpen(id: string): void }) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const sessions = useSessions((s) => s.sessions);
  const order = useSessions((s) => s.order);
  const remove = useSessions((s) => s.remove);
  const fork = useSessions((s) => s.fork);
  const projects = useWorkspace((s) => s.projects);
  const apiKey = useSettings((s) => s.apiKey);
  const onboarded = useSettings((s) => s.onboarded);
  const dismissOnboarding = () => useSettings.getState().set({ onboarded: true });

  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [storageFor, setStorageFor] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ name: string; content: string } | null>(null);
  const [storageMsg, setStorageMsg] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'time' | 'name'>('time');

  const list = order.map((id) => sessions[id]).filter(Boolean) as Session[];
  const sorted = useMemo(() => {
    const arr = [...list];
    if (sortBy === 'name') arr.sort((a, b) => a.title.localeCompare(b.title));
    else arr.sort((a, b) => b.updatedAt - a.updatedAt);
    return arr;
  }, [list, sortBy]);

  useEffect(() => {
    if (list.length === 0) createSession();
  }, []);

  const showOnboarding = !onboarded && !apiKey;
  const storageSession = storageFor ? sessions[storageFor] : null;
  const storageProject = storageSession ? projects[storageSession.projectId] : null;
  const storageFiles = useMemo(
    () => Object.keys(storageProject?.ws.files ?? {}).sort((a, b) => a.localeCompare(b)),
    [storageProject],
  );

  const saveFile = (name: string, content: string) => {
    if (!storageProject) return;
    const w = new Workspace(storageProject.ws);
    w.write(name, content);
    useWorkspace.getState().updateWS(storageProject.id, w.toJSON());
    setStorageMsg(`Saved ${name}`);
  };

  // write to the cache + open the system share sheet (Save to Files / Downloads /
  // Drive…) — used whenever the direct folder picker is unavailable or refused.
  const shareFallback = async (fileName: string, content: string, mime: string) => {
    const base = FS.cacheDirectory ?? FS.documentDirectory;
    if (!base) throw new Error('No storage available on this device.');
    const uri = base + fileName;
    await FS.writeAsStringAsync(uri, content);
    const available = await Sharing.isAvailableAsync();
    if (!available) throw new Error('Sharing is not available on this device.');
    await Sharing.shareAsync(uri, {
      dialogTitle: `Save ${fileName}`,
      mimeType: mime,
      UTI: 'public.plain-text',
    });
    setStorageMsg(`Share sheet opened for ${fileName} — choose Download or Save to Files.`);
  };

  const mimeFor = (name: string): string =>
    name.endsWith('.json') ? 'application/json' : name.endsWith('.png') ? 'image/png' : 'text/plain';

  const downloadFile = async (name: string, content: string) => {
    const safe = name.replace(/[\\/]/g, '_');
    const mime = mimeFor(safe);
    // 1) direct save into a folder the user picks (Storage Access Framework)
    try {
      const SAF = FS.StorageAccessFramework;
      const perm = await SAF.requestDirectoryPermissionsAsync();
      if (perm.granted) {
        let uri = await SAF.createFileAsync(perm.directoryUri, safe, mime).catch(() => null);
        if (!uri) {
          // some providers reject names with dots — retry without them
          uri = await SAF.createFileAsync(perm.directoryUri, safe.replace(/\./g, '_'), mime).catch(() => null);
        }
        if (uri) {
          await SAF.writeAsStringAsync(uri, content);
          setStorageMsg(`Saved ${safe} to the folder you picked.`);
          Alert.alert('Downloaded', `${safe} was saved to the folder you selected.`);
          return;
        }
      } else {
        setStorageMsg('Folder access denied — trying the share sheet instead…');
      }
    } catch (e: any) {
      setStorageMsg(`Direct save failed (${e?.message ?? e}) — trying the share sheet…`);
    }
    // 2) fallback: share sheet
    try {
      await shareFallback(safe, content, mime);
    } catch (e: any) {
      const msg = e?.message ?? String(e);
      setStorageMsg(`Download failed: ${msg}`);
      Alert.alert('Download failed', msg);
    }
  };

  const downloadAll = async () => {
    if (!storageProject || !storageSession) return;
    const base = `alter-session-${storageSession.title.replace(/[^\w.-]+/g, '-').slice(0, 40) || 'files'}`;
    const json = JSON.stringify(storageProject.ws.files, null, 2);
    // 1) direct folder save
    try {
      const SAF = FS.StorageAccessFramework;
      const perm = await SAF.requestDirectoryPermissionsAsync();
      if (perm.granted) {
        let uri = await SAF.createFileAsync(perm.directoryUri, `${base}.json`, 'application/json').catch(() => null);
        if (!uri) {
          uri = await SAF.createFileAsync(perm.directoryUri, `${base}-backup`, 'application/json').catch(() => null);
        }
        if (uri) {
          await SAF.writeAsStringAsync(uri, json);
          setStorageMsg(`Saved ${base}.json (${storageFiles.length} files).`);
          Alert.alert('Downloaded', `${base}.json (${storageFiles.length} files) was saved to the folder you selected.`);
          return;
        }
      } else {
        setStorageMsg('Folder access denied — trying the share sheet instead…');
      }
    } catch (e: any) {
      setStorageMsg(`Direct save failed (${e?.message ?? e}) — trying the share sheet…`);
    }
    // 2) fallback: share sheet
    try {
      await shareFallback(`${base}.json`, json, 'application/json');
    } catch (e: any) {
      const msg = e?.message ?? String(e);
      setStorageMsg(`Download failed: ${msg}`);
      Alert.alert('Download failed', msg);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      {/* header */}
      <View style={styles.header}>
        <View>
          <Text style={[styles.kicker, { color: p.faint }]}>ALTER CODEX</Text>
          <Text style={[styles.title, { color: p.text }]}>Sessions</Text>
        </View>
      </View>

      {showOnboarding && (
        <Glass radius={R.lg} glow style={{ marginHorizontal: 14, marginBottom: 6 }} contentStyle={styles.onboard}>
          <View style={[styles.onboardBadge, { backgroundColor: p.accentSoft }]}>
            <Icon name="sparkles" size={17} color={p.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: p.text, fontSize: 14.5, fontWeight: '800' }}>Get started in30 seconds</Text>
            {[
              { step: '1', text: 'Open Settings and paste your OpenRouter API key' },
              { step: '2', text: 'Pick a model — tool-capable ones are first' },
              { step: '3', text: 'Tap New Session and ask the agent to build something' },
            ].map((row) => (
              <View key={row.step} style={styles.onboardRow}>
                <View style={[styles.onboardStep, { borderColor: p.accent }]}>
                  <Text style={{ color: p.accent, fontSize: 10.5, fontWeight: '800' }}>{row.step}</Text>
                </View>
                <Text style={{ color: p.sub, fontSize: 12.5, flex: 1, lineHeight: 17 }}>{row.text}</Text>
              </View>
            ))}
            <Pressable onPress={dismissOnboarding} style={[styles.onboardBtn, { backgroundColor: p.accent }]}>
              <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13.5 }}>Got it</Text>
            </Pressable>
          </View>
        </Glass>
      )}

      {!apiKey && (
        <Glass radius={R.md} style={{ marginHorizontal: 14, marginBottom: 4 }} contentStyle={styles.notice}>
          <Icon name="key" size={14} color={p.yellow} />
          <Text style={{ color: p.sub, fontSize: 12.5, flex: 1, lineHeight: 17 }}>
            Add your OpenRouter key in Settings to start — openrouter.ai/keys
          </Text>
        </Glass>
      )}

      <FlatList
        data={sorted}
        keyExtractor={(s) => s.id}
        contentContainerStyle={{ padding: 14, paddingBottom: 170 }}
        ListEmptyComponent={
          <Text style={{ color: p.faint, textAlign: 'center', marginTop: 60, fontSize: 13.5 }}>
            No sessions yet — tap New Session to start one.
          </Text>
        }
        renderItem={({ item }) => {
          const proj = projects[item.projectId];
          return (
            <Pressable
              onPress={() => onOpen(item.id)}
              style={({ pressed }) => [{ opacity: pressed ? 0.85 : 1, marginBottom: 9 }]}
            >
              <Glass radius={R.lg} contentStyle={styles.card}>
                <View style={{ flex: 1 }}>
                  <View style={styles.cardTop}>
                    <Text style={{ color: p.text, fontSize: 14.5, fontWeight: '700', flex: 1 }} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text style={{ color: p.faint, fontSize: 11.5 }}>{timeAgo(item.updatedAt)}</Text>
                  </View>

                  <View style={styles.pathRow}>
                    <Icon name="folder-outline" size={11} color={p.accent} />
                    <Text style={[styles.path, { color: p.accent }]} numberOfLines={1}>
                      ~/p/{proj ? proj.name : 'workspace'}
                    </Text>
                  </View>

                  <View style={styles.cardBottom}>
                    <View style={styles.metaRow}>
                      <Text style={[styles.mono, { color: p.sub }]} numberOfLines={1}>
                        {shortModel(item.model)}
                      </Text>
                      <Text style={{ color: p.faint, fontSize: 11.5 }}>
                        · {((item.usageP + item.usageC) / 1000).toFixed(1)}k tok
                      </Text>
                      {item.cost > 0 && (
                        <Text style={{ color: p.faint, fontSize: 11.5 }}>· ${item.cost.toFixed(4)}</Text>
                      )}
                    </View>
                    <View style={[styles.statusTag, { borderColor: p.glassBorder }]}>
                      <Text style={{ color: p.sub, fontSize: 10, fontWeight: '700' }}>{item.mode}</Text>
                    </View>
                  </View>
                </View>
                <Pressable onPress={() => setMenuFor(item.id)} hitSlop={12} style={styles.dots}>
                  <Icon name="ellipsis-horizontal" size={17} color={p.sub} />
                </Pressable>
              </Glass>
            </Pressable>
          );
        }}
      />

      {/* floating action bar — New Session + Sort */}
      <View style={[styles.footerWrap, { bottom: 96 + insets.bottom }]} pointerEvents="box-none">
        <Glass radius={R.xl} strong glow contentStyle={styles.footerBar}>
          <Pressable
            onPress={() => onOpen(createSession())}
            style={({ pressed }) => [styles.newBtn, { backgroundColor: p.accent, opacity: pressed ? 0.85 : 1 }]}
          >
            <Icon name="add" size={16} color="#fff" />
            <Text style={styles.newBtnText}>New Session</Text>
          </Pressable>
          <Pressable
            onPress={() => setSortBy((s) => (s === 'time' ? 'name' : 'time'))}
            style={({ pressed }) => [styles.sortBtn, { borderColor: p.glassBorder, opacity: pressed ? 0.7 : 1 }]}
          >
            <Icon name="swap-horizontal" size={15} color={p.sub} />
            <Text style={{ color: p.sub, fontSize: 12.5, fontWeight: '700' }}>
              {sortBy === 'time' ? 'Time' : 'Name'}
            </Text>
          </Pressable>
        </Glass>
      </View>

      {/* card menu */}
      <Modal visible={!!menuFor} transparent animationType="fade" onRequestClose={() => setMenuFor(null)}>
        <Pressable style={styles.backdrop} onPress={() => setMenuFor(null)}>
          <Glass radius={22} strong glow contentStyle={styles.menu}>
            <Text style={{ color: p.text, fontWeight: '700', fontSize: 15, marginBottom: 12 }} numberOfLines={1}>
              {menuFor ? sessions[menuFor]?.title : ''}
            </Text>
            <MenuItem
              icon="arrow-forward-circle-outline"
              label="Open"
              onPress={() => {
                if (menuFor) onOpen(menuFor);
                setMenuFor(null);
              }}
            />
            <MenuItem
              icon="folder-open-outline"
              label="Storage"
              onPress={() => {
                setStorageMsg(null);
                setStorageFor(menuFor);
                setMenuFor(null);
              }}
            />
            <MenuItem
              icon="git-branch"
              label="Fork session"
              onPress={() => {
                const id = menuFor ? fork(menuFor) : undefined;
                setMenuFor(null);
                if (id) onOpen(id);
              }}
            />
            <MenuItem
              icon="trash-outline"
              label="Delete"
              danger
              onPress={() => {
                if (!menuFor) return;
                const id = menuFor;
                setMenuFor(null);
                Alert.alert('Delete session?', 'Its private storage is removed too. This cannot be undone.', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Delete', style: 'destructive', onPress: () => removeSession(id) },
                ]);
              }}
            />
          </Glass>
        </Pressable>
      </Modal>

      {/* session storage — files, edit, download */}
      <Modal visible={!!storageFor} animationType="slide" onRequestClose={() => setStorageFor(null)}>
        <View style={{ flex: 1, backgroundColor: p.bg }}>
          <View style={[styles.header, { paddingTop: PAD_TOP + 6 }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.kicker, { color: p.faint }]}>SESSION STORAGE</Text>
              <Text style={[styles.title, { color: p.text, fontSize: 20 }]} numberOfLines={1}>
                {storageSession?.title ?? ''}
              </Text>
              <Text style={{ color: p.accent, fontSize: 12, fontFamily: mono, marginTop: 2 }} numberOfLines={1}>
                ~/p/{storageProject?.name ?? ''}
              </Text>
            </View>
            <IconButton name="close" tone="accent" size={34} iconSize={17} onPress={() => setStorageFor(null)} />
          </View>

          <FlatList
            data={storageFiles}
            keyExtractor={(f) => f}
            contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 40 }}
            ListEmptyComponent={
              <Text style={{ color: p.faint, textAlign: 'center', marginTop: 50, fontSize: 13.5 }}>
                No files yet — ask the agent to create some.
              </Text>
            }
            ListFooterComponent={
              storageFiles.length > 0 ? (
                <Pressable
                  onPress={downloadAll}
                  style={({ pressed }) => [
                    styles.dlAllBtn,
                    { borderColor: p.glassBorder, backgroundColor: pressed ? p.accentSoft : p.glassTint },
                  ]}
                >
                  <Icon name="download-outline" size={15} color={p.accent} />
                  <Text style={{ color: p.accent, fontSize: 13, fontWeight: '700' }}>
                    Download all ({storageFiles.length} files as JSON)
                  </Text>
                </Pressable>
              ) : undefined
            }
            renderItem={({ item }) => (
              <Pressable
                onPress={() => setEditing({ name: item, content: storageProject?.ws.files[item] ?? '' })}
                style={({ pressed }) => [
                  styles.fileRow,
                  { borderColor: p.glassBorder, backgroundColor: pressed ? p.accentSoft : p.glassTint },
                ]}
              >
                <Icon
                  name={item.endsWith('/') ? 'folder' : 'document-text-outline'}
                  size={15}
                  color={p.accent}
                />
                <Text style={{ color: p.text, fontSize: 13.5, flex: 1, fontFamily: mono }} numberOfLines={1}>
                  {item}
                </Text>
                <Pressable
                  onPress={() => downloadFile(item, storageProject?.ws.files[item] ?? '')}
                  hitSlop={10}
                  style={styles.fileDl}
                >
                  <Icon name="download-outline" size={16} color={p.sub} />
                </Pressable>
              </Pressable>
            )}
          />

          {storageMsg && (
            <Text
              style={{ color: p.sub, fontSize: 12, textAlign: 'center', paddingBottom: 24, paddingHorizontal: 20 }}
              numberOfLines={2}
            >
              {storageMsg}
            </Text>
          )}
        </View>
      </Modal>

      {/* file editor */}
      <Modal visible={!!editing} animationType="slide" onRequestClose={() => setEditing(null)}>
        <View style={{ flex: 1, backgroundColor: p.bg }}>
          <View style={[styles.header, { paddingTop: PAD_TOP + 6 }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.kicker, { color: p.faint }]}>EDIT FILE</Text>
              <Text style={{ color: p.text, fontSize: 15, fontWeight: '700', marginTop: 3 }} numberOfLines={1}>
                {editing?.name ?? ''}
              </Text>
            </View>
            <IconButton name="close" tone="accent" size={34} iconSize={17} onPress={() => setEditing(null)} />
          </View>
          <TextInput
            style={[styles.editor, { color: p.text, borderColor: p.glassBorder }]}
            value={editing?.content ?? ''}
            onChangeText={(v) => setEditing((e) => (e ? { ...e, content: v } : e))}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            placeholder="file content"
            placeholderTextColor={p.faint}
          />
          <View style={styles.editorBar}>
            <Pressable
              onPress={() => {
                if (editing) downloadFile(editing.name, editing.content);
              }}
              style={({ pressed }) => [styles.editorBtn, { borderColor: p.glassBorder, opacity: pressed ? 0.7 : 1 }]}
            >
              <Icon name="download-outline" size={15} color={p.sub} />
              <Text style={{ color: p.sub, fontSize: 13, fontWeight: '700' }}>Download</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                if (editing) saveFile(editing.name, editing.content);
                setEditing(null);
              }}
              style={({ pressed }) => [styles.editorBtn, { backgroundColor: p.accent, opacity: pressed ? 0.85 : 1 }]}
            >
              <Icon name="checkmark" size={15} color="#fff" />
              <Text style={{ color: '#fff', fontSize: 13, fontWeight: '700' }}>Save</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function MenuItem({
  icon,
  label,
  onPress,
  danger,
}: {
  icon: import('../glass').IconName;
  label: string;
  onPress(): void;
  danger?: boolean;
}) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.menuItem, { backgroundColor: pressed ? p.accentSoft : 'transparent' }]}
    >
      <Icon name={icon} size={17} color={danger ? p.red : p.text} />
      <Text style={{ color: danger ? p.red : p.text, fontSize: 14.5, fontWeight: '600', flex: 1 }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: PAD_TOP,
    paddingBottom: 10,
  },
  kicker: { fontSize: 10, fontWeight: '800', letterSpacing: 1.6 },
  title: { fontSize: 26, fontWeight: '800', marginTop: 3 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 6 },
  onboard: { flexDirection: 'row', gap: 12, paddingHorizontal: 15, paddingVertical: 15 },
  onboardBadge: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  onboardRow: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 9 },
  onboardStep: { width: 21, height: 21, borderRadius: 11, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  onboardBtn: { borderRadius: 12, paddingVertical: 11, alignItems: 'center', marginTop: 13 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 15, paddingVertical: 13 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pathRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 5 },
  path: { fontSize: 11.5, fontFamily: mono, flex: 1 },
  cardBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, gap: 8 },
  metaRow: { flexDirection: 'row', gap: 5, alignItems: 'center', flex: 1 },
  mono: { fontFamily: mono, fontSize: 11.5 },
  statusTag: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 3 },
  dots: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  footerWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  footerBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
  newBtn: { flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 14, paddingHorizontal: 18, paddingVertical: 11 },
  newBtnText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, borderWidth: 1 },
  backdrop: { flex: 1, backgroundColor: 'rgba(2,5,12,0.55)', justifyContent: 'center', padding: 32 },
  menu: { padding: 16 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 11, borderRadius: R.sm, paddingVertical: 12, paddingHorizontal: 10, marginBottom: 3 },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, marginBottom: 7 },
  fileDl: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  dlAllBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderRadius: 12, paddingVertical: 13, marginTop: 6 },
  editor: {
    flex: 1,
    margin: 14,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    fontSize: 13,
    fontFamily: mono,
    textAlignVertical: 'top',
  },
  editorBar: { flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingBottom: 20 },
  editorBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 13, paddingVertical: 13, borderWidth: 1 },
});
