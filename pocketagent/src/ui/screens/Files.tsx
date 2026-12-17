// Files — glass rows, pinned AGENTS.md, viewer with checkpoint diff, undo/redo.

import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Workspace } from '../../engine/workspace';
import { redoLastChange, undoLastChange } from '../../store/runner';
import { useWorkspace } from '../../store/workspaceStore';
import { mono, PAD_TOP, R, usePalette } from '../theme';
import { Glass, Icon, IconButton } from '../glass';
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
  const [newFile, setNewFile] = useState({ visible: false, path: '', content: '' });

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
      /* keep open */
    }
  };

  const current = viewer ? ws.files[viewer.path] : undefined;
  const prev = viewer ? new Workspace(ws).previousVersion(viewer.path) : null;

  if (!project) return null;

  return (
    <View style={{ flex: 1 }}>
      {/* header */}
      <Glass radius={0} strong intensity={60} style={styles.headerGlass} contentStyle={styles.header}>
        <View style={styles.headerTop}>
          <Pressable onPress={() => setSwitcher(true)} style={styles.projectBtn}>
            <Icon name="folder-open" size={17} color={p.accent} />
            <Text style={{ color: p.text, fontWeight: '800', fontSize: 16.5 }}>{project.name}</Text>
            <Icon name="chevron-down" size={14} color={p.sub} />
          </Pressable>
          <View style={{ flexDirection: 'row', gap: 7 }}>
            <IconButton name="arrow-undo" size={33} iconSize={16} onPress={() => undoLastChange(project.id)} />
            <IconButton name="arrow-redo" size={33} iconSize={16} onPress={() => redoLastChange(project.id)} />
            <IconButton
              name="add"
              tone="accent"
              size={33}
              iconSize={17}
              onPress={() => setNewFile({ visible: true, path: '', content: '' })}
            />
          </View>
        </View>
        <Text style={{ color: p.faint, fontSize: 11.5, marginTop: 7 }}>
          {paths.length} files · {ws.history.length} checkpoints
        </Text>
      </Glass>

      <ScrollView contentContainerStyle={{ padding: 13, paddingBottom: 170 }}>
        {ws.files['AGENTS.md'] !== undefined && (
          <Pressable onPress={() => open('AGENTS.md')} style={{ marginBottom: 8 }}>
            <Glass radius={R.md} contentStyle={[styles.row, { paddingVertical: 12 }]}>
              <View style={[styles.pinIcon, { backgroundColor: p.accentSoft }]}>
                <Icon name="document-text" size={14} color={p.accent} />
              </View>
              <Text style={{ color: p.accent, fontWeight: '700', fontSize: 14, flex: 1 }}>AGENTS.md</Text>
              <Text style={{ color: p.faint, fontSize: 10.5 }}>instructions</Text>
            </Glass>
          </Pressable>
        )}

        {paths
          .filter((f) => f !== 'AGENTS.md')
          .map((f) => {
            const size = ws.files[f].length;
            const isDir = false;
            return (
              <Pressable key={f} onPress={() => open(f)} style={({ pressed }) => [{ opacity: pressed ? 0.8 : 1, marginBottom: 6 }]}>
                <Glass radius={R.md} contentStyle={styles.row}>
                  <Icon name={isDir ? 'folder' : 'document-outline'} size={15} color={p.sub} />
                  <Text style={{ color: p.text, fontSize: 13.5, flex: 1, fontFamily: mono }} numberOfLines={1}>
                    {f}
                  </Text>
                  {size > 1024 && (
                    <Text style={{ color: p.faint, fontSize: 10.5, fontFamily: mono }}>{(size / 1024).toFixed(1)}k</Text>
                  )}
                </Glass>
              </Pressable>
            );
          })}

        {paths.length === 0 && (
          <View style={styles.empty}>
            <Icon name="document-outline" size={34} color={p.faint} />
            <Text style={{ color: p.faint, fontSize: 13.5, marginTop: 10 }}>Empty workspace</Text>
          </View>
        )}
      </ScrollView>

      {/* viewer */}
      <Modal visible={!!viewer} animationType="slide" onRequestClose={() => setViewer(null)}>
        <View style={{ flex: 1, backgroundColor: p.bg }}>
          <Glass radius={0} strong intensity={60} style={styles.headerGlass} contentStyle={styles.viewerHeader}>
            <Pressable onPress={() => setViewer(null)} hitSlop={10} style={styles.backBtn}>
              <Icon name="chevron-back" size={21} color={p.accent} />
              <Text style={{ color: p.accent, fontSize: 14, fontWeight: '600' }}>Files</Text>
            </Pressable>
            <Text style={{ color: p.text, fontWeight: '700', fontSize: 13.5, flex: 1, textAlign: 'center', fontFamily: mono }} numberOfLines={1}>
              {viewer?.path}
            </Text>
            <View style={{ width: 78 }} />
          </Glass>

          <View style={styles.tabs}>
            <Tab label="Content" on={viewer?.tab === 'content'} onPress={() => setViewer((v) => v && { ...v, tab: 'content' })} />
            <Tab
              label={prev ? 'Diff' : 'No diff yet'}
              on={viewer?.tab === 'diff'}
              onPress={() => setViewer((v) => v && { ...v, tab: 'diff' })}
            />
          </View>

          {viewer?.tab === 'content' ? (
            <ScrollView contentContainerStyle={{ padding: 15, paddingBottom: 60 }}>
              <Text selectable style={{ color: p.text, fontFamily: mono, fontSize: 12.5, lineHeight: 19.5 }}>
                {current ?? '(missing)'}
              </Text>
            </ScrollView>
          ) : prev ? (
            <DiffView before={prev.content} after={current ?? ''} />
          ) : (
            <View style={{ padding: 24, alignItems: 'center', gap: 10 }}>
              <Icon name="git-commit-outline" size={30} color={p.faint} />
              <Text style={{ color: p.faint, fontSize: 13, textAlign: 'center', lineHeight: 19 }}>
                No earlier checkpoint for this file yet. Diff appears after the agent edits it or after an undo.
              </Text>
            </View>
          )}
        </View>
      </Modal>

      {/* project switcher */}
      <Modal visible={switcher} transparent animationType="fade" onRequestClose={() => setSwitcher(false)}>
        <Pressable style={styles.backdrop} onPress={() => setSwitcher(false)}>
          <Glass radius={22} strong glow contentStyle={styles.menu}>
            <Text style={{ color: p.text, fontWeight: '700', fontSize: 15, marginBottom: 10 }}>Projects</Text>
            {Object.values(projects).map((pr) => (
              <Pressable
                key={pr.id}
                onPress={() => {
                  setActive(pr.id);
                  setSwitcher(false);
                }}
                style={styles.menuItem}
              >
                <Icon name={pr.id === activeId ? 'radio-button-on' : 'folder-outline'} size={16} color={pr.id === activeId ? p.accent : p.sub} />
                <Text style={{ color: pr.id === activeId ? p.accent : p.text, fontSize: 14.5, flex: 1, fontWeight: '600' }}>
                  {pr.name}
                </Text>
                {Object.keys(projects).length > 1 && (
                  <Pressable
                    onPress={() => {
                      removeProject(pr.id);
                      setSwitcher(false);
                    }}
                    hitSlop={10}
                  >
                    <Icon name="trash-outline" size={15} color={p.red} />
                  </Pressable>
                )}
              </Pressable>
            ))}
            <Pressable
              onPress={() => {
                createProject('project-' + Math.floor(Math.random() * 900 + 100));
                setSwitcher(false);
              }}
              style={[styles.menuItem, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: p.glassBorder, marginTop: 6, paddingTop: 13 }]}
            >
              <Icon name="add-circle-outline" size={16} color={p.accent} />
              <Text style={{ color: p.accent, fontSize: 14.5, fontWeight: '700', flex: 1 }}>New project</Text>
            </Pressable>
          </Glass>
        </Pressable>
      </Modal>

      {/* new file */}
      <Modal visible={newFile.visible} transparent animationType="fade" onRequestClose={() => setNewFile({ ...newFile, visible: false })}>
        <Pressable style={styles.backdrop} onPress={() => setNewFile({ ...newFile, visible: false })}>
          <Glass radius={22} strong glow contentStyle={styles.menu}>
            <Text style={{ color: p.text, fontWeight: '700', fontSize: 15, marginBottom: 12 }}>New file</Text>
            <TextInput
              value={newFile.path}
              onChangeText={(v) => setNewFile({ ...newFile, path: v })}
              placeholder="path — e.g. src/utils.js"
              placeholderTextColor={p.faint}
              autoCapitalize="none"
              autoCorrect={false}
              style={[styles.input, { color: p.text, backgroundColor: p.code, borderColor: p.glassBorder }]}
            />
            <TextInput
              value={newFile.content}
              onChangeText={(v) => setNewFile({ ...newFile, content: v })}
              placeholder="content"
              placeholderTextColor={p.faint}
              multiline
              style={[styles.input, { color: p.text, backgroundColor: p.code, borderColor: p.glassBorder, height: 104, textAlignVertical: 'top', fontFamily: mono, fontSize: 12.5 }]}
            />
            <View style={{ flexDirection: 'row', gap: 9, marginTop: 4 }}>
              <Pressable
                onPress={() => setNewFile({ visible: false, path: '', content: '' })}
                style={[styles.dialogBtn, { borderColor: p.glassBorder, backgroundColor: p.glassTint }]}
              >
                <Text style={{ color: p.text, fontWeight: '600' }}>Cancel</Text>
              </Pressable>
              <Pressable onPress={saveNewFile} style={[styles.dialogBtn, { backgroundColor: p.accent, borderColor: p.accent }]}>
                <Text style={{ color: '#fff', fontWeight: '700' }}>Create</Text>
              </Pressable>
            </View>
          </Glass>
        </Pressable>
      </Modal>
    </View>
  );
}

function Tab({ label, on, onPress }: { label: string; on: boolean; onPress(): void }) {
  const p = usePalette();
  return (
    <Pressable onPress={onPress} style={[styles.tab, { borderBottomColor: on ? p.accent : 'transparent' }]}>
      <Text style={{ color: on ? p.accent : p.faint, fontWeight: on ? '700' : '500', fontSize: 13.5 }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  headerGlass: { borderRadius: 0, marginBottom: 2 },
  header: { paddingHorizontal: 16, paddingTop: PAD_TOP, paddingBottom: 12 },
  headerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  projectBtn: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 13, paddingVertical: 11.5 },
  pinIcon: { width: 27, height: 27, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', marginTop: 70 },
  viewerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 13, paddingTop: PAD_TOP, paddingBottom: 11 },
  backBtn: { flexDirection: 'row', alignItems: 'center', width: 78, gap: 1 },
  tabs: { flexDirection: 'row' },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 13, borderBottomWidth: 2 },
  backdrop: { flex: 1, backgroundColor: 'rgba(2,5,12,0.55)', justifyContent: 'center', padding: 28 },
  menu: { padding: 18 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 10 },
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: R.sm, paddingHorizontal: 13, paddingVertical: 11, fontSize: 14, marginBottom: 9 },
  dialogBtn: { flex: 1, borderWidth: 1, borderRadius: R.sm, paddingVertical: 12, alignItems: 'center' },
});
