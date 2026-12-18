// Models — glass modal over the live OpenRouter catalog, grouped by capability.

import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { listModels } from '../../engine/orouter';
import type { ORModel } from '../../engine/types';
import { useSettings } from '../../store/settings';
import { mono, R, usePalette } from '../theme';
import { Glass, Icon, IconButton } from '../glass';

interface Props {
  visible: boolean;
  selected?: string;
  onSelect(id: string): void;
  onClose(): void;
  mode: 'default' | 'session';
}

export default function ModelsScreen({ visible, selected, onSelect, onClose, mode }: Props) {
  const p = usePalette();
  const [models, setModels] = useState<ORModel[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    setLoading(true);
    setError(null);
    const list = await listModels(useSettings.getState().baseUrl);
    setModels(list);
    if (!list.length) setError('Could not fetch model catalog — check network or API key.');
    setLoading(false);
  };

  useEffect(() => {
    if (!visible) return;
    if (!models.length) refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const filtered = needle
      ? models.filter((m) => (m.name ?? '').toLowerCase().includes(needle) || m.id.toLowerCase().includes(needle))
      : models;
    const g: Record<string, ORModel[]> = { 'free ($0)': [], 'coding agents': [], vision: [], 'text · cheap': [], other: [] };
    const tools = (m: ORModel) => (m.supported_parameters ?? []).includes('tools');
    const imageIn = (m: ORModel) => m.architecture?.input_modalities?.includes('image');
    const free = (m: ORModel) => {
      const p = m.pricing;
      if (!p || p.prompt === undefined || p.completion === undefined) return false;
      return parseFloat(p.prompt) === 0 && parseFloat(p.completion) === 0;
    };
    const cheap = (m: ORModel) => {
      const perM = parseFloat(m.pricing?.prompt ?? '0') * 1_000_000;
      return (m.context_length ?? 0) >= 64000 && perM > 0 && perM < 3;
    };
    for (const m of filtered) {
      // $0 models first — accounts without credits (402) can only use these.
      if (free(m)) g['free ($0)'].push(m);
      else if (tools(m) && imageIn(m)) g['coding agents'].push(m);
      else if (imageIn(m)) g.vision.push(m);
      else if (tools(m)) g['coding agents'].push(m);
      else if (cheap(m)) g['text · cheap'].push(m);
      else g.other.push(m);
    }
    return g;
  }, [models, q]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Glass radius={26} strong glow style={styles.sheet} contentStyle={{ paddingBottom: 12 }}>
          <View style={[styles.handle, { backgroundColor: p.glassBorderStrong }]} />
          <View style={styles.headerRow}>
            <View>
              <Text style={{ color: p.text, fontSize: 17, fontWeight: '800' }}>
                {mode === 'default' ? 'Default model' : 'Session model'}
              </Text>
              <Text style={{ color: p.faint, fontSize: 11.5, marginTop: 2 }}>
                live from OpenRouter · tool-capable first
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 7 }}>
              <IconButton name="refresh" size={34} iconSize={16} onPress={refresh} />
              <IconButton name="close" size={34} iconSize={17} onPress={onClose} />
            </View>
          </View>

          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search models"
            placeholderTextColor={p.faint}
            style={[styles.search, { backgroundColor: p.code, borderColor: p.glassBorder, color: p.text }]}
          />

          {loading && (
            <View style={styles.center}>
              <ActivityIndicator color={p.accent} />
              <Text style={{ color: p.faint, fontSize: 12.5, marginTop: 8 }}>loading catalog…</Text>
            </View>
          )}
          {!!error && !loading && (
            <View style={styles.center}>
              <Icon name="warning" size={24} color={p.yellow} />
              <Text style={{ color: p.sub, fontSize: 13, marginTop: 8, textAlign: 'center', paddingHorizontal: 24 }}>{error}</Text>
              <Pressable onPress={refresh} style={[styles.retry, { borderColor: p.accent }]}>
                <Text style={{ color: p.accent, fontWeight: '700', fontSize: 13 }}>Retry</Text>
              </Pressable>
            </View>
          )}

          {!loading && !error && (
            <ScrollView style={{ maxHeight: 480 }} contentContainerStyle={{ paddingBottom: 10 }}>
              {(Object.keys(groups) as (keyof typeof groups)[]).map((g) =>
                groups[g].length ? (
                  <View key={g}>
                    <Text style={[styles.groupLabel, { color: p.faint }]}>{g.toUpperCase()}</Text>
                    {groups[g].map((m) => {
                      const on = selected === m.id;
                      return (
                        <Pressable
                          key={m.id}
                          onPress={() => {
                            onSelect(m.id);
                            onClose();
                          }}
                          style={({ pressed }) => [
                            styles.row,
                            {
                              backgroundColor: on ? p.accentSoft : pressed ? p.glassTint : 'transparent',
                              borderColor: on ? p.accent : 'transparent',
                            },
                          ]}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={{ color: p.text, fontSize: 14.5, fontWeight: '700' }} numberOfLines={1}>
                              {m.name ?? m.id}
                            </Text>
                            <Text style={{ color: p.faint, fontFamily: mono, fontSize: 10.5, marginTop: 2 }} numberOfLines={1}>
                              {m.id} · ctx {(((m.context_length ?? 0) / 1000) | 0)}k
                              {m.pricing?.prompt ? ` · $${(parseFloat(m.pricing.prompt) * 1e6).toFixed(2)}/M` : ''}
                            </Text>
                          </View>
                          {on && <Icon name="checkmark-circle" size={19} color={p.accent} />}
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null,
              )}
            </ScrollView>
          )}
        </Glass>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(2,5,12,0.6)', justifyContent: 'center', padding: 12 },
  sheet: { paddingHorizontal: 16, paddingTop: 10 },
  handle: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 14 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  search: { borderWidth: StyleSheet.hairlineWidth, borderRadius: R.pill, paddingHorizontal: 15, paddingVertical: 10, fontSize: 14, marginBottom: 8 },
  center: { alignItems: 'center', paddingVertical: 34 },
  retry: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 9, marginTop: 14 },
  groupLabel: { fontSize: 10.5, fontWeight: '800', letterSpacing: 1.3, marginTop: 14, marginBottom: 6, marginLeft: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: R.md,
    paddingHorizontal: 13,
    paddingVertical: 11.5,
    marginBottom: 6,
  },
});
