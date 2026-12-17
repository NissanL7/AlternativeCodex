// Skills screen — built-in + project SKILL.md files (Codex/OpenCode standard).

import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { allSkills, type Skill } from '../../engine/skills';
import { normalizePath } from '../../engine/workspace';
import { useWorkspace } from '../../store/workspaceStore';
import { mono, radius, usePalette } from '../theme';

export default function SkillsScreen() {
  const p = usePalette();
  const projects = useWorkspace((s) => s.projects);
  const activeId = useWorkspace((s) => s.activeId);
  const updateWS = useWorkspace((s) => s.updateWS);
  const project = projects[activeId] ?? Object.values(projects)[0];

  const skills = project ? allSkills(project.ws.files) : [];
  const [open, setOpen] = useState<string | null>(null);
  const [creator, setCreator] = useState({ visible: false, id: '', description: '', body: '' });

  if (!project) return null;

  const create = () => {
    const id = creator.id.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
    if (!id) return;
    const path = normalizePath(`skills/${id}/SKILL.md`);
    const raw = `---\nname: ${id}\ndescription: ${creator.description.trim()}\n---\n\n${creator.body.trim() || '# ' + id + '\n\nDescribe how the agent should perform this task.'}\n`;
    const files = { ...project.ws.files, [path]: raw };
    updateWS(project.id, { ...project.ws, files });
    setCreator({ visible: false, id: '', description: '', body: '' });
    setOpen(id);
  };

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <View style={[styles.header, { borderBottomColor: p.border, backgroundColor: p.bg2 }]}>
        <Text style={{ color: p.text, fontWeight: '700', fontSize: 16 }}>📚 Skills</Text>
        <Pressable onPress={() => setCreator({ visible: true, id: '', description: '', body: '' })} style={[styles.add, { borderColor: p.border }]}>
          <Text style={{ color: p.accent, fontWeight: '700', fontSize: 14 }}>+ New</Text>
        </Pressable>
      </View>

      <Text style={{ color: p.sub, fontSize: 12, paddingHorizontal: 16, paddingTop: 12, lineHeight: 17 }}>
        Reusable instruction packs (SKILL.md). The model loads one with load_skill when a task matches its description.
        Project skills live in <Text style={{ fontFamily: mono, color: p.purple }}>skills/&lt;id&gt;/SKILL.md</Text>.
      </Text>

      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 110 }}>
        {skills.map((s) => {
          const isOpen = open === s.id;
          return (
            <Pressable
              key={s.id}
              onPress={() => setOpen(isOpen ? null : s.id)}
              style={[styles.card, { borderColor: isOpen ? p.accent : p.border, backgroundColor: p.card }]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ color: p.text, fontWeight: '700', fontSize: 14.5, flex: 1 }}>
                  {s.source === 'builtin' ? '内置 ' : '📁 '}
                  {s.name}
                </Text>
                <View style={[styles.badge, { borderColor: s.source === 'builtin' ? p.purple : p.green }]}>
                  <Text style={{ color: s.source === 'builtin' ? p.purple : p.green, fontSize: 10, fontWeight: '700' }}>
                    {s.source}
                  </Text>
                </View>
                <Text style={{ color: p.sub, fontSize: 12 }}>{isOpen ? '▾' : '▸'}</Text>
              </View>
              <Text style={{ color: p.sub, fontSize: 12.5, marginTop: 5, lineHeight: 17 }} numberOfLines={isOpen ? undefined : 2}>
                {s.description}
              </Text>
              {isOpen && (
                <View style={[styles.body, { borderTopColor: p.border }]}>
                  <Text selectable style={{ color: p.text, fontSize: 13, lineHeight: 19 }}>
                    {s.body.trim()}
                  </Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </ScrollView>

      <Modal visible={creator.visible} transparent animationType="fade" onRequestClose={() => setCreator({ ...creator, visible: false })}>
        <Pressable style={styles.backdrop} onPress={() => setCreator({ ...creator, visible: false })}>
          <View style={[styles.menu, { backgroundColor: p.card, borderColor: p.border }]}>
            <Text style={{ color: p.text, fontWeight: '700', fontSize: 16, marginBottom: 12 }}>New skill</Text>
            <TextInput
              value={creator.id}
              onChangeText={(v) => setCreator({ ...creator, id: v })}
              placeholder="id (e.g. api-design)"
              placeholderTextColor={p.sub}
              autoCapitalize="none"
              autoCorrect={false}
              style={[styles.input, { backgroundColor: p.bg2, borderColor: p.border, color: p.text }]}
            />
            <TextInput
              value={creator.description}
              onChangeText={(v) => setCreator({ ...creator, description: v })}
              placeholder="one-line description (when should the agent use it?)"
              placeholderTextColor={p.sub}
              style={[styles.input, { backgroundColor: p.bg2, borderColor: p.border, color: p.text }]}
            />
            <TextInput
              value={creator.body}
              onChangeText={(v) => setCreator({ ...creator, body: v })}
              placeholder={'markdown instructions…\n\n# My skill\n1. Step one\n2. Step two'}
              placeholderTextColor={p.sub}
              multiline
              style={[styles.input, { backgroundColor: p.bg2, borderColor: p.border, color: p.text, height: 150, textAlignVertical: 'top', fontFamily: mono, fontSize: 12.5 }]}
            />
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
              <Pressable onPress={() => setCreator({ ...creator, visible: false })} style={[styles.btn, { borderColor: p.border }]}>
                <Text style={{ color: p.text }}>Cancel</Text>
              </Pressable>
              <Pressable onPress={create} style={[styles.btn, { backgroundColor: p.accent, borderColor: p.accent }]}>
                <Text style={{ color: p.accentText, fontWeight: '600' }}>Create skill</Text>
              </Pressable>
            </View>
            <Text style={{ color: p.sub, fontSize: 11, marginTop: 10 }}>
              saved as skills/{creator.id || '<id>'}/SKILL.md in this project
            </Text>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 50,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  add: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  card: { borderWidth: 1, borderRadius: radius, padding: 13, marginBottom: 9 },
  badge: { borderWidth: 1, borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1 },
  body: { borderTopWidth: 1, marginTop: 10, paddingTop: 10 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 24 },
  menu: { borderRadius: 14, borderWidth: 1, padding: 16 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, marginBottom: 9 },
  btn: { flex: 1, borderWidth: 1, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
});
