// Sessions — glass cards, icon actions, slim setup notice.

import React, { useEffect, useState } from 'react';
import { Alert, FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { shortModel } from '../../engine/types';
import { createSession } from '../../store/runner';
import { useSessions, type Session } from '../../store/sessions';
import { useSettings } from '../../store/settings';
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
  const sessions = useSessions((s) => s.sessions);
  const order = useSessions((s) => s.order);
  const remove = useSessions((s) => s.remove);
  const fork = useSessions((s) => s.fork);
  const apiKey = useSettings((s) => s.apiKey);
  const onboarded = useSettings((s) => s.onboarded);
  const dismissOnboarding = () => useSettings.getState().set({ onboarded: true });
  const [menuFor, setMenuFor] = useState<string | null>(null);

  const list = order.map((id) => sessions[id]).filter(Boolean) as Session[];

  useEffect(() => {
    if (list.length === 0) createSession();
  }, []);

  const showOnboarding = !onboarded && !apiKey;

  return (
    <View style={{ flex: 1 }}>
      {/* header */}
      <View style={styles.header}>
        <View>
          <Text style={[styles.kicker, { color: p.faint }]}>ALTER CODEX</Text>
          <Text style={[styles.title, { color: p.text }]}>Sessions</Text>
        </View>
        <IconButton name="add" tone="accent" size={38} iconSize={20} onPress={() => onOpen(createSession())} />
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
              { step: '3', text: 'Tap + and ask the agent to build something' },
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
        data={list}
        keyExtractor={(s) => s.id}
        contentContainerStyle={{ padding: 14, paddingBottom: 170 }}
        ListEmptyComponent={
          <Text style={{ color: p.faint, textAlign: 'center', marginTop: 60, fontSize: 13.5 }}>
            No sessions yet — tap + to start one.
          </Text>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => onOpen(item.id)}
            style={({ pressed }) => [{ opacity: pressed ? 0.85 : 1, marginBottom: 9 }]}
          >
            <Glass radius={R.lg} contentStyle={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: p.text, fontSize: 14.5, fontWeight: '700' }} numberOfLines={1}>
                  {item.title}
                </Text>
                <View style={styles.metaRow}>
                  <Text style={[styles.mono, { color: p.accent }]} numberOfLines={1}>
                    {shortModel(item.model)}
                  </Text>
                  <Text style={{ color: p.faint, fontSize: 11.5 }}>· {item.mode}</Text>
                  <Text style={{ color: p.faint, fontSize: 11.5 }}>· {timeAgo(item.updatedAt)}</Text>
                </View>
                <View style={styles.chipRow}>
                  <View style={[styles.chip, { borderColor: p.glassBorder }]}>
                    <Text style={[styles.mono, { color: p.sub, fontSize: 10 }]}>
                      {item.cost > 0 ? `$${item.cost.toFixed(4)}` : '—'}
                    </Text>
                  </View>
                  <View style={[styles.chip, { borderColor: p.glassBorder }]}>
                    <Text style={[styles.mono, { color: p.sub, fontSize: 10 }]}>
                      {((item.usageP + item.usageC) / 1000).toFixed(1)}k tok
                    </Text>
                  </View>
                  {item.compactions > 0 && (
                    <View style={[styles.chip, { borderColor: p.glassBorder }]}>
                      <Text style={[styles.mono, { color: p.sub, fontSize: 10 }]}>compacted ×{item.compactions}</Text>
                    </View>
                  )}
                </View>
              </View>
              <Pressable onPress={() => setMenuFor(item.id)} hitSlop={12} style={styles.dots}>
                <Icon name="ellipsis-horizontal" size={17} color={p.sub} />
              </Pressable>
            </Glass>
          </Pressable>
        )}
      />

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
                Alert.alert('Delete session?', 'This cannot be undone.', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Delete', style: 'destructive', onPress: () => remove(id) },
                ]);
              }}
            />
          </Glass>
        </Pressable>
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
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 15, paddingVertical: 14 },
  metaRow: { flexDirection: 'row', gap: 5, marginTop: 5, alignItems: 'center' },
  mono: { fontFamily: mono, fontSize: 11.5 },
  chipRow: { flexDirection: 'row', gap: 6, marginTop: 9, flexWrap: 'wrap' },
  chip: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 7, paddingHorizontal: 7, paddingVertical: 2.5 },
  dots: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(2,5,12,0.55)', justifyContent: 'center', padding: 32 },
  menu: { padding: 16 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 11, borderRadius: R.sm, paddingVertical: 12, paddingHorizontal: 10, marginBottom: 3 },
});
