// Chat screen — streaming transcript, tool cards, approvals, composer, slash commands.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MODE_LABEL, shortModel, type Mode } from '../../engine/types';
import {
  abortRun,
  cycleMode,
  redoLastChange,
  runTurn,
  sendMessage,
  setSessionMode,
  undoLastChange,
} from '../../store/runner';
import { useSessions, type Item } from '../../store/sessions';
import { useSettings } from '../../store/settings';
import { useWorkspace } from '../../store/workspaceStore';
import { mono, radius, usePalette } from '../theme';
import { useRunState } from '../useRunState';
import ApprovalSheet from '../components/ApprovalSheet';
import Markdown from '../components/Markdown';
import ToolCard from '../components/ToolCard';

const SLASH = [
  { cmd: '/model', desc: 'switch model' },
  { cmd: '/plan', desc: 'plan mode (read-only analysis)' },
  { cmd: '/build', desc: 'build mode (asks before edits)' },
  { cmd: '/auto', desc: 'auto mode (no prompts)' },
  { cmd: '/readonly', desc: 'read-only tools only' },
  { cmd: '/undo', desc: 'undo last file change' },
  { cmd: '/redo', desc: 'redo' },
  { cmd: '/clear', desc: 'clear this transcript' },
  { cmd: '/help', desc: 'list commands' },
  { cmd: '/new', desc: 'new session' },
];

const SUGGESTIONS = [
  'List my files and explain the project',
  'Create TODO.md with 3 tasks for a habit tracker app',
  'Write a JS debounce function in src/debounce.js and verify it with run_js',
  'Review my code for bugs',
];

interface Props {
  sessionId: string;
  onBack(): void;
  onOpenModels(): void;
  onOpenSettings(): void;
  onNewSession(): void;
}

export default function ChatScreen({ sessionId, onBack, onOpenModels, onOpenSettings, onNewSession }: Props) {
  const p = usePalette();
  const session = useSessions((s) => s.sessions[sessionId]);
  const apiKey = useSettings((s) => s.apiKey);
  const project = useWorkspace((s) => s.projects[session?.projectId ?? ''] ?? s.projects[s.activeId]);
  const run = useRunState();
  const [text, setText] = useState('');
  const listRef = useRef<FlatList<Item>>(null);

  const items = session?.items ?? [];
  const isRunning = run.running && run.sessionId === sessionId;

  useEffect(() => {
    const t = setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 120);
    return () => clearTimeout(t);
  }, [items.length, items[items.length - 1]?.kind === 'assistant' ? (items[items.length - 1] as any).text?.length : 0]);

  const slashMatches = useMemo(() => {
    if (!text.startsWith('/')) return [];
    const head = text.split(/\s/)[0];
    return SLASH.filter((s) => s.cmd.startsWith(head)).slice(0, 5);
  }, [text]);

  if (!session) {
    return (
      <View style={{ flex: 1, backgroundColor: p.bg, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: p.sub }}>Session not found</Text>
        <Pressable onPress={onBack}>
          <Text style={{ color: p.accent, marginTop: 10 }}>← Back</Text>
        </Pressable>
      </View>
    );
  }

  const send = async () => {
    const t = text.trim();
    if (!t || isRunning) return;

    // slash commands
    if (t.startsWith('/')) {
      const cmd = t.split(/\s/)[0];
      const note = (msg: string) =>
        useSessions.getState().addItem(sessionId, { kind: 'note', id: 'n' + Date.now(), text: msg, at: Date.now() });
      switch (cmd) {
        case '/model':
          setText('');
          onOpenModels();
          return;
        case '/plan':
        case '/build':
        case '/auto':
        case '/readonly':
          setSessionMode(sessionId, cmd.slice(1) as Mode);
          note(`Mode → ${MODE_LABEL[cmd.slice(1) as Mode]}`);
          setText('');
          return;
        case '/undo': {
          const label = undoLastChange(session.projectId);
          note(label ? `↩ Undid: ${label}` : 'Nothing to undo');
          setText('');
          return;
        }
        case '/redo': {
          const label = redoLastChange(session.projectId);
          note(label ? `↪ Redid: ${label}` : 'Nothing to redo');
          setText('');
          return;
        }
        case '/clear':
          useSessions.getState().patch(sessionId, { items: [] });
          setText('');
          return;
        case '/new':
          setText('');
          onNewSession();
          return;
        case '/help':
          note('Commands: ' + SLASH.map((s) => s.cmd).join('  '));
          setText('');
          return;
        default:
          break; // unknown slash → send as plain text
      }
    }

    setText('');
    await sendMessage(sessionId, t);
  };

  const renderItem = ({ item }: { item: Item }) => {
    switch (item.kind) {
      case 'user':
        return (
          <View style={[styles.bubbleUser, { backgroundColor: p.bubbleUser }]}>
            <Text style={{ color: '#fff', fontSize: 15, lineHeight: 21 }}>{item.text}</Text>
          </View>
        );
      case 'assistant':
        return (
          <View style={{ marginVertical: 4, maxWidth: '100%' }}>
            {item.text ? (
              <Markdown text={item.text} />
            ) : item.streaming ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <ActivityIndicator size="small" color={p.accent} />
                <Text style={{ color: p.sub, fontSize: 13 }}>thinking…</Text>
              </View>
            ) : null}
            {item.toolCalls && item.toolCalls.length > 0 && (
              <Text style={{ color: p.sub, fontSize: 11, marginTop: 4 }}>
                🔧 {item.toolCalls.length} tool call{item.toolCalls.length > 1 ? 's' : ''} →
              </Text>
            )}
            {(item.usage || item.cost) && !item.streaming && (
              <Text style={{ color: p.sub, fontSize: 10.5, marginTop: 4, fontFamily: mono }}>
                {shortModel(item.model)}
                {item.usage ? ` · ↑${item.usage.p} ↓${item.usage.c} tok` : ''}
                {item.cost ? ` · $${item.cost.toFixed(5)}` : ''}
              </Text>
            )}
          </View>
        );
      case 'tool':
        return <ToolCard item={item} />;
      case 'note':
        return (
          <Text style={{ color: p.sub, fontSize: 12, textAlign: 'center', marginVertical: 6, fontStyle: 'italic' }}>
            {item.text}
          </Text>
        );
      case 'error':
        return (
          <View style={[styles.err, { borderColor: p.red, backgroundColor: 'rgba(248,81,73,0.08)' }]}>
            <Text style={{ color: p.red, fontSize: 13, lineHeight: 18 }}>{item.text}</Text>
          </View>
        );
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      {/* header */}
      <View style={[styles.header, { borderBottomColor: p.border, backgroundColor: p.bg2 }]}>
        <View style={styles.headerRow}>
          <Pressable onPress={onBack} hitSlop={10} style={styles.back}>
            <Text style={{ color: p.accent, fontSize: 22, lineHeight: 24 }}>‹</Text>
            <Text style={{ color: p.accent, fontSize: 14 }}>Sessions</Text>
          </Pressable>
          <Text style={{ color: p.text, fontWeight: '700', fontSize: 14, flex: 1, textAlign: 'center' }} numberOfLines={1}>
            {session.title}
          </Text>
          <View style={{ width: 74 }} />
        </View>
        <View style={styles.pills}>
          <Pressable onPress={() => cycleMode(sessionId)} style={[styles.pill, { borderColor: p.border }]}>
            <Text style={{ color: modeColor(session.mode, p), fontSize: 11.5, fontWeight: '700' }}>
              {MODE_LABEL[session.mode]} ▸
            </Text>
          </Pressable>
          <Pressable onPress={onOpenModels} style={[styles.pill, { borderColor: p.border }]}>
            <Text style={{ color: p.accent, fontSize: 11.5, fontWeight: '600' }} numberOfLines={1}>
              {shortModel(session.model)} ▾
            </Text>
          </Pressable>
          <View style={[styles.pill, { borderColor: p.border }]}>
            <Text style={{ color: p.sub, fontSize: 11.5 }}>
              ${session.cost.toFixed(4)} · {((session.usageP + session.usageC) / 1000).toFixed(1)}k
            </Text>
          </View>
          {isRunning ? (
            <Pressable onPress={abortRun} style={[styles.pill, { borderColor: p.red }]}>
              <Text style={{ color: p.red, fontSize: 11.5, fontWeight: '700' }}>■ Stop</Text>
            </Pressable>
          ) : (
            items.some((i) => i.kind === 'assistant') && (
              <Pressable onPress={() => runTurn(sessionId)} style={[styles.pill, { borderColor: p.border }]}>
                <Text style={{ color: p.green, fontSize: 11.5, fontWeight: '700' }}>↻ continue</Text>
              </Pressable>
            )
          )}
        </View>
      </View>

      {!apiKey && (
        <Pressable onPress={onOpenSettings} style={[styles.noKey, { borderColor: p.yellow, backgroundColor: 'rgba(210,153,34,0.1)' }]}>
          <Text style={{ color: p.text, fontSize: 13 }}>
            ⚠️ No API key configured — <Text style={{ color: p.accent, fontWeight: '600' }}>open Settings</Text> to paste
            your OpenRouter key.
          </Text>
        </Pressable>
      )}

      {/* transcript */}
      <FlatList
        ref={listRef}
        data={items}
        keyExtractor={(i) => i.id}
        renderItem={renderItem}
        contentContainerStyle={{ padding: 14, paddingBottom: 10, flexGrow: 1 }}
        ListEmptyComponent={
          <View style={{ marginTop: 40, gap: 10 }}>
            <Text style={{ color: p.text, fontSize: 17, fontWeight: '700', textAlign: 'center' }}>
              What should we build?
            </Text>
            <Text style={{ color: p.sub, fontSize: 13, textAlign: 'center', marginBottom: 8 }}>
              Workspace: {project?.name ?? '—'} · mode {MODE_LABEL[session.mode]}
            </Text>
            {SUGGESTIONS.map((s) => (
              <Pressable
                key={s}
                onPress={() => sendMessage(sessionId, s)}
                style={({ pressed }) => [
                  styles.suggestion,
                  { borderColor: p.border, backgroundColor: p.card, opacity: pressed ? 0.8 : 1 },
                ]}
              >
                <Text style={{ color: p.text, fontSize: 13.5, lineHeight: 19 }}>{s}</Text>
              </Pressable>
            ))}
          </View>
        }
      />

      {isRunning && !run.pending && (
        <View style={styles.runningBar}>
          <ActivityIndicator size="small" color={p.accent} />
          <Text style={{ color: p.sub, fontSize: 12 }}>agent working — tools appear below as they run…</Text>
        </View>
      )}

      {/* slash popup */}
      {slashMatches.length > 0 && (
        <View style={[styles.slashBox, { backgroundColor: p.card, borderColor: p.border }]}>
          {slashMatches.map((m) => (
            <Pressable key={m.cmd} onPress={() => setText(m.cmd + ' ')} style={styles.slashRow}>
              <Text style={{ color: p.accent, fontFamily: mono, fontSize: 13, fontWeight: '600' }}>{m.cmd}</Text>
              <Text style={{ color: p.sub, fontSize: 12, flex: 1, textAlign: 'right' }} numberOfLines={1}>
                {m.desc}
              </Text>
            </Pressable>
          ))}
        </View>
      )}

      {/* composer */}
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.composer, { borderTopColor: p.border, backgroundColor: p.bg2 }]}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={isRunning ? 'Agent is working…' : 'Message the agent…  / for commands'}
            placeholderTextColor={p.sub}
            multiline
            style={[styles.input, { backgroundColor: p.card, borderColor: p.border, color: p.text }]}
          />
          <Pressable
            onPress={isRunning ? abortRun : send}
            disabled={!isRunning && !text.trim()}
            style={[
              styles.send,
              {
                backgroundColor: isRunning ? p.red : text.trim() ? p.accent : p.card,
                borderColor: isRunning ? p.red : p.border,
              },
            ]}
          >
            <Text style={{ fontSize: 17, color: isRunning ? '#fff' : text.trim() ? p.accentText : p.sub }}>
              {isRunning ? '■' : '↑'}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      <ApprovalSheet />
    </View>
  );
}

function modeColor(mode: Mode, p: ReturnType<typeof usePalette>): string {
  if (mode === 'plan') return p.yellow;
  if (mode === 'auto') return p.red;
  if (mode === 'readonly') return p.purple;
  return p.green;
}

const styles = StyleSheet.create({
  header: { borderBottomWidth: 1, paddingTop: Platform.OS === 'android' ? 8 : 46, paddingBottom: 8 },
  headerRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, marginBottom: 8 },
  back: { flexDirection: 'row', alignItems: 'center', width: 74, gap: 2 },
  pills: { flexDirection: 'row', gap: 6, paddingHorizontal: 12, flexWrap: 'wrap' },
  pill: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 9, paddingVertical: 4, maxWidth: 170 },
  noKey: { margin: 12, marginBottom: 0, borderWidth: 1, borderRadius: radius, padding: 11 },
  bubbleUser: { alignSelf: 'flex-end', maxWidth: '86%', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, marginVertical: 5 },
  err: { borderWidth: 1, borderRadius: radius, padding: 11, marginVertical: 6 },
  suggestion: { borderWidth: 1, borderRadius: radius, padding: 13 },
  runningBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 6 },
  slashBox: { marginHorizontal: 12, marginBottom: 6, borderRadius: radius, borderWidth: 1, overflow: 'hidden' },
  slashRow: { flexDirection: 'row', paddingHorizontal: 12, paddingVertical: 9, gap: 10, alignItems: 'center' },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingTop: 11,
    paddingBottom: 11,
    fontSize: 15,
    maxHeight: 130,
  },
  send: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
