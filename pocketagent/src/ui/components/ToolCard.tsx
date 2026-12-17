// ToolCallCard — collapsible card for each tool invocation in the transcript.

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Item } from '../../store/sessions';
import { mono, radius, usePalette } from '../theme';

interface Props {
  item: Extract<Item, { kind: 'tool' }>;
}

function summarizeArgs(name: string, args: string): string {
  try {
    const a = JSON.parse(args || '{}');
    if (name === 'read_file' || name === 'write_file' || name === 'edit_file' || name === 'delete_file')
      return String(a.path ?? '');
    if (name === 'grep') return String(a.pattern ?? '');
    if (name === 'glob') return String(a.pattern ?? '');
    if (name === 'web_fetch') return String(a.url ?? '');
    if (name === 'task') return String(a.description ?? '');
    if (name === 'load_skill') return String(a.id ?? '');
    if (name === 'run_js') return String(a.code ?? '').split('\n')[0].slice(0, 60);
    if (name === 'write_file') return `${a.path} (${String(a.content ?? '').length} chars)`;
    const s = JSON.stringify(a);
    return s.length > 70 ? s.slice(0, 70) + '…' : s;
  } catch {
    return args.slice(0, 70);
  }
}

const ICONS: Record<string, string> = {
  list_files: '📁',
  read_file: '📖',
  write_file: '✏️',
  edit_file: '✂️',
  delete_file: '🗑️',
  grep: '🔎',
  glob: '🔍',
  web_fetch: '🌐',
  run_js: '⚡',
  task: '🧩',
  list_skills: '📚',
  load_skill: '📘',
  web_search: '🌐',
};

export default function ToolCard({ item }: Props) {
  const p = usePalette();
  const [open, setOpen] = useState(false);

  const statusColor =
    item.status === 'running' ? p.yellow : item.status === 'ok' ? p.green : item.status === 'denied' ? p.sub : p.red;
  const icon = ICONS[item.name] ?? '🔧';

  return (
    <View style={[styles.wrap, { borderColor: p.border, backgroundColor: p.card }]}>
      <Pressable onPress={() => setOpen(!open)} style={styles.row}>
        <Text style={styles.icon}>{item.status === 'running' ? '⏳' : icon}</Text>
        <View style={{ flex: 1 }}>
          <Text style={[styles.name, { color: p.text }]} numberOfLines={1}>
            {item.name}
            <Text style={{ color: p.sub, fontFamily: mono, fontSize: 11 }}>
              {'  '}
              {summarizeArgs(item.name, item.args)}
            </Text>
          </Text>
          <Text style={{ color: statusColor, fontSize: 11, marginTop: 1 }}>
            {item.status === 'running'
              ? 'running…'
              : item.status === 'denied'
                ? 'denied by you'
                : item.status === 'ok'
                  ? `done${item.ms != null ? ` · ${item.ms}ms` : ''}`
                  : 'failed'}
            {'  '}
            <Text style={{ color: p.sub }}>{open ? '▾' : '▸'}</Text>
          </Text>
        </View>
      </Pressable>
      {open && (
        <View style={[styles.body, { borderTopColor: p.border }]}>
          <Text style={[styles.label, { color: p.sub }]}>ARGS</Text>
          <Text selectable style={[styles.mono, { color: p.text }]} numberOfLines={20}>
            {(() => {
              try {
                return JSON.stringify(JSON.parse(item.args || '{}'), null, 2);
              } catch {
                return item.args;
              }
            })()}
          </Text>
          {item.result !== undefined && (
            <>
              <Text style={[styles.label, { color: p.sub, marginTop: 8 }]}>RESULT</Text>
              <Text selectable style={[styles.mono, { color: item.status === 'error' ? p.red : p.text }]}>
                {item.result.slice(0, 4000)}
                {item.result.length > 4000 ? '\n…[truncated]' : ''}
              </Text>
            </>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: radius, borderWidth: 1, marginVertical: 4, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 9, gap: 8 },
  icon: { fontSize: 15 },
  name: { fontSize: 13, fontWeight: '600' },
  body: { paddingHorizontal: 10, paddingTop: 8, paddingBottom: 10, borderTopWidth: 1 },
  label: { fontSize: 10, letterSpacing: 1, fontWeight: '700', marginBottom: 3 },
  mono: { fontFamily: mono, fontSize: 11.5, lineHeight: 16 },
});
