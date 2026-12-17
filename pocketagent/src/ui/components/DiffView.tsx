// DiffView — colored line diff (previous checkpoint → current file).

import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { lineDiff } from '../../engine/workspace';
import { mono, usePalette } from '../theme';

interface Props {
  before: string;
  after: string;
}

export default function DiffView({ before, after }: Props) {
  const p = usePalette();
  const lines = useMemo(() => lineDiff(before, after), [before, after]);
  const adds = lines.filter((l) => l.type === 'add').length;
  const dels = lines.filter((l) => l.type === 'del').length;

  return (
    <View style={{ flex: 1 }}>
      <View style={[styles.summary, { backgroundColor: p.bg2, borderBottomColor: p.border }]}>
        <Text style={{ color: p.green, fontSize: 12, fontFamily: mono }}>+{adds}</Text>
        <Text style={{ color: p.red, fontSize: 12, fontFamily: mono, marginLeft: 8 }}>−{dels}</Text>
        <Text style={{ color: p.sub, fontSize: 12, marginLeft: 'auto' }}>
          vs previous checkpoint ({lines.filter((l) => l.type === 'same').length} unchanged)
        </Text>
      </View>
      <ScrollView style={{ flex: 1 }} horizontal>
        <ScrollView style={{ flex: 1 }}>
          {lines.map((l, i) => (
            <View
              key={i}
              style={[
                styles.line,
                {
                  backgroundColor:
                    l.type === 'add' ? 'rgba(63,185,80,0.15)' : l.type === 'del' ? 'rgba(248,81,73,0.15)' : 'transparent',
                },
              ]}
            >
              <Text style={[styles.sign, { color: l.type === 'add' ? p.green : l.type === 'del' ? p.red : p.sub }]}>
                {l.type === 'add' ? '+' : l.type === 'del' ? '−' : ' '}
              </Text>
              <Text style={[styles.text, { color: l.type === 'same' ? p.sub : p.text }]} selectable>
                {l.text || ' '}
              </Text>
            </View>
          ))}
        </ScrollView>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderBottomWidth: 1,
  },
  line: { flexDirection: 'row', paddingHorizontal: 8, paddingVertical: 1 },
  sign: { fontFamily: mono, fontSize: 12, width: 18, textAlign: 'center' },
  text: { fontFamily: mono, fontSize: 12, lineHeight: 17 },
});
