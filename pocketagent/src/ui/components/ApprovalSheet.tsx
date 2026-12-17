// ApprovalSheet — bottom-sheet style permission prompt (allow/always/deny).

import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRunState } from '../useRunState';
import { mono, radius, usePalette } from '../theme';
import { resolveApproval, cancelApproval } from '../../store/runner';

const CHOICES: { id: 'allow' | 'allow_always' | 'deny' | 'deny_always'; label: string; primary?: boolean; danger?: boolean }[] = [
  { id: 'allow', label: 'Allow once', primary: true },
  { id: 'allow_always', label: 'Always allow', primary: false },
  { id: 'deny', label: 'Deny', primary: false, danger: true },
  { id: 'deny_always', label: 'Always deny', primary: false, danger: true },
];

export default function ApprovalSheet() {
  const p = usePalette();
  const { pending } = useRunState();

  if (!pending) return null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={cancelApproval}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: p.card, borderColor: p.border }]}>
          <View style={[styles.handle, { backgroundColor: p.border }]} />
          <Text style={[styles.title, { color: p.text }]}>Approve tool call?</Text>
          <Text style={[styles.desc, { color: p.text }]}>{pending.description}</Text>
          <View style={[styles.argsBox, { backgroundColor: p.bg2, borderColor: p.border }]}>
            <Text selectable style={[styles.args, { color: p.sub }]} numberOfLines={10}>
              {pending.args}
            </Text>
          </View>

          {CHOICES.map((c) => (
            <Pressable
              key={c.id}
              onPress={() => resolveApproval(c.id)}
              style={({ pressed }) => [
                styles.btn,
                {
                  backgroundColor: c.primary ? p.accent : p.bg2,
                  borderColor: c.primary ? p.accent : c.danger ? p.red : p.border,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <Text style={{ color: c.primary ? p.accentText : c.danger ? p.red : p.text, fontWeight: '600', fontSize: 15 }}>
                {c.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 28,
  },
  handle: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 14 },
  title: { fontSize: 17, fontWeight: '700', marginBottom: 4 },
  desc: { fontSize: 14, marginBottom: 10 },
  argsBox: { borderRadius: radius, borderWidth: 1, padding: 10, marginBottom: 14, maxHeight: 160 },
  args: { fontFamily: mono, fontSize: 11.5, lineHeight: 16 },
  btn: {
    borderRadius: radius,
    borderWidth: 1,
    paddingVertical: 13,
    alignItems: 'center',
    marginBottom: 8,
  },
});
