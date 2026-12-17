// Skills — BUILTIN vs MY SKILLS sections with glass cards. No emoji.


import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { allSkills, BUILTIN_SKILLS } from '../../engine/skills';
import { Workspace } from '../../engine/workspace';
import { useWorkspace } from '../../store/workspaceStore';
import { mono, PAD_TOP, R, usePalette } from '../theme';
import { Glass, Icon, IconButton } from '../glass';
import Markdown from '../components/Markdown';

export default function SkillsScreen() {
  const p = usePalette();
  const projects = useWorkspace((s) => s.projects);
  const activeId = useWorkspace((s) => s.activeId);
  const updateWS = useWorkspace((s) => s.updateWS);
  const project = projects[activeId] ?? Object.values(projects)[0];

  const builtin = BUILTIN_SKILLS;
  const my = useMemo(
    () => allSkills(project?.ws.files ?? {}).filter((s) => !builtin.some((b) => b.id === s.id)),
    [project?.ws.files, builtin],
  );
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ id: '', name: '', description: '', body: '' });
  const [q, setQ] = useState('');

  const matches = (s: { name: string; description: string; body: string }) =>
    !q || (s.name + ' ' + s.description + ' ' + s.body).toLowerCase().includes(q.toLowerCase());

  const listBuiltin = builtin.filter(matches);
  const listMy = my.filter(matches);

  const addSkill = () => {
    const id = form.id.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
    if (!id || !form.body.trim() || !project) return;
    const w = new Workspace(project.ws);
    const path = `skills/${id}/SKILL.md`;
    const fm = [
      '---',
      `name: ${form.name.trim() || id}`,
      `description: ${form.description.trim().replace(/"/g, "'")}`,
      '---',
      '',
      form.body,
    ].join('\n');
    w.write(path, fm, `create skill ${id}`);
    updateWS(project.id, w.toJSON());
    setForm({ id: '', name: '', description: '', body: '' });
    setShowAdd(false);
  };

  const removeSkill = (path: string | undefined) => {
    if (!path || !project) return;
    const w = new Workspace(project.ws);
    w.remove(path);
    updateWS(project.id, w.toJSON());
  };

  const renderSkill = (
    s: { id: string; name: string; description: string; body: string; source?: string; path?: string },
    builtinFlag: boolean,
  ) => {
    const open = expanded === s.id;
    return (
      <Glass key={s.id} radius={R.md} style={{ marginBottom: 8 }} contentStyle={{ paddingHorizontal: 14, paddingVertical: 12 }}>
        <Text
          onPress={() => setExpanded(open ? null : s.id)}
          style={{ color: p.text, fontWeight: '700', fontSize: 14.5 }}
        >
          {s.name}
        </Text>
        <Text style={{ color: p.sub, fontSize: 12.5, marginTop: 3, lineHeight: 17.5 }}>{s.description}</Text>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 9, alignItems: 'center' }}>
          <View
            style={[
              styles.badge,
              { borderColor: builtinFlag ? p.green : p.accent, backgroundColor: builtinFlag ? 'rgba(61,220,151,0.12)' : p.accentSoft },
            ]}
          >
            <Icon
              name={builtinFlag ? 'shield-checkmark' : 'person-circle-outline'}
              size={11}
              color={builtinFlag ? p.green : p.accent}
            />
            <Text style={{ color: builtinFlag ? p.green : p.accent, fontSize: 10, fontWeight: '800', letterSpacing: 0.8 }}>
              {builtinFlag ? 'BUILTIN' : 'MY SKILL'}
            </Text>
          </View>
          <Text style={{ color: p.faint, fontSize: 11.5, flex: 1 }}>
            {s.body.split('\n').length} lines · id: {s.id}
          </Text>
          <IconButton name={open ? 'chevron-up' : 'chevron-down'} size={28} iconSize={14} onPress={() => setExpanded(open ? null : s.id)} />
          {!builtinFlag && <IconButton name="trash-outline" tone="danger" size={28} iconSize={14} onPress={() => removeSkill(s.path)} />}
        </View>
        {open && (
          <View style={[styles.body, { borderTopColor: p.glassBorder }]}>
            <ScrollView style={{ maxHeight: 300 }} nestedScrollEnabled>
              <Markdown text={s.body} />
            </ScrollView>
          </View>
        )}
      </Glass>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.header}>
        <View>
          <Text style={[styles.kicker, { color: p.faint }]}>CONTEXT</Text>
          <Text style={[styles.title, { color: p.text }]}>Skills</Text>
        </View>
        <IconButton name={showAdd ? 'close' : 'add'} tone="accent" size={38} iconSize={19} onPress={() => setShowAdd(!showAdd)} />
      </View>

      <View style={{ paddingHorizontal: 14 }}>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Search skills"
          placeholderTextColor={p.faint}
          style={[styles.search, { backgroundColor: p.glassTint, borderColor: p.glassBorder, color: p.text }]}
        />
      </View>

      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 170 }}>
        {showAdd && (
          <Glass radius={R.lg} strong contentStyle={styles.addBox}>
            <Text style={{ color: p.text, fontWeight: '700', fontSize: 15, marginBottom: 10 }}>New skill</Text>
            <TextInput
              value={form.id}
              onChangeText={(v) => setForm({ ...form, id: v })}
              placeholder="id — e.g. code-review"
              placeholderTextColor={p.faint}
              autoCapitalize="none"
              autoCorrect={false}
              style={[styles.input, { color: p.text, backgroundColor: p.code, borderColor: p.glassBorder }]}
            />
            <TextInput
              value={form.name}
              onChangeText={(v) => setForm({ ...form, name: v })}
              placeholder="display name"
              placeholderTextColor={p.faint}
              style={[styles.input, { color: p.text, backgroundColor: p.code, borderColor: p.glassBorder }]}
            />
            <TextInput
              value={form.description}
              onChangeText={(v) => setForm({ ...form, description: v })}
              placeholder="description"
              placeholderTextColor={p.faint}
              style={[styles.input, { color: p.text, backgroundColor: p.code, borderColor: p.glassBorder }]}
            />
            <TextInput
              value={form.body}
              onChangeText={(v) => setForm({ ...form, body: v })}
              placeholder="skill body — markdown"
              placeholderTextColor={p.faint}
              multiline
              style={[styles.input, { color: p.text, backgroundColor: p.code, borderColor: p.glassBorder, height: 110, textAlignVertical: 'top', fontFamily: mono, fontSize: 12.5 }]}
            />
            <View style={{ flexDirection: 'row', gap: 9 }}>
              <Pressable
                onPress={() => setShowAdd(false)}
                style={[styles.dialogBtn, { borderColor: p.glassBorder, backgroundColor: p.glassTint }]}
              >
                <Text style={{ color: p.text, fontWeight: '600' }}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={addSkill}
                style={[styles.dialogBtn, { backgroundColor: p.accent, borderColor: p.accent }]}
              >
                <Text style={{ color: '#fff', fontWeight: '700' }}>Save</Text>
              </Pressable>
            </View>
          </Glass>
        )}

        {listBuiltin.length > 0 && (
          <>
            <SectionLabel>Built-in skills</SectionLabel>
            {listBuiltin.map((s) => renderSkill(s, true))}
          </>
        )}
        {listMy.length > 0 && (
          <>
            <SectionLabel style={{ marginTop: 14 }}>My skills</SectionLabel>
            {listMy.map((s) => renderSkill(s, false))}
          </>
        )}
        {listBuiltin.length + listMy.length === 0 && (
          <Text style={{ color: p.faint, textAlign: 'center', marginTop: 60, fontSize: 13.5 }}>
            {q ? 'No skills match your search.' : 'No skills yet.'}
          </Text>
        )}
      </ScrollView>
    </View>
  );
}

function SectionLabel({ children, style }: { children: React.ReactNode; style?: any }) {
  const p = usePalette();
  return (
    <Text
      style={[
        { color: p.faint, fontSize: 11, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase', marginBottom: 9, marginTop: 4 },
        style,
      ]}
    >
      {children}
    </Text>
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
  search: { borderWidth: StyleSheet.hairlineWidth, borderRadius: R.pill, paddingHorizontal: 16, paddingVertical: 10.5, fontSize: 14, marginBottom: 6 },
  addBox: { padding: 16, marginBottom: 12 },
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: R.sm, paddingHorizontal: 13, paddingVertical: 11, fontSize: 14, marginBottom: 9 },
  dialogBtn: { flex: 1, borderWidth: 1, borderRadius: R.sm, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3 },
  body: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 11, paddingTop: 10 },
});
