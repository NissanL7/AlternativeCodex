// DiffView — line-level before/after with + / − markers (glass chrome).

import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { mono, usePalette } from '../theme';

interface Props {
  before: string;
  after: string;
}

interface Line {
  text: string;
  type: 'same' | 'add' | 'del';
}

/** LCS-based line diff — files here are small, O(n*m) is fine. */
function diffLines(before: string, after: string): Line[] {
  const a = before.split('\n');
  const b = after.split('\n');
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: Line[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ text: a[i], type: 'same' });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ text: a[i], type: 'del' });
      i++;
    } else {
      out.push({ text: b[j], type: 'add' });
      j++;
    }
  }
  while (i < n) out.push({ text: a[i++], type: 'del' });
  while (j < m) out.push({ text: b[j++], type: 'add' });
  return out;
}

export default function DiffView({ before, after }: Props) {
  const p = usePalette();
  const lines = useMemo(() => diffLines(before, after), [before, after]);
  const adds = lines.filter((l) => l.type === 'add').length;
  const dels = lines.filter((l) => l.type === 'del').length;

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.summary}>
        <Text style={{ color: p.green, fontFamily: mono, fontSize: 12, fontWeight: '700' }}>+{adds}</Text>
        <Text style={{ color: p.red, fontFamily: mono, fontSize: 12, fontWeight: '700' }}>−{dels}</Text>
        <Text style={{ color: p.faint, fontSize: 11.5, marginLeft: 6 }}>
          {lines.length} lines · {dels === 0 && adds === 0 ? 'no changes' : 'checkpoint diff'}
        </Text>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        {lines.map((l, idx) => (
          <View
            key={idx}
            style={[
              styles.line,
              {
                backgroundColor:
                  l.type === 'add' ? 'rgba(61,220,151,0.12)' : l.type === 'del' ? 'rgba(255,107,107,0.12)' : 'transparent',
                borderLeftColor:
                  l.type === 'add' ? p.green : l.type === 'del' ? p.red : 'transparent',
              },
            ]}
          >
            <Text style={[styles.marker, { color: l.type === 'add' ? p.green : l.type === 'del' ? p.red : p.faint }]}>
              {l.type === 'add' ? '+' : l.type === 'del' ? '−' : ' '}
            </Text>
            <Text
              selectable
              style={[
                styles.text,
                { color: l.type === 'same' ? p.sub : p.text },
              ]}
            >
              {l.text || ' '}
            </Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 },
  line: { flexDirection: 'row', borderLeftWidth: 2.5, minHeight: 20 },
  marker: { width: 24, textAlign: 'center', fontFamily: mono, fontSize: 12, lineHeight: 19 },
  text: { flex: 1, fontFamily: mono, fontSize: 12, lineHeight: 19, paddingRight: 14 },
});
