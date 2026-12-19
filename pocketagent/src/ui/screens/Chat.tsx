// Chat — glass header pills, gradient user bubbles, glass tool cards,
// floating composer with gradient send button. Ionicons only.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MODE_LABEL, shortModel, type Mode } from '../../engine/types';
import { type TeamMemberConfig } from '../../engine/team';
import { listModels } from '../../engine/orouter';
import { abortRun, cycleMode, redoLastChange, runTurn, sendMessage, setSessionMode, undoLastChange } from '../../store/runner';
import { useSessions, type Item } from '../../store/sessions';
import { useSettings } from '../../store/settings';
import { useWorkspace } from '../../store/workspaceStore';
import { mono, PAD_TOP, R, usePalette } from '../theme';
import { Glass, GradientButton, Icon, Pill, type IconName } from '../glass';
import { useRunState } from '../useRunState';
import ApprovalSheet from '../components/ApprovalSheet';
import Markdown from '../components/Markdown';
import ToolCard from '../components/ToolCard';

const SLASH = [
  { cmd: '/model', desc: 'switch model' },
  { cmd: '/plan', desc: 'analysis only' },
  { cmd: '/build', desc: 'ask before edits' },
  { cmd: '/auto', desc: 'no prompts' },
  { cmd: '/readonly', desc: 'read tools only' },
  { cmd: '/undo', desc: 'undo file change' },
  { cmd: '/redo', desc: 'redo' },
  { cmd: '/clear', desc: 'clear transcript' },
  { cmd: '/help', desc: 'list commands' },
  { cmd: '/new', desc: 'new session' },
];

const SUGGESTIONS: { icon: IconName; text: string }[] = [
  { icon: 'folder-open', text: 'List my files and explain the project' },
  { icon: 'checkbox', text: 'Create TODO.md with 3 tasks for a habit tracker' },
  { icon: 'flash', text: 'Write debounce() in src/debounce.js and verify with run_js' },
  { icon: 'shield-checkmark', text: 'Review my code for bugs' },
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
  const insets = useSafeAreaInsets();
  const session = useSessions((s) => s.sessions[sessionId]);
  const apiKey = useSettings((s) => s.apiKey);
  const project = useWorkspace((s) => s.projects[session?.projectId ?? ''] ?? s.projects[s.activeId]);
  const run = useRunState();
  const [text, setText] = useState('');
  const listRef = useRef<FlatList<Item>>(null);
  const [teamOpen, setTeamOpen] = useState(false);
  const [teamSel, setTeamSel] = useState<TeamMemberConfig[]>([]);
  const [teamOptions, setTeamOptions] = useState<string[]>([]);
  const [teamErr, setTeamErr] = useState<string | null>(null);
  const [teamBusy, setTeamBusy] = useState(false);
  const [teamToolsSel, setTeamToolsSel] = useState<'none' | 'role'>('none');

  const openTeam = async () => {
    if (!session) return;
    setTeamSel((session.team ?? []).map((m) => (typeof m === 'string' ? { model: m } : m)));
    setTeamToolsSel(session.teamTools ?? 'none');
    setTeamErr(null);
    setTeamOpen(true);
    if (!teamOptions.length) {
      setTeamBusy(true);
      try {
        const list = await listModels(useSettings.getState().baseUrl);
        setTeamOptions(list.map((m) => m.id));
      } catch {
        setTeamErr('Could not load your model list — check the API key and connection.');
      } finally {
        setTeamBusy(false);
      }
    }
  };

  const toggleTeamModel = (id: string) => {
    setTeamErr(null);
    setTeamSel((cur) => {
      if (cur.some((m) => m.model === id)) return cur.filter((m) => m.model !== id);
      if (cur.length >= 2) {
        setTeamErr('A team has the lead + up to 2 extra models (3 total).');
        return cur;
      }
      return [...cur, { model: id }];
    });
  };

  // Per-member provider override (opt-in): a member may use its own baseUrl/apiKey
  // instead of the session's — e.g. a local lmstudio/ollama reviewer alongside a
  // cloud lead. Empty fields fall back to session settings.
  const setMemberField = (model: string, field: 'baseUrl' | 'apiKey', value: string) => {
    setTeamSel((cur) => cur.map((m) => (m.model === model ? { ...m, [field]: value || undefined } : m)));
  };

  const saveTeam = () => {
    useSessions.getState().patch(sessionId, {
      team: teamSel.length ? teamSel : undefined,
      teamTools: teamToolsSel,
    });
    setTeamOpen(false);
  };

  const items = session?.items ?? [];
  const isRunning = run.running && run.sessionId === sessionId;
  const lastLen = items.length ? items[items.length - 1].kind === 'assistant' ? (items[items.length - 1] as any).text?.length ?? 0 : 0 : 0;

  useEffect(() => {
    const t = setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    return () => clearTimeout(t);
  }, [items.length, lastLen]);

  const slashMatches = useMemo(() => {
    if (!text.startsWith('/')) return [];
    const head = text.split(/\s/)[0];
    return SLASH.filter((s) => s.cmd.startsWith(head)).slice(0, 5);
  }, [text]);

  if (!session) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: p.sub }}>Session not found</Text>
        <Pressable onPress={onBack} style={{ marginTop: 12 }}>
          <Text style={{ color: p.accent, fontWeight: '600' }}>Back to sessions</Text>
        </Pressable>
      </View>
    );
  }

  const send = async () => {
    const t = text.trim();
    if (!t || isRunning) return;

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
          note(label ? `Undid: ${label}` : 'Nothing to undo');
          setText('');
          return;
        }
        case '/redo': {
          const label = redoLastChange(session.projectId);
          note(label ? `Redid: ${label}` : 'Nothing to redo');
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
          break;
      }
    }

    setText('');
    await sendMessage(sessionId, t);
  };

  const modeTone: Record<Mode, 'ok' | 'warn' | 'danger' | 'neutral'> = {
    build: 'ok',
    plan: 'warn',
    auto: 'danger',
    readonly: 'neutral',
  };

  const renderItem = ({ item }: { item: Item }) => {
    switch (item.kind) {
      case 'user':
        return (
          <View style={styles.userWrap}>
            <LinearGradientBubble>
              <Text style={styles.userText}>{item.text}</Text>
            </LinearGradientBubble>
          </View>
        );
      case 'assistant':
        return (
          <View style={{ marginVertical: 5 }}>
            {item.text ? (
              <Markdown text={item.text} />
            ) : item.streaming ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                <ActivityIndicator size="small" color={p.accent} />
                <Text style={{ color: p.sub, fontSize: 12.5 }}>thinking</Text>
              </View>
            ) : null}
            {(item.toolCalls?.length || item.usage) && !item.streaming ? (
              <View style={styles.metaRow}>
                {item.toolCalls && item.toolCalls.length > 0 && (
                  <Pill>
                    <Icon name="construct" size={10} color={p.sub} />
                    {item.toolCalls.length} call{item.toolCalls.length > 1 ? 's' : ''}
                  </Pill>
                )}
                {item.usage && (
                  <Pill>
                    <Text style={{ fontFamily: mono, color: p.faint, fontSize: 10 }}>
                      ↑{item.usage.p} ↓{item.usage.c}
                      {item.cost ? ` · $${item.cost.toFixed(5)}` : ''}
                    </Text>
                  </Pill>
                )}
              </View>
            ) : null}
          </View>
        );
      case 'tool':
        return <ToolCard item={item} />;
      case 'team':
        return (
          <View style={[styles.teamWrap, { borderColor: p.glassBorder, backgroundColor: p.glassTint }]}>
            <View style={styles.teamHead}>
              <View style={[styles.teamDot, { backgroundColor: item.phase === 'work' ? p.accent : p.green }]} />
              <Text style={{ color: p.text, fontSize: 12, fontWeight: '700', flex: 1 }} numberOfLines={1}>
                {item.phase === 'work' ? 'working' : 'review'} · {shortModel(item.model)}
              </Text>
              {item.role ? (
                <View style={[styles.teamTag, { borderColor: p.sub }]}>
                  <Text style={{ color: p.sub, fontSize: 9.5, fontWeight: '800' }}>{item.role.toUpperCase()}</Text>
                </View>
              ) : null}
              {item.usage && (
                <Text style={{ fontFamily: mono, color: p.faint, fontSize: 10 }}>
                  ↑{item.usage.p} ↓{item.usage.c}
                  {item.cost ? ` · $${item.cost.toFixed(5)}` : ''}
                </Text>
              )}
            </View>
            <Markdown text={item.text} />
          </View>
        );
      case 'note':
        return (
          <View style={styles.noteWrap}>
            <Icon name="information-circle-outline" size={13} color={p.faint} />
            <Text style={{ color: p.faint, fontSize: 12, flex: 1, textAlign: 'center' }}>{item.text}</Text>
            <View style={{ width: 13 }} />
          </View>
        );
      case 'error':
        return (
          <Glass radius={R.md} style={{ marginVertical: 6 }} contentStyle={styles.errContent}>
            <Icon name="warning" size={15} color={p.red} />
            <Text style={{ color: p.red, fontSize: 13, lineHeight: 18.5, flex: 1 }}>{item.text}</Text>
          </Glass>
        );
    }
  };

  return (
    <View style={{ flex: 1 }}>
      {/* glass header */}
      <View style={styles.headerWrap} pointerEvents="box-none">
        <Glass radius={R.lg} strong glow contentStyle={styles.header}>
          <View style={styles.headerTop}>
            <Pressable onPress={onBack} hitSlop={10} style={styles.backBtn}>
              <Icon name="chevron-back" size={22} color={p.accent} />
              <Text style={{ color: p.accent, fontSize: 14, fontWeight: '600' }}>Sessions</Text>
            </Pressable>
            <Text style={{ color: p.text, fontWeight: '700', fontSize: 14.5, flex: 1, textAlign: 'center' }} numberOfLines={1}>
              {session.title}
            </Text>
            <View style={{ width: 96 }} />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pillRow}>
            <Pill tone={modeTone[session.mode]} onPress={() => cycleMode(sessionId)}>
              {MODE_LABEL[session.mode]}
              <Icon name="chevron-down" size={11} color={p.sub} />
            </Pill>
            <Pill tone="accent" onPress={onOpenModels}>
              <Icon name="sparkles" size={11} color={p.accent} />
              {shortModel(session.model)}
              <Icon name="chevron-down" size={11} color={p.accent} />
            </Pill>
            <Pill tone={session.team?.length ? 'ok' : 'neutral'} onPress={openTeam}>
              <Icon name="people" size={11} color={session.team?.length ? p.green : p.sub} />
              {session.team?.length ? `Team ×${session.team.length + 1}` : 'Team'}
            </Pill>
            {isRunning && run.teamStatus ? (
              <Pill tone="warn">
                <Text style={{ color: p.yellow, fontSize: 10.5, fontWeight: '700' }}>{run.teamStatus}</Text>
              </Pill>
            ) : null}
            {isRunning ? (
              <Pill tone="danger" onPress={abortRun}>
                <Icon name="stop" size={10} color={p.red} />
                Stop
              </Pill>
            ) : (
              <Pill>
                <Text style={{ fontFamily: mono, color: p.sub, fontSize: 10.5 }}>
                  ${session.cost.toFixed(4)} · {((session.usageP + session.usageC) / 1000).toFixed(1)}k
                </Text>
              </Pill>
            )}
            {!isRunning && items.some((i) => i.kind === 'assistant') && (
              <Pill tone="ok" onPress={() => runTurn(sessionId)}>
                <Icon name="refresh" size={11} color={p.green} />
                continue
              </Pill>
            )}
          </ScrollView>
        </Glass>
      </View>

      {!apiKey && (
        <Pressable onPress={onOpenSettings} style={styles.noKeyWrap}>
          <Glass radius={R.md} contentStyle={styles.noKey}>
            <Icon name="warning" size={15} color={p.yellow} />
            <Text style={{ color: p.text, fontSize: 12.5, flex: 1 }}>
              No API key — <Text style={{ color: p.accent, fontWeight: '700' }}>open Settings</Text> to add your
              OpenRouter key.
            </Text>
          </Glass>
        </Pressable>
      )}

      <FlatList
        ref={listRef}
        data={items}
        keyExtractor={(i) => i.id}
        renderItem={renderItem}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 8, paddingBottom: 12, flexGrow: 1 }}
        ListEmptyComponent={
          <View style={{ marginTop: 48, gap: 11, paddingHorizontal: 6 }}>
            <View style={[styles.emptyIcon, { backgroundColor: p.accentSoft, borderColor: p.accent }]}>
              <Icon name="terminal" size={26} color={p.accent} />
            </View>
            <Text style={{ color: p.text, fontSize: 18, fontWeight: '800', textAlign: 'center' }}>
              What should we build?
            </Text>
            <Text style={{ color: p.sub, fontSize: 12.5, textAlign: 'center', marginBottom: 10 }}>
              {project?.name ?? 'workspace'} · {MODE_LABEL[session.mode]} mode
            </Text>
            {SUGGESTIONS.map((s) => (
              <Pressable
                key={s.text}
                onPress={() => sendMessage(sessionId, s.text)}
                style={({ pressed }) => [
                  styles.suggestion,
                  { backgroundColor: pressed ? p.accentSoft : p.glassTint, borderColor: p.glassBorder },
                ]}
              >
                <Icon name={s.icon} size={15} color={p.accent} />
                <Text style={{ color: p.text, fontSize: 13.5, flex: 1, lineHeight: 18.5 }}>{s.text}</Text>
                <Icon name="arrow-forward" size={13} color={p.faint} />
              </Pressable>
            ))}
          </View>
        }
      />

      {isRunning && !run.pending && (
        <View style={styles.runningBar}>
          <ActivityIndicator size="small" color={p.accent} />
          <Text style={{ color: p.sub, fontSize: 11.5 }}>agent working</Text>
        </View>
      )}

      {slashMatches.length > 0 && (
        <Glass radius={R.md} style={styles.slashBox} contentStyle={{ paddingVertical: 4 }}>
          {slashMatches.map((m) => (
            <Pressable key={m.cmd} onPress={() => setText(m.cmd + ' ')} style={styles.slashRow}>
              <Text style={{ color: p.accent, fontFamily: mono, fontSize: 13, fontWeight: '700' }}>{m.cmd}</Text>
              <Text style={{ color: p.faint, fontSize: 12, flex: 1, textAlign: 'right' }} numberOfLines={1}>
                {m.desc}
              </Text>
            </Pressable>
          ))}
        </Glass>
      )}

      {/* composer */}
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.composerWrap, { paddingBottom: Math.max(12, insets.bottom + 10) }]} pointerEvents="box-none">
          <Glass radius={28} strong glow contentStyle={styles.composer}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={isRunning ? 'Agent is working…' : 'Message the agent'}
              placeholderTextColor={p.faint}
              multiline
              style={[styles.input, { color: p.text }]}
            />
            {isRunning ? (
              <GradientButton size={40} danger onPress={abortRun}>
                <Icon name="stop" size={15} color="#fff" />
              </GradientButton>
            ) : (
              <GradientButton size={40} disabled={!text.trim()} onPress={send}>
                <Icon name="arrow-up" size={17} color="#fff" />
              </GradientButton>
            )}
          </Glass>
        </View>
      </KeyboardAvoidingView>

      {/* multi-model team picker */}
      <Modal visible={teamOpen} transparent animationType="fade" onRequestClose={() => setTeamOpen(false)}>
        <Pressable style={styles.teamBackdrop} onPress={() => setTeamOpen(false)}>
          <View style={[styles.teamModal, { backgroundColor: p.bg, borderColor: p.glassBorder }]}>
            <View style={styles.teamModalHead}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: p.text, fontSize: 16, fontWeight: '800' }}>Model team</Text>
                <Text style={{ color: p.sub, fontSize: 12, lineHeight: 17, marginTop: 4 }}>
                  Members work the task in parallel, review each other, then the lead synthesizes
                  the answer with tools. Pick up to 2 extra models.
                </Text>
              </View>
              <Pressable onPress={() => setTeamOpen(false)} hitSlop={10}>
                <Icon name="close" size={20} color={p.sub} />
              </Pressable>
            </View>

            {/* lead row */}
            <View style={[styles.teamRow, { borderColor: p.glassBorder, backgroundColor: p.glassTint }]}>
              <Icon name="sparkles" size={15} color={p.accent} />
              <Text style={{ color: p.text, fontSize: 13.5, fontWeight: '600', flex: 1 }} numberOfLines={1}>
                {shortModel(session.model)}
              </Text>
              <View style={[styles.teamTag, { borderColor: p.accent }]}>
                <Text style={{ color: p.accent, fontSize: 9.5, fontWeight: '800' }}>LEAD</Text>
              </View>
            </View>

            {/* member tool grants */}
            <View style={{ marginTop: 12 }}>
              <Text style={{ color: p.sub, fontSize: 12.5, fontWeight: '700', marginBottom: 6 }}>
                Member tools
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {(['none', 'role'] as const).map((mode) => {
                  const on = teamToolsSel === mode;
                  return (
                    <Pressable
                      key={mode}
                      onPress={() => setTeamToolsSel(mode)}
                      style={({ pressed }) => [
                        styles.teamBtn,
                        {
                          flex: 1,
                          borderColor: on ? p.accent : p.glassBorder,
                          backgroundColor: on ? p.accentSoft : p.glassTint,
                          opacity: pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Text style={{ color: on ? p.accent : p.sub, fontSize: 12.5, fontWeight: '800' }}>
                        {mode === 'none' ? 'Off (v5)' : 'Role-based'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text style={{ color: p.faint, fontSize: 11, lineHeight: 15, marginTop: 6 }}>
                Role-based grants enforce each member's role (Architect = none, Reviewer = read-only, Builder = full). Off keeps members tool-less like v5.
              </Text>
            </View>

            {teamBusy && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 }}>
                <ActivityIndicator size="small" color={p.accent} />
                <Text style={{ color: p.sub, fontSize: 12.5 }}>loading models…</Text>
              </View>
            )}

            {teamOptions
              .filter((id) => id !== session.model)
              .slice(0, 60)
              .map((id) => {
                const on = teamSel.some((m) => m.model === id);
                const cfg = teamSel.find((m) => m.model === id);
                return (
                  <View key={id}>
                    <Pressable
                      onPress={() => toggleTeamModel(id)}
                      style={({ pressed }) => [
                        styles.teamRow,
                        {
                          borderColor: on ? p.accent : p.glassBorder,
                          backgroundColor: on ? p.accentSoft : p.glassTint,
                          opacity: pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Icon name={on ? 'checkbox' : 'square-outline'} size={15} color={on ? p.accent : p.sub} />
                      <Text style={{ color: p.text, fontSize: 13.5, flex: 1 }} numberOfLines={1}>
                        {shortModel(id)}
                      </Text>
                      <Text style={{ fontFamily: mono, color: p.faint, fontSize: 10 }} numberOfLines={1}>
                        {id}
                      </Text>
                    </Pressable>
                    {on && (
                      <View style={styles.teamProvider}>
                        <Text style={{ color: p.sub, fontSize: 11, fontWeight: '700' }}>Custom provider (optional)</Text>
                        <TextInput
                          value={cfg?.baseUrl ?? ''}
                          onChangeText={(v) => setMemberField(id, 'baseUrl', v)}
                          placeholder="Base URL (e.g. http://localhost:1234/v1)"
                          placeholderTextColor={p.faint}
                          autoCapitalize="none"
                          autoCorrect={false}
                          style={[styles.teamInput, { color: p.text }]}
                        />
                        <TextInput
                          value={cfg?.apiKey ?? ''}
                          onChangeText={(v) => setMemberField(id, 'apiKey', v)}
                          placeholder="API key (optional)"
                          placeholderTextColor={p.faint}
                          secureTextEntry
                          autoCapitalize="none"
                          autoCorrect={false}
                          style={[styles.teamInput, { color: p.text }]}
                        />
                      </View>
                    )}
                  </View>
                );
              })}

            {teamErr && (
              <Text style={{ color: p.red, fontSize: 12, marginTop: 8, lineHeight: 17 }}>{teamErr}</Text>
            )}

            <View style={{ flexDirection: 'row', gap: 9, marginTop: 14 }}>
              <Pressable
                onPress={() => {
                  setTeamSel([]);
                  useSessions.getState().patch(sessionId, { team: undefined });
                  setTeamOpen(false);
                }}
                style={({ pressed }) => [
                  styles.teamBtn,
                  { borderColor: p.glassBorder, opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Text style={{ color: p.sub, fontSize: 13, fontWeight: '700' }}>Turn off</Text>
              </Pressable>
              <Pressable
                onPress={saveTeam}
                style={({ pressed }) => [
                  styles.teamBtn,
                  { backgroundColor: p.accent, opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <Text style={{ color: '#fff', fontSize: 13, fontWeight: '800' }}>
                  {teamSel.length ? `Start team (×${teamSel.length + 1})` : 'Save'}
                </Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Modal>

      <ApprovalSheet />
    </View>
  );
}

/** Gradient user bubble. */
function LinearGradientBubble({ children }: { children: React.ReactNode }) {
  const p = usePalette();
  return (
    <View
      style={[
        styles.userBubble,
        { backgroundColor: p.accent, shadowColor: p.accent, shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 3 },
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  headerWrap: { paddingHorizontal: 12, paddingTop: PAD_TOP },
  header: { paddingHorizontal: 12, paddingVertical: 10, gap: 9 },
  headerTop: { flexDirection: 'row', alignItems: 'center' },
  backBtn: { flexDirection: 'row', alignItems: 'center', width: 96, gap: 1 },
  pillRow: { flexDirection: 'row', gap: 6, alignItems: 'center', paddingRight: 4 },
  noKeyWrap: { paddingHorizontal: 14, marginTop: 10 },
  noKey: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 12, paddingVertical: 10 },
  userWrap: { alignItems: 'flex-end', marginVertical: 5 },
  userBubble: { maxWidth: '86%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10 },
  userText: { color: '#fff', fontSize: 14.5, lineHeight: 20.5 },
  metaRow: { flexDirection: 'row', gap: 6, marginTop: 6, flexWrap: 'wrap' },
  teamWrap: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 12, marginVertical: 5 },
  teamHead: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 7 },
  teamDot: { width: 7, height: 7, borderRadius: 4 },
  teamBackdrop: { flex: 1, backgroundColor: 'rgba(2,5,12,0.6)', justifyContent: 'center', padding: 26 },
  teamModal: { borderWidth: 1, borderRadius: 18, padding: 16 },
  teamModalHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 12 },
  teamRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 11, paddingHorizontal: 12, paddingVertical: 11, marginBottom: 7 },
  teamTag: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  teamBtn: { flex: 1, alignItems: 'center', borderRadius: 12, paddingVertical: 12, borderWidth: 1 },
  teamProvider: { marginHorizontal: 4, marginTop: -2, marginBottom: 10, padding: 10, gap: 7, borderWidth: 1, borderColor: 'rgba(127,127,127,0.25)', borderRadius: 11, backgroundColor: 'rgba(127,127,127,0.06)' },
  teamInput: { borderWidth: 1, borderColor: 'rgba(127,127,127,0.3)', borderRadius: 9, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13 },
  noteWrap: { flexDirection: 'row', alignItems: 'center', gap: 7, marginVertical: 7, paddingHorizontal: 18 },
  errContent: { flexDirection: 'row', gap: 9, paddingHorizontal: 12, paddingVertical: 11, alignItems: 'flex-start' },
  emptyIcon: {
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: R.md,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  runningBar: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 18, paddingVertical: 5 },
  slashBox: { marginHorizontal: 14, marginBottom: 6 },
  slashRow: { flexDirection: 'row', paddingHorizontal: 13, paddingVertical: 9, gap: 10, alignItems: 'center' },
  composerWrap: { paddingHorizontal: 12, paddingTop: 4 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 9, paddingLeft: 16, paddingRight: 7, paddingVertical: 7 },
  input: { flex: 1, fontSize: 15, maxHeight: 120, paddingTop: 10, paddingBottom: 10, lineHeight: 20 },
});
