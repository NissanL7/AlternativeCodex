// Sessions screen — home. List, fork, delete, new session, first-run key setup.

import React, { useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { shortModel } from '../../engine/types';
import { createSession } from '../../store/runner';
import { useSessions, type Session } from '../../store/sessions';
import { useSettings } from '../../store/settings';
import { radius, usePalette } from '../theme';

function timeAgo(ts: number): string {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export default function SessionsScreen({ onOpen }: { onOpen(id: string): void }) {
  const p = usePalette();
  const sessions = useSessions((s) => s.sessions);
  const order = useSessions((s) => s.order);
  const remove = useSessions((s) => s.remove);
  const fork = useSessions((s) => s.fork);
  const apiKey = useSettings((s) => s.apiKey);
  const keyValidated = useSettings((s) => s.keyValidated);
  const [menuFor, setMenuFor] = useState<string | null>(null);

  const list = order.map((id) => sessions[id]).filter(Boolean) as Session[];

  useEffect(() => {
    // ensure at least one session exists for quick start
    if (list.length === 0) createSession();
  }, []);

  const startNew = () => {
    const id = createSession();
    onOpen(id);
  };

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      {!apiKey && (
        <View style={[styles.banner, { backgroundColor: 'rgba(210,153,34,0.12)', borderColor: p.yellow }]}>
          <Text style={{ color: p.text, fontSize: 13, lineHeight: 18 }}>
            👋 Welcome! Paste your <Text style={{ fontWeight: '700' }}>OpenRouter API key</Text> in Settings ⚙️ to start
            chatting with any of 300+ models. Get a key at openrouter.ai/keys.
          </Text>
        </View>
      )}
      {apiKey && !keyValidated && (
        <View style={[styles.banner, { backgroundColor: 'rgba(47,129,247,0.1)', borderColor: p.accent }]}>
          <Text style={{ color: p.sub, fontSize: 12 }}>Key set but not validated yet — validate it in Settings.</Text>
        </View>
      )}

      <FlatList
        data={list}
        keyExtractor={(s) => s.id}
        contentContainerStyle={{ padding: 14, paddingBottom: 110 }}
        ListEmptyComponent={
          <Text style={{ color: p.sub, textAlign: 'center', marginTop: 60, fontSize: 14 }}>
            No sessions yet — tap + to start one.
          </Text>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => onOpen(item.id)}
            onLongPress={() => setMenuFor(item.id)}
            style={({ pressed }) => [
              styles.card,
              { backgroundColor: p.card, borderColor: p.border, opacity: pressed ? 0.9 : 1 },
            ]}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ color: p.text, fontSize: 15, fontWeight: '600' }} numberOfLines={1}>
                {item.title}
              </Text>
              <Text style={{ color: p.sub, fontSize: 12, marginTop: 4 }} numberOfLines={1}>
                {shortModel(item.model)} · {item.mode} · {item.items.filter((i) => i.kind === 'user').length} msgs ·{' '}
                {timeAgo(item.updatedAt)}
              </Text>
              <View style={{ flexDirection: 'row', marginTop: 6, gap: 6 }}>
                <View style={[styles.tag, { borderColor: p.border }]}>
                  <Text style={{ color: p.sub, fontSize: 10 }}>
                    {item.cost > 0 ? `$${item.cost.toFixed(4)}` : 'free'}
                  </Text>
                </View>
                <View style={[styles.tag, { borderColor: p.border }]}>
                  <Text style={{ color: p.sub, fontSize: 10 }}>
                    {((item.usageP + item.usageC) / 1000).toFixed(1)}k tok
                  </Text>
                </View>
                {item.compactions > 0 && (
                  <View style={[styles.tag, { borderColor: p.border }]}>
                    <Text style={{ color: p.sub, fontSize: 10 }}>↻ {item.compactions}</Text>
                  </View>
                )}
              </View>
            </View>
            <Pressable
              onPress={() => setMenuFor(item.id)}
              hitSlop={10}
              style={[styles.dots, { borderColor: p.border }]}
            >
              <Text style={{ color: p.sub, fontSize: 16, lineHeight: 18 }}>⋯</Text>
            </Pressable>
          </Pressable>
        )}
      />

      <Pressable
        onPress={startNew}
        style={({ pressed }) => [styles.fab, { backgroundColor: p.accent, opacity: pressed ? 0.9 : 1 }]}
      >
        <Text style={{ color: p.accentText, fontSize: 26, fontWeight: '600', lineHeight: 30 }}>+</Text>
      </Pressable>

      <Modal visible={!!menuFor} transparent animationType="fade" onRequestClose={() => setMenuFor(null)}>
        <Pressable style={styles.backdrop} onPress={() => setMenuFor(null)}>
          <View style={[styles.menu, { backgroundColor: p.card, borderColor: p.border }]}>
            <Text style={{ color: p.text, fontWeight: '700', fontSize: 15, marginBottom: 10 }}>
              {menuFor ? sessions[menuFor]?.title : ''}
            </Text>
            <MenuItem
              label="🗂 Open"
              onPress={() => {
                if (menuFor) onOpen(menuFor);
                setMenuFor(null);
              }}
            />
            <MenuItem
              label="⑂ Fork session"
              onPress={() => {
                if (menuFor) {
                  const id = fork(menuFor);
                  setMenuFor(null);
                  if (id) onOpen(id);
                } else setMenuFor(null);
              }}
            />
            <MenuItem
              label="🗑 Delete"
              danger
              onPress={() => {
                if (!menuFor) return;
                const id = menuFor;
                setMenuFor(null);
                Alert.alert('Delete session?', 'This cannot be undone.', [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: () => {
                      remove(id);
                    },
                  },
                ]);
              }}
            />
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

function MenuItem({ label, onPress, danger }: { label: string; onPress(): void; danger?: boolean }) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.menuItem, { backgroundColor: pressed ? p.bg2 : 'transparent' }]}
    >
      <Text style={{ color: danger ? p.red : p.text, fontSize: 15 }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: { margin: 14, marginBottom: 0, borderRadius: radius, borderWidth: 1, padding: 12 },
  card: {
    borderRadius: radius,
    borderWidth: 1,
    padding: 14,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  tag: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  dots: { borderWidth: 1, borderRadius: 8, width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 30 },
  menu: { borderRadius: 14, borderWidth: 1, padding: 14 },
  menuItem: { borderRadius: 8, paddingVertical: 11, paddingHorizontal: 8, marginBottom: 2 },
});
