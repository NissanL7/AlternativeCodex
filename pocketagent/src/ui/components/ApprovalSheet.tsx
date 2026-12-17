// ApprovalSheet — floating glass bottom sheet for permission prompts.

import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { cancelApproval, resolveApproval } from '../../store/runner';
import { mono, R, usePalette } from '../theme';
import { Glass, Icon, type IconName } from '../glass';
import { useRunState } from '../useRunState';

const CHOICES: {
  id: 'allow' | 'allow_always' | 'deny' | 'deny_always';
  label: string;
  hint: string;
  icon: IconName;
  primary?: boolean;
  danger?: boolean;
}[] = [
  { id: 'allow', label: 'Allow once', hint: 'this call only', icon: 'checkmark-circle', primary: true },
  { id: 'allow_always', label: 'Always allow', hint: 'session-wide for this tool', icon: 'checkmark-done' },
  { id: 'deny', label: 'Deny', hint: 'reject this call', icon: 'close-circle', danger: true },
  { id: 'deny_always', label: 'Always deny', hint: 'block this tool for the session', icon: 'ban' },
];

export default function ApprovalSheet() {
  const p = usePalette();
  const { pending } = useRunState();

  if (!pending) return null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={cancelApproval}>
      <View style={styles.backdrop}>
        <Glass radius={26} strong glow contentStyle={styles.sheet}>
          <View style={[styles.handle, { backgroundColor: p.glassBorderStrong }]} />
          <View style={styles.titleRow}>
            <View style={[styles.badge, { backgroundColor: p.accentSoft }]}>
              <Icon name="shield-checkmark" size={17} color={p.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: p.text }]}>Permission required</Text>
              <Text style={[styles.desc, { color: p.sub }]} numberOfLines={2}>
                {pending.description}
              </Text>
            </View>
          </View>

          <View style={[styles.argsBox, { backgroundColor: p.code, borderColor: p.glassBorder }]}>
            <Text selectable style={[styles.args, { color: p.sub }]} numberOfLines={8}>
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
                  backgroundColor: c.primary ? p.accent : c.danger ? 'rgba(255,107,107,0.1)' : p.glassTint,
                  borderColor: c.primary ? p.accent : c.danger ? p.red : p.glassBorder,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <Icon name={c.icon} size={17} color={c.primary ? '#fff' : c.danger ? p.red : p.text} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.primary ? '#fff' : c.danger ? p.red : p.text, fontWeight: '700', fontSize: 14.5 }}>
                  {c.label}
                </Text>
                <Text style={{ color: c.primary ? 'rgba(255,255,255,0.75)' : p.faint, fontSize: 11, marginTop: 1 }}>
                  {c.hint}
                </Text>
              </View>
            </Pressable>
          ))}
        </Glass>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(2,5,12,0.55)', justifyContent: 'flex-end', padding: 10, paddingBottom: 18 },
  sheet: { paddingHorizontal: 18, paddingTop: 10, paddingBottom: 16 },
  handle: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 14 },
  titleRow: { flexDirection: 'row', gap: 11, alignItems: 'center', marginBottom: 12 },
  badge: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, fontWeight: '800' },
  desc: { fontSize: 12.5, marginTop: 2 },
  argsBox: { borderRadius: R.md, borderWidth: StyleSheet.hairlineWidth, padding: 11, marginBottom: 14, maxHeight: 150 },
  args: { fontFamily: mono, fontSize: 11.5, lineHeight: 16.5 },
  btn: {
    borderRadius: R.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    flexDirection: 'row',
    gap: 11,
    marginBottom: 8,
  },
});
