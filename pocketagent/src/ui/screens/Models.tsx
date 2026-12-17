// Models screen — OpenRouter catalog: search, tool-capability filter, pricing.

import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { loadModels } from '../../store/runner';
import { useRunState } from '../useRunState';
import { radius, usePalette } from '../theme';

interface Props {
  visible: boolean;
  selected?: string;
  onSelect(modelId: string): void;
  onClose(): void;
  mode?: 'session' | 'default';
}

function price(perToken: string | undefined): string {
  const v = parseFloat(perToken ?? '0');
  if (!v) return '';
  const perM = v * 1_000_000;
  if (perM < 0.01) return `$${perM.toFixed(4)}/M`;
  if (perM < 1) return `$${perM.toFixed(2)}/M`;
  return `$${perM.toFixed(1)}/M`;
}

export default function ModelsScreen({ visible, selected, onSelect, onClose, mode = 'session' }: Props) {
  const p = usePalette();
  const { models, modelsError } = useRunState();
  const [q, setQ] = useState('');
  const [toolsOnly, setToolsOnly] = useState(false);

  useEffect(() => {
    if (visible) loadModels();
  }, [visible]);

  const filtered = useMemo(() => {
    if (!models) return [];
    const needle = q.trim().toLowerCase();
    return models.filter((m) => {
      if (toolsOnly && !(m.supported_parameters ?? []).includes('tools')) return false;
      if (!needle) return true;
      return m.id.toLowerCase().includes(needle) || (m.name ?? '').toLowerCase().includes(needle);
    });
  }, [models, q, toolsOnly]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: p.bg }}>
        <View style={[styles.header, { borderBottomColor: p.border }]}>
          <Pressable onPress={onClose} hitSlop={10}>
            <Text style={{ color: p.accent, fontSize: 16 }}>Close</Text>
          </Pressable>
          <Text style={{ color: p.text, fontWeight: '700', fontSize: 16 }}>
            {mode === 'default' ? 'Default model' : 'Switch model'}
          </Text>
          <View style={{ width: 52 }} />
        </View>

        <View style={{ padding: 12, gap: 10 }}>
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search models… (e.g. claude, deepseek, free)"
            placeholderTextColor={p.sub}
            style={[styles.search, { backgroundColor: p.card, borderColor: p.border, color: p.text }]}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <FilterChip label="Tool-calling only" on={toolsOnly} onPress={() => setToolsOnly(!toolsOnly)} />
            <Text style={{ color: p.sub, fontSize: 12, alignSelf: 'center' }}>
              {models ? `${filtered.length} / ${models.length}` : 'loading…'}
            </Text>
          </View>
        </View>

        {!models && !modelsError && (
          <ActivityIndicator style={{ marginTop: 40 }} color={p.accent} />
        )}
        {!!modelsError && (
          <Text style={{ color: p.red, textAlign: 'center', marginTop: 30, paddingHorizontal: 30 }}>
            {modelsError}
          </Text>
        )}

        <FlatList
          data={filtered}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 40 }}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => {
            const isSel = item.id === selected;
            const tools = (item.supported_parameters ?? []).includes('tools');
            const ctx = item.context_length ? (item.context_length >= 1000 ? `${Math.round(item.context_length / 1000)}k` : String(item.context_length)) : '?';
            return (
              <Pressable
                onPress={() => {
                  onSelect(item.id);
                  onClose();
                }}
                style={({ pressed }) => [
                  styles.row,
                  {
                    backgroundColor: isSel ? 'rgba(47,129,247,0.12)' : p.card,
                    borderColor: isSel ? p.accent : p.border,
                    opacity: pressed ? 0.9 : 1,
                  },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ color: p.text, fontWeight: '600', fontSize: 14 }} numberOfLines={1}>
                    {item.name ?? item.id} {isSel ? '✓' : ''}
                  </Text>
                  <Text style={{ color: p.sub, fontSize: 11, marginTop: 2 }} numberOfLines={1}>
                    {item.id}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                    <Badge text={`${ctx} ctx`} color={p.sub} border={p.border} />
                    <Badge text={price(item.pricing?.prompt) || 'free?'} color={p.sub} border={p.border} />
                    <Badge
                      text={tools ? 'tools ✓' : 'no tools'}
                      color={tools ? p.green : p.red}
                      border={tools ? p.green : p.red}
                    />
                    {(item.architecture?.input_modalities ?? []).includes('image') && (
                      <Badge text="vision" color={p.purple} border={p.purple} />
                    )}
                  </View>
                </View>
              </Pressable>
            );
          }}
        />
      </View>
    </Modal>
  );
}

function Badge({ text, color, border }: { text: string; color: string; border: string }) {
  return (
    <View style={{ borderWidth: 1, borderColor: border, borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1 }}>
      <Text style={{ color, fontSize: 10 }}>{text}</Text>
    </View>
  );
}

function FilterChip({ label, on, onPress }: { label: string; on: boolean; onPress(): void }) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      style={{
        borderWidth: 1,
        borderColor: on ? p.accent : p.border,
        backgroundColor: on ? 'rgba(47,129,247,0.12)' : p.card,
        borderRadius: 20,
        paddingHorizontal: 12,
        paddingVertical: 6,
      }}
    >
      <Text style={{ color: on ? p.accent : p.sub, fontSize: 12, fontWeight: '600' }}>
        {on ? '✓ ' : ''}
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 54,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  search: { borderWidth: 1, borderRadius: radius, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15 },
  row: { borderWidth: 1, borderRadius: radius, padding: 12, marginBottom: 8 },
});
