// ToolCard — glass row with Ionicon, mono tool name, status, expandable args/result.

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Item } from '../../store/sessions';
import { mono, R, usePalette } from '../theme';
import { Glass, Icon, type IconName } from '../glass';

interface Props {
  item: Extract<Item, { kind: 'tool' }>;
}

const ICONS: Record<string, IconName> = {
  list_files: 'apps',
  read_file: 'eye',
  write_file: 'save',
  edit_file: 'create',
  delete_file: 'trash',
  grep: 'search',
  glob: 'grid',
  web_fetch: 'globe',
  run_js: 'flash',
  task: 'layers',
  list_skills: 'library',
  load_skill: 'book',
  web_search: 'search-circle',
};

function summarizeArgs(name: string, args: string): string {
  try {
    const a = JSON.parse(args || '{}');
    if (['read_file', 'write_file', 'edit_file', 'delete_file'].includes(name)) return String(a.path ?? '');
    if (name === 'grep') return String(a.pattern ?? '');
    if (name === 'glob') return String(a.pattern ?? '');
    if (name === 'web_fetch') return String(a.url ?? '');
    if (name === 'task') return String(a.description ?? '');
    if (name === 'load_skill') return String(a.id ?? '');
    if (name === 'run_js') return String(a.code ?? '').split('\n')[0].slice(0, 54);
    if (name.startsWith('mcp__')) return JSON.stringify(a).slice(0, 60);
    const s = JSON.stringify(a);
    return s.length > 64 ? s.slice(0, 64) + '…' : s;
  } catch {
    return args.slice(0, 64);
  }
}

function toolIcon(name: string): IconName {
  if (ICONS[name]) return ICONS[name];
  if (name.startsWith('mcp__')) return 'extension-puzzle';
  return 'construct';
}

export default function ToolCard({ item }: Props) {
  const p = usePalette();
  const [open, setOpen] = useState(false);

  const statusIcon: IconName =
    item.status === 'running' ? 'time' : item.status === 'ok' ? 'checkmark-circle' : item.status === 'denied' ? 'remove-circle' : 'close-circle';
  const statusColor =
    item.status === 'running' ? p.yellow : item.status === 'ok' ? p.green : item.status === 'denied' ? p.sub : p.red;
  const isMcp = item.name.startsWith('mcp__');
  const displayName = isMcp ? item.name.replace(/^mcp__/, '').replace('__', ' → ') : item.name;

  return (
    <Glass radius={R.md} style={{ marginVertical: 3 }} intensity={18}>
      <Pressable onPress={() => setOpen(!open)} style={styles.row}>
        <View style={[styles.iconWrap, { backgroundColor: p.accentSoft }]}>
          <Icon name={toolIcon(item.name)} size={14} color={p.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.name, { color: p.text }]} numberOfLines={1}>
            <Text style={{ fontFamily: mono, fontSize: 12.5, fontWeight: '700' }}>{displayName}</Text>
            <Text style={{ color: p.faint, fontFamily: mono, fontSize: 11 }}>  {summarizeArgs(item.name, item.args)}</Text>
          </Text>
          <View style={styles.statusRow}>
            <Icon name={statusIcon} size={11} color={statusColor} />
            <Text style={{ color: statusColor, fontSize: 10.5, fontWeight: '600' }}>
              {item.status === 'running'
                ? 'running'
                : item.status === 'denied'
                  ? 'denied'
                  : item.status === 'ok'
                    ? `done${item.ms != null ? ` · ${item.ms}ms` : ''}`
                    : 'failed'}
            </Text>
            <Text style={{ color: p.faint, fontSize: 11, marginLeft: 'auto' }}>{open ? '−' : '+'}</Text>
          </View>
        </View>
      </Pressable>
      {open && (
        <View style={[styles.body, { borderTopColor: p.glassBorder }]}>
          <Text style={[styles.label, { color: p.faint }]}>ARGUMENTS</Text>
          <Text selectable style={[styles.mono, { color: p.text }]}>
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
              <Text style={[styles.label, { color: p.faint, marginTop: 10 }]}>RESULT</Text>
              <Text selectable style={[styles.mono, { color: item.status === 'error' ? p.red : p.text }]}>
                {item.result.slice(0, 4000)}
                {item.result.length > 4000 ? '\n…truncated' : ''}
              </Text>
            </>
          )}
        </View>
      )}
    </Glass>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 11, paddingVertical: 9, gap: 10 },
  iconWrap: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 12.5 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  body: { paddingHorizontal: 12, paddingTop: 9, paddingBottom: 11, borderTopWidth: StyleSheet.hairlineWidth },
  label: { fontSize: 9.5, letterSpacing: 1.1, fontWeight: '800', marginBottom: 4 },
  mono: { fontFamily: mono, fontSize: 11.5, lineHeight: 16.5 },
});
