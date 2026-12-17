// Files screen — project workspace: tree, viewer, diff vs checkpoint, undo/redo.

import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Workspace } from '../../engine/workspace';
import { redoLastChange, undoLastChange } from '../../store/runner';
import { useWorkspace } from '../../store/workspaceStore';
import { mono, radius, usePalette } from '../theme';
import DiffView from '../components/DiffView';

type Viewer = { path: string; tab: 'content' | 'diff' } | null;

export default function FilesScreen() {
  const p = usePalette();
  const projects = useWorkspace((s) => s.projects);
  const activeId = useWorkspace((s) => s.activeId);
  const setActive = useWorkspace((s) => s.setActive);
  const updateWS = useWorkspace((s) => s.updateWS);
  const createProject = useWorkspace((s) => s.createProject);
  const removeProject = useWorkspace((s) => s.removeProject);

  const project = projects[activeId] ?? Object.values(projects)[0];
  const [viewer, setViewer] = useState<Viewer>(null);
  const [switcher, setSwitcher] = useState(false);
  const [newFile, setNewFile] = useState<{ visible: boolean; path: string; content: string }>({
    visible: false,
    path: '',
    content: '',
  });

  const ws = project?.ws ?? { files: {}, history: [], future: [] };
  const paths = useMemo(() => Object.keys(ws.files).sort((a, b) => a.localeCompare(b)), [ws.files]);

  const open = (path: string) => setViewer({ path, tab: 'content' });

  const saveNewFile = () => {
    const w = new Workspace(ws);
    try {
      w.write(newFile.path, newFile.content);
      updateWS(project.id, w.toJSON());
      setNewFile({ visible: false, path: '', content: '' });
    } catch {
      /* keep modal open on error */
    }
  };

  const undo = () => undoLastChange(project.id);
  const redo = () => redoLastChange(project.id);

  const current = viewer ? ws.files[viewer.path] : undefined;
  const prev = viewer ? new Workspace(ws).previousVersion(viewer.path) : null;

  if (!project) return null;

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      {/* header */}
      <View style={[styles.header, { borderBottomColor: p.border, backgroundColor: p.bg2 }]}>
        <View style={styles.headerTop}>
          <Pressable onPress={() => setSwitcher(true)} style={styles.projectBtn}>
            <Text style={{ color: p.text, fontWeight: '700', fontSize: 15 }}>📁 {project.name}</Text>
            <Text style={{ color: p.accent, fontSize: 12 }}> ▾</Text>
          </Pressable>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable onPress={undo} style={[styles.iconBtn, { borderColor: p.border }]}>
              <Text style={{ color: p.text, fontSize: 15 }}>↩</Text>
            </Pressable>
            <Pressable onPress={redo} style={[styles.iconBtn, { borderColor: p.border }]}>
              <Text style={{ color: p.text, fontSize: 15 }}>↪</Text>
            </Pressable>
            <Pressable
              onPress={() => setNewFile({ visible: true, path: '', content: '' })}
              style={[styles.iconBtn, { borderColor: p.border }]}
            >
              <Text style={{ color: p.accent, fontSize: 16, fontWeight: '600' }}>+</Text>
            </Pressable>
          </View>
        </View>
        <View style={styles.stats}>
          <Text style={{ color: p.sub, fontSize: 11.5 }}>
            {paths.length} files · {ws.history.length} checkpoints · undo restores the previous state
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: 110 }}>
        {/* AGENTS.md pinned */}
        {ws.files['AGENTS.md'] !== undefined && (
          <Pressable onPress={() => open('AGENTS.md')} style={[styles.row, { borderColor: p.accent, backgroundColor: 'rgba(47,129,247,0.08)' }]}>
            <Text style={{ fontSize: 14 }}>📝</Text>
            <Text style={{ color: p.accent, fontWeight: '700', fontSize: 14, flex: 1 }}>AGENTS.md</Text>
            <Text style={{ color: p.sub, fontSize: 11 }}>project instructions</Text>
          </Pressable>
        )}

        {paths
          .filter((f) => f !== 'AGENTS.md')
          .map((f) => (
            <Pressable key={f} onPress={() => open(f)} style={[styles.row, { borderColor: p.border, backgroundColor: p.card }]}>
              <Text style={{ fontSize: 13 }}>{f.endsWith('/') ? '📁' : '📄'}</Text>
              <Text style={{ color: p.text, fontSize: 13.5, flex: 1, fontFamily: mono }} numberOfLines={1}>
                {f}
              </Text>
              <Text style={{ color: p.sub, fontSize: 10.5 }}>{(ws.files[f].length / 1024).toFixed(1)}k</Text>
            </Pressable>
          ))}

        {paths.length === 0 && (
          <Text style={{ color: p.sub, textAlign: 'center', marginTop: 50, fontSize: 14 }}>
            Empty workspace — ask the agent to create files, or tap +.
          </Text>
        )}
      </ScrollView>

      {/* viewer */}
      <Modal visible={!!viewer} animationType="slide" onRequestClose={() => setViewer(null)}>
        <View style={{ flex: 1, backgroundColor: p.bg }}>
          <View style={[styles.vHeader, { borderBottomColor: p.border, backgroundColor: p.bg2 }]}>
            <Pressable onPress={() => setViewer(null)} hitSlop={10}>
              <Text style={{ color: p.accent, fontSize: 16 }}>‹ Files</Text>
            </Pressable>
            <Text style={{ color: p.text, fontWeight: '700', fontSize: 13, flex: 1, textAlign: 'center' }} numberOfLines={1}>
              {viewer?.path}
            </Text>
            <View style={{ width: 60 }} />
          </View>

          <View style={styles.tabs}>
            <Tab label="Content" on={viewer?.tab === 'content'} onPress={() => setViewer((v) => v && { ...v, tab: 'content' })} />
            <Tab
              label={prev ? 'Diff (checkpoint)' : 'Diff (none)'}
              on={viewer?.tab === 'diff'}
              onPress={() => setViewer((v) => v && { ...v, tab: 'diff' })}
            />
          </View>

          {viewer?.tab === 'content' ? (
            <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 60 }}>
              <Text selectable style={{ color: p.text, fontFamily: mono, fontSize: 12.5, lineHeight: 19 }}>
                {current ?? '(missing)'}
              </Text>
            </ScrollView>
          ) : prev ? (
            <DiffView before={prev.content} after={current ?? ''} />
          ) : (
            <View style={{ padding: 20 }}>
              <Text style={{ color: p.sub, fontSize: 13.5, lineHeight: 20 }}>
                No earlier checkpoint for this file — diff appears after the agent edits it (or after an undo).
                {'\n\n'}
                Latest checkpoint: {ws.history.length ? ws.history[ws.history.length - 1].label : 'none yet'}
              </Text>
            </View>
          )}
        </View>
      </Modal>

      {/* project switcher */}
      <Modal visible={switcher} transparent animationType="fade" onRequestClose={() => setSwitcher(false)}>
        <Pressable style={styles.backdrop} onPress={() => setSwitcher(false)}>
          <View style={[styles.menu, { backgroundColor: p.card, borderColor: p.border }]}>
            <Text style={{ color: p.text, fontWeight: '700', marginBottom: 10 }}>Projects</Text>
            {Object.values(projects).map((pr) => (
              <Pressable
                key={pr.id}
                onPress={() => {
                  setActive(pr.id);
                  setSwitcher(false);
                }}
                style={styles.menuItem}
              >
                <Text style={{ color: pr.id === activeId ? p.accent : p.text, fontSize: 15 }}>
                  {pr.id === activeId ? '✓ ' : '📁 '}
                  {pr.name}
                </Text>
                {Object.keys(projects).length > 1 && (
                  <Pressable
                    onPress={() => {
                      removeProject(pr.id);
                      setSwitcher(false);
                    }}
                    hitSlop={8}
                  >
                    <Text style={{ color: p.red, fontSize: 13 }}>delete</Text>
                  </Pressable>
                )}
              </Pressable>
            ))}
            <Pressable
              onPress={() => {
                createProject('project-' + Math.floor(Math.random() * 900 + 100));
                setSwitcher(false);
              }}
              style={[styles.menuItem, { borderTopWidth: 1, borderTopColor: p.border, marginTop: 6, paddingTop: 12 }]}
            >
              <Text style={{ color: p.accent, fontSize: 15 }}>+ New project</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      {/* new file */}
      <Modal visible={newFile.visible} transparent animationType="fade" onRequestClose={() => setNewFile({ ...newFile, visible: false })}>
        <Pressable style={styles.backdrop} onPress={() => setNewFile({ ...newFile, visible: false })}>
          <View style={[styles.menu, { backgroundColor: p.card, borderColor: p.border }]}>
            <Text style={{ color: p.text, fontWeight: '700', marginBottom: 10 }}>New file</Text>
            <TextInput
              value={newFile.path}
              onChangeText={(v) => setNewFile({ ...newFile, path: v })}
              placeholder="path e.g. src/utils.js"
              placeholderTextColor={p.sub}
              autoCapitalize="none"
              autoCorrect={false}
              style={[styles.input, { backgroundColor: p.bg2, borderColor: p.border, color: p.text }]}
            />
            <TextInput
              value={newFile.content}
              onChangeText={(v) => setNewFile({ ...newFile, content: v })}
              placeholder="content (optional)"
              placeholderTextColor={p.sub}
              multiline
              style={[styles.input, { backgroundColor: p.bg2, borderColor: p.border, color: p.text, height: 110, textAlignVertical: 'top' }]}
            />
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <Pressable
                onPress={() => setNewFile({ visible: false, path: '', content: '' })}
                style={[styles.menuBtn, { borderColor: p.border }]}
              >
                <Text style={{ color: p.text }}>Cancel</Text>
              </Pressable>
              <Pressable onPress={saveNewFile} style={[styles.menuBtn, { backgroundColor: p.accent, borderColor: p.accent }]}>
                <Text style={{ color: p.accentText, fontWeight: '600' }}>Create</Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

function Tab({ label, on, onPress }: { label: string; on: boolean; onPress(): void }) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      style={[styles.tab, { borderBottomColor: on ? p.accent : 'transparent' }]}
    >
      <Text style={{ color: on ? p.accent : p.sub, fontWeight: on ? '700' : '500', fontSize: 13.5 }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { borderBottomWidth: 1, paddingTop: 50, paddingBottom: 8, paddingHorizontal: 14 },
  headerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  projectBtn: { flexDirection: 'row', alignItems: 'center' },
  stats: { marginTop: 5 },
  iconBtn: { borderWidth: 1, borderRadius: 8, width: 34, height: 32, alignItems: 'center', justifyContent: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 6,
  },
  vHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingTop: 50, paddingBottom: 10, borderBottomWidth: 1 },
  tabs: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#00000000' },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 11, borderBottomWidth: 2 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 28 },
  menu: { borderRadius: 14, borderWidth: 1, padding: 16 },
  menuItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 9 },
  menuBtn: { flex: 1, borderWidth: 1, borderRadius: 10, paddingVertical: 11, alignItems: 'center' },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, marginBottom: 8 },
});
