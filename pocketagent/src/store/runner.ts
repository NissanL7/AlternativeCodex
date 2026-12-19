// Runner — wires the pure engine loop into the stores and the UI.
// Owns: running state, pending approvals, streaming item lifecycle,
// compaction, cost accounting, subagents, abort.

import { runLoop, type LoopHooks } from '../engine/agent';
import { compactMessages } from '../engine/compact';
import { getKeyInfo, costOf, listModels, modelSupportsTools } from '../engine/orouter';
import { collectMcpTools, executeMcpTool, isMcpTool } from '../engine/mcp';
import { connectAllEnabled, finalizeAllConnectors } from '../engine/connectors';
import type { ORModel } from '../engine/types';
import { effectiveEffect, toolsForMode } from '../engine/permissions';
import { allSkills } from '../engine/skills';
import { buildSystemPrompt } from '../engine/prompt';
import { memberReviewPrompt, memberWorkPrompt, roleForIndex, teamRoster, teamStatusLabel, DEFAULT_MEMBER_BUDGET, classifyMemberError, roleToolGrant, teamHint, type TeamMemberSpec, type MemberOutcomeKind, type TeamMemberConfig, type TeamRosterEntry } from '../engine/team';
import { TOOLS, executeTool, type ToolCtx } from '../engine/tools';
import { Workspace, type WSData } from '../engine/workspace';
import type { ApprovalChoice, Decision, Mode, ToolCall } from '../engine/types';
import { buildTranscript, uid, useSessions, type Item, type Session } from './sessions';
import { useSettings } from './settings';
import { useWorkspace, type Project } from './workspaceStore';

// ---------- transient run state (not persisted) ----------

interface PendingApproval {
  id: string;
  tool: string;
  args: string;
  description: string;
  resolve(choice: ApprovalChoice): void;
}

interface RunState {
  running: boolean;
  sessionId: string | null;
  abortFlag: boolean;
  pending: PendingApproval | null;
  models: ORModel[] | null;
  modelsError: string | null;
  modelsAt: number;
  /** transient label while the multi-model team is working ("Team · …") */
  teamStatus?: string;
}

let runState: RunState = {
  running: false,
  sessionId: null,
  abortFlag: false,
  pending: null,
  models: null,
  modelsError: null,
  modelsAt: 0,
};

const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function subscribeRun(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getRun(): RunState {
  return runState;
}

function setRun(p: Partial<RunState>) {
  runState = { ...runState, ...p };
  emit();
}

// ---------- model catalog ----------

export async function loadModels(force = false): Promise<void> {
  const { models, modelsAt } = runState;
  if (!force && models && Date.now() - modelsAt < 10 * 60 * 1000) return;
  setRun({ modelsError: null });
  try {
    const { baseUrl } = useSettings.getState();
    const data = await listModels(baseUrl);
    data.sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id));
    setRun({ models: data, modelsAt: Date.now() });
  } catch (e: any) {
    setRun({ modelsError: e?.message ?? String(e) });
  }
}

export function findModel(id: string): ORModel | undefined {
  return runState.models?.find((m) => m.id === id);
}

// ---------- approval resolution from the UI ----------

export function resolveApproval(choice: ApprovalChoice) {
  const p = runState.pending;
  if (!p) return;
  setRun({ pending: null });
  p.resolve(choice);
}

export function cancelApproval() {
  resolveApproval('deny');
}

// ---------- abort ----------

let abortHandle: { abort(): void } | null = null;

/** Reset every session's per-tool always-allow/deny overrides. */
export function clearSessionApprovals(): void {
  const s = useSessions.getState();
  for (const id of Object.keys(s.sessions)) {
    const sess = s.sessions[id];
    if (sess?.overrides && Object.keys(sess.overrides).length > 0) {
      s.patch(id, { overrides: {} });
    }
  }
}

export function abortRun() {
  setRun({ abortFlag: true });
  cancelActiveTeam();
  finalizeAllConnectors(); // release connector sessions on unload (non-blocking)
  abortHandle?.abort();
}

/** Remove a session and finalize any connectors it had registered (unload path). */
export function removeSession(id: string): void {
  finalizeAllConnectors();
  useSessions.getState().remove(id);
}

// ---------- helpers ----------

function projectFor(session: Session): Project {
  const ws = useWorkspace.getState();
  return ws.projects[session.projectId] ?? ws.projects[ws.activeId];
}

function sessionPatch(id: string, p: Partial<Session>) {
  useSessions.getState().patch(id, p);
}

function addItem(sessionId: string, item: Item) {
  useSessions.getState().addItem(sessionId, item);
}

function updateItem(sessionId: string, itemId: string, p: Partial<Item>) {
  useSessions.getState().updateItem(sessionId, itemId, p);
}

function makeWsCtx(projectId: string): { getWS(): WSData; setWS(d: WSData): void } {
  return {
    getWS: () => useWorkspace.getState().projects[projectId].ws,
    setWS: (d) => useWorkspace.getState().updateWS(projectId, d),
  };
}

// ---------- main entry ----------

export async function sendMessage(sessionId: string, text: string): Promise<void> {
  const sessions = useSessions.getState();
  const session = sessions.sessions[sessionId];
  if (!session || runState.running) return;

  const settings = useSettings.getState();
  if (!settings.apiKey.trim()) {
    addItem(sessionId, {
      kind: 'error',
      id: uid(),
      text: 'No OpenRouter API key set. Open Settings and paste your key from openrouter.ai/keys.',
      at: Date.now(),
    });
    return;
  }

  const trimmed = text.trim();
  if (!trimmed) return;

  addItem(sessionId, { kind: 'user', id: uid(), text: trimmed, at: Date.now() });
  if (session.items.filter((i) => i.kind === 'user').length <= 1) {
    const title = trimmed.replace(/\s+/g, ' ').slice(0, 42) + (trimmed.length > 42 ? '…' : '');
    sessionPatch(sessionId, { title });
    // keep the session's storage folder name in sync with the title
    const wss = useWorkspace.getState();
    if (wss.projects[session.projectId]) wss.renameProject(session.projectId, title);
  }

  await runTurn(sessionId, { team: true });
}

/** Run one agent turn (no new user message). */
/**
 * Multi-model team rounds: every roster member works the task in parallel,
 * then everyone reviews everyone else's contribution. Results land as `team`
 * items (visible in the chat + the transcript) so the lead model's normal
 * tool-loop turn afterwards sees the whole discussion and synthesizes it.
 */
// ---------- multi-model team: member runner + supervisor ----------

export type MemberOutcome =
  | { ok: true; text: string; p: number; c: number; cost: number }
  | { ok: false; kind: MemberOutcomeKind; error: string };

interface MemberRunCtx {
  sessionId: string;
  task: string;
  roster: string[];
  aborted: boolean[];
  timers: ReturnType<typeof setTimeout>[];
}

// Build the lead-facing roster (model + role per member) for the team hint.
function teamRosterInfo(session: Session): TeamRosterEntry[] {
  return teamRoster(session.model, session.team).map((model, i) => ({ model, role: roleForIndex(i) }));
}

// One member's generation. Pure: returns a structured outcome; the supervisor
// owns all store writes so a timed-out background run can't double-write.
async function runMember(spec: TeamMemberSpec, idx: number, phase: 'work' | 'review', ctx: MemberRunCtx): Promise<MemberOutcome> {
  const settings = useSettings.getState();
  const apiKey = spec.apiKey ?? settings.apiKey;
  const baseUrl = spec.baseUrl ?? settings.baseUrl;
  const sys =
    phase === 'work'
      ? memberWorkPrompt({ role: spec.role, model: spec.model, roster: ctx.roster, task: ctx.task })
      : memberReviewPrompt({ role: spec.role, model: spec.model, roster: ctx.roster, task: ctx.task });
  const cur = useSessions.getState().sessions[ctx.sessionId];
  if (!cur) return { ok: false, kind: 'error', error: 'session gone' };
  const transcript = buildTranscript(cur.items);
  // Stage 4: role-based tool grants are enforced only when the session opts in
  // (teamTools:'role'); otherwise members stay tool-less like v5.
  const memberTools = cur.teamTools === 'role' ? roleToolGrant(spec.role, TOOLS) : [];
  try {
    const result = await runLoop({
      apiKey,
      baseUrl,
      model: spec.model,
      messages: [{ role: 'system', content: sys }, ...transcript],
      tools: memberTools,
      maxSteps: spec.budget?.maxSteps ?? 1,
      maxTokens: spec.budget?.maxTokens ?? 1500,
      hooks: {
        onTextDelta: () => {},
        onStepStart: () => {},
        onStepDone: () => {},
        requestApproval: async () => 'deny' as const,
        onToolStart: () => {},
        onToolEnd: () => {},
        shouldAbort: () => ctx.aborted[idx] || runState.abortFlag,
      },
      decide: async () => 'deny' as const,
      execute: async () => ({ result: '{}', changed: false }),
      title: settings.attributionTitle,
      referer: typeof location !== 'undefined' ? location.origin : undefined,
    });
    if (ctx.aborted[idx] && !runState.abortFlag) return { ok: false, kind: 'timeout', error: 'timed out' };
    if (runState.abortFlag || result.stop === 'aborted') return { ok: false, kind: 'error', error: 'aborted' };
    let text = '';
    for (let i = result.messages.length - 1; i >= 0; i--) {
      const m = result.messages[i];
      if (m.role === 'assistant' && typeof m.content === 'string') {
        text = m.content;
        break;
      }
    }
    if (result.stop === 'error' || !text.trim()) {
      return { ok: false, kind: result.stop === 'error' ? 'error' : 'empty', error: result.stop === 'error' ? result.error ?? 'error' : 'empty' };
    }
    const p = result.usage.prompt;
    const c = result.usage.completion;
    const cost = costOf(findModel(spec.model), { prompt_tokens: p, completion_tokens: c });
    return { ok: true, text: text.trim(), p, c, cost };
  } catch (e: any) {
    return { ok: false, kind: classifyMemberError(e), error: e?.message ?? String(e) };
  }
}

// Supervisor: per-member watchdog + one-step reconnect ladder. A member that
// overruns its budget (or wedges) is force-skipped instead of hanging the turn
// (ports Hermes's wedged-recovery / polling-stall watchdogs).
async function runMemberSupervised(spec: TeamMemberSpec, idx: number, phase: 'work' | 'review', ctx: MemberRunCtx): Promise<MemberOutcome> {
  const budget = spec.budget ?? DEFAULT_MEMBER_BUDGET;
  for (let attempt = 1; attempt <= 2; attempt++) {
    ctx.aborted[idx] = false;
    const timer = setTimeout(() => {
      ctx.aborted[idx] = true;
    }, budget.timeoutMs);
    ctx.timers.push(timer);
    const timeout = new Promise<MemberOutcome>((resolve) =>
      setTimeout(() => resolve({ ok: false, kind: 'timeout', error: 'timeout' }), budget.timeoutMs + 1000),
    );
    const res = await Promise.race([runMember(spec, idx, phase, ctx), timeout]);
    clearTimeout(timer);
    if (res.ok) return res;
    // auth/empty are non-retryable; timeout/error get one backoff retry.
    const retryable = res.kind === 'timeout' || res.kind === 'error';
    if (retryable && attempt < 2) {
      await new Promise((r) => setTimeout(r, 500 * attempt));
      continue;
    }
    return res;
  }
  return { ok: false, kind: 'error', error: 'exhausted' };
}

function commitMemberOutcome(sessionId: string, spec: TeamMemberSpec, phase: 'work' | 'review', outcome: MemberOutcome): void {
  if (runState.abortFlag) return;
  if (outcome.ok) {
    const { text, p, c, cost } = outcome;
    addItem(sessionId, {
      kind: 'team',
      id: uid('tm'),
      model: spec.model,
      role: spec.role,
      phase,
      text,
      at: Date.now(),
      usage: p || c ? { p, c } : undefined,
      cost: cost || undefined,
    });
    if (p || c) {
      const sess = useSessions.getState().sessions[sessionId];
      if (sess) sessionPatch(sessionId, { usageP: sess.usageP + p, usageC: sess.usageC + c, cost: sess.cost + cost });
    }
    return;
  }
  const why =
    outcome.kind === 'auth'
      ? `has an auth/key problem (${outcome.error})`
      : outcome.kind === 'empty'
      ? 'returned nothing'
      : outcome.kind === 'timeout'
      ? 'timed out'
      : `failed: ${outcome.error}`;
  addItem(sessionId, { kind: 'note', id: uid(), text: `Team member ${spec.model} ${why} — continuing without it.`, at: Date.now() });
}

/**
 * Multi-model team rounds: every roster member works the task in parallel,
 * then everyone reviews everyone else's contribution. Results land as `team`
 * items (visible in the chat + the transcript) so the lead model's normal
 * tool-loop turn afterwards sees the whole discussion and synthesizes it.
 */
// Stage 11: per-member task handles. Held for the duration of a team run so the
// whole team can be force-cancelled (Stop button / global abort) deterministically,
// without blocking usage crediting of members that already committed their outcome.
let activeTeam: { aborted: boolean[]; timers: ReturnType<typeof setTimeout>[] } | null = null;
export function cancelActiveTeam(): void {
  if (!activeTeam) return;
  // mutate in place — runOnes hold this same array reference, so reassigning it
  // would not actually flip their per-member abort flags.
  activeTeam.aborted.fill(true);
  activeTeam.timers.forEach(clearTimeout);
}

export async function runTeamRounds(sessionId: string): Promise<void> {
  const start = useSessions.getState().sessions[sessionId];
  if (!start?.team?.length) return;
  const settings = useSettings.getState();
  if (!settings.apiKey.trim()) return;

  // Stage 10: build the full roster as configs — lead first (uses session
  // settings), then extras which may each carry their own baseUrl/apiKey. Dedupe
  // + cap at 3, mirroring teamRoster's contract.
  const raw = start.team ?? [];
  const configs: TeamMemberConfig[] = [{ model: start.model }];
  for (const m of raw) {
    const cfg: TeamMemberConfig = typeof m === 'string' ? { model: m } : { model: m.model, baseUrl: m.baseUrl, apiKey: m.apiKey };
    if (!cfg.model) continue;
    if (cfg.model !== start.model && !configs.some((c) => c.model === cfg.model)) configs.push(cfg);
    if (configs.length >= 3) break;
  }
  const lastUser = [...start.items].reverse().find((i) => i.kind === 'user');
  const task = lastUser && lastUser.kind === 'user' ? lastUser.text : '';

  // pre-flight capability probe (port Hermes PASSIVE check_fn): skip members
  // whose model isn't in the catalog before spending any generation.
  const specs: { spec: TeamMemberSpec; idx: number }[] = [];
  const catalog = runState.models; // loaded catalog, or null if not yet fetched
  configs.forEach((cfg, idx) => {
    const role = roleForIndex(idx);
    // best-effort: only skip when we actually HAVE a catalog and the model is
    // absent from it. If the catalog is null (not loaded yet) we can't verify,
    // so let the active run attempt it and handle any error downstream. A member
    // with its own baseUrl points at a different server, so its model id won't be
    // in the (cloud) catalog — never skip those on a cloud-catalog miss.
    const usesSessionCatalog = !cfg.baseUrl;
    if (usesSessionCatalog && catalog && !catalog.some((m) => m.id === cfg.model)) {
      addItem(sessionId, { kind: 'note', id: uid(), text: `Team member ${cfg.model} is not in your model list — skipped.`, at: Date.now() });
      return;
    }
    specs.push({ spec: { model: cfg.model, role, baseUrl: cfg.baseUrl, apiKey: cfg.apiKey, budget: DEFAULT_MEMBER_BUDGET }, idx });
  });
  if (!specs.length) return;

  const roster = specs.map((s) => s.spec.model);
  const n = specs.length;
  const aborted: boolean[] = new Array(configs.length).fill(false);
  const timers: ReturnType<typeof setTimeout>[] = [];
  // Stage 11: publish the per-member handles so a stop/abort can cancel everything.
  activeTeam = { aborted, timers };

  const runOne = async (entry: { spec: TeamMemberSpec; idx: number }, si: number, phase: 'work' | 'review'): Promise<void> => {
    if (runState.abortFlag) return;
    setRun({ teamStatus: teamStatusLabel(phase, entry.spec.model, si, n) });
    const ctx: MemberRunCtx = { sessionId, task, roster, aborted, timers };
    const outcome = await runMemberSupervised(entry.spec, entry.idx, phase, ctx);
    commitMemberOutcome(sessionId, entry.spec, phase, outcome);
  };

  try {
    // round 1 — distributed work, everyone in parallel on their own angle
    await Promise.all(specs.map((s, si) => runOne(s, si, 'work')));
    if (runState.abortFlag) {
      addItem(sessionId, { kind: 'note', id: uid(), text: 'Team discussion stopped.', at: Date.now() });
      return;
    }
    // round 2 — everyone reads everyone and reviews
    await Promise.all(specs.map((s, si) => runOne(s, si, 'review')));
  } finally {
    timers.forEach(clearTimeout);
    activeTeam = null;
    setRun({ teamStatus: undefined });
  }
}

export async function runTurn(sessionId: string, opts?: { team?: boolean }): Promise<void> {
  const s = useSessions.getState();
  const session = s.sessions[sessionId];
  if (!session || runState.running) return;

  const settings = useSettings.getState();
  if (!settings.apiKey.trim()) return;

  setRun({ running: true, sessionId, abortFlag: false, pending: null });

  const project = projectFor(session);
  if (!project) {
    setRun({ running: false, sessionId: null });
    return;
  }

  const skillList = allSkills(project.ws.files);
  // MCP: discover tools from enabled servers (cached, failures degrade to skip)
  const mcpTools = settings.mcpServers.length ? await collectMcpTools(settings.mcpServers) : [];
  // Connector lifecycle: register/connect enabled connectors on load (idempotent; reuses warm cache).
  if (settings.mcpServers.length) await connectAllEnabled(settings.mcpServers);
  const tools = toolsForMode([...TOOLS, ...mcpTools], session.mode);
  let messages = buildTranscript(session.items);

  // --- multi-model team discussion (new user message only, never on continue) ---
  let teamRan = false;
  let freshSession: typeof session | null = null;
  if (opts?.team && session.team?.length) {
    await runTeamRounds(sessionId);
    const fresh = useSessions.getState().sessions[sessionId];
    if (!fresh) {
      setRun({ running: false, sessionId: null });
      return;
    }
    teamRan = true;
    freshSession = fresh;
    // Stage 5/6: the lead sees only a condensed brief; full text stays in the
    // team Item and is pulled on demand via the read_team tool.
    messages = buildTranscript(fresh.items, { condensedTeam: true });
  }

  // --- context compaction ---
  if (settings.autoCompact && messages.length > 12) {
    const res = await compactMessages({
      apiKey: settings.apiKey,
      baseUrl: settings.baseUrl,
      model: session.model,
      messages,
      thresholdTokens: settings.compactThreshold,
      title: settings.attributionTitle,
      referer: typeof location !== 'undefined' ? location.origin : undefined,
    });
    if (res.compacted) {
      messages = res.messages;
      sessionPatch(sessionId, { compactions: session.compactions + 1 });
      addItem(sessionId, {
        kind: 'note',
        id: uid(),
        text: `Context compacted (old turns summarized to fit ${settings.compactThreshold.toLocaleString()} token budget).`,
        at: Date.now(),
      });
    }
  }

  let systemPrompt = buildSystemPrompt({
    mode: session.mode,
    projectName: project.name,
    agentsMd: project.ws.files['AGENTS.md'],
    skills: skillList,
    modelId: session.model,
    hasShell: false,
  });
  // Stage 9: tell the lead it is synthesizing a multi-model discussion and that
  // full member text is available on demand via read_team.
  if (teamRan && freshSession) systemPrompt += '\n\n' + teamHint(teamRosterInfo(freshSession));

  const finalMessages: import('../engine/types').Msg[] = [{ role: 'system', content: systemPrompt }, ...messages];

  // Live assistant item for the current step
  let liveId: string | null = null;
  const ensureLive = () => {
    if (!liveId) {
      const id = uid('a');
      liveId = id;
      addItem(sessionId, {
        kind: 'assistant',
        id,
        text: '',
        at: Date.now(),
        model: session.model,
        streaming: true,
      });
    }
    return liveId;
  };
  const finalizeLive = (toolCalls?: ToolCall[], usage?: { p: number; c: number }, cost?: number) => {
    if (!liveId) return;
    const id = liveId;
    liveId = null;
    updateItem(sessionId, id, {
      ...(toolCalls && toolCalls.length ? { toolCalls } : {}),
      ...(usage ? { usage } : {}),
      ...(cost ? { cost } : {}),
      streaming: false,
    } as Partial<Item>);
  };

  const wsCtx = makeWsCtx(project.id);

  const toolCtx: ToolCtx = {
    ...wsCtx,
    webSearchEnabled: () => settings.nativeWebSearch,
    runSubagent: async (prompt, description) => runSubagent(session, prompt, description),
    // Stage 6: lead can pull a team member's full text by id on demand.
    teamItem: (id) => {
      const sess = useSessions.getState().sessions[sessionId];
      const it = sess?.items.find((i) => i.kind === 'team' && i.id === id);
      if (!it || it.kind !== 'team') return null;
      return { model: it.model, phase: it.phase, role: it.role, text: it.text };
    },
    // Connector framework: let the agent enumerate registered connectors via list_connectors.
    connectors: settings.mcpServers,
  };

  const decide = async (tool: string, args: unknown): Promise<Decision> => {
    const effect = effectiveEffect(
      { mode: session.mode, sessionOverrides: session.overrides, settingsDefaults: settings.permissionDefaults },
      tool,
    );
    if (effect === 'allow') return 'allow';
    if (effect === 'deny') return 'deny';

    // ask → approval sheet
    const choice = await new Promise<ApprovalChoice>((resolve) => {
      setRun({
        pending: {
          id: uid('ap'),
          tool,
          args: JSON.stringify(args ?? {}, null, 1).slice(0, 3000),
          description: approvalDescription(tool, args),
          resolve,
        },
      });
    });

    if (choice === 'allow_always') useSessions.getState().setOverride(sessionId, tool, 'allow');
    if (choice === 'deny_always') useSessions.getState().setOverride(sessionId, tool, 'deny');
    return choice === 'allow' || choice === 'allow_always' ? 'allow' : 'deny';
  };

  const hooks: LoopHooks = {
    onTextDelta: (chunk) => {
      const id = ensureLive();
      useSessions.getState().appendAssistantText(sessionId, id, chunk);
    },
    onStepStart: () => {
      liveId = null;
      ensureLive();
    },
    onStepDone: (_step, _content, toolCalls, usage) => {
      const p = usage?.prompt_tokens ?? 0;
      const c = usage?.completion_tokens ?? 0;
      const cost = costOf(findModel(session.model), usage);
      finalizeLive(toolCalls, usage ? { p, c } : undefined, cost || undefined);
      if (p || c) {
        const cur = useSessions.getState().sessions[sessionId];
        if (cur) sessionPatch(sessionId, { usageP: cur.usageP + p, usageC: cur.usageC + c, cost: cur.cost + cost });
      }
    },
    requestApproval: (description, tool, args) => {
      // re-enter decide path (decide already handles ask) — kept for interface completeness
      return new Promise((resolve) => {
        setRun({
          pending: {
            id: uid('ap'),
            tool,
            args: JSON.stringify(args ?? {}, null, 1).slice(0, 3000),
            description,
            resolve,
          },
        });
      });
    },
    onToolStart: (_step, call) => {
      addItem(sessionId, {
        kind: 'tool',
        id: uid('t'),
        callId: call.id,
        name: call.function.name,
        args: call.function.arguments,
        status: 'running',
        at: Date.now(),
      });
    },
    onToolEnd: (_step, call, result, status, ms) => {
      const items = useSessions.getState().sessions[sessionId]?.items ?? [];
      const target = [...items].reverse().find((i) => i.kind === 'tool' && i.callId === call.id && i.status === 'running');
      if (target) updateItem(sessionId, target.id, { result, status, ms });
    },
    shouldAbort: () => runState.abortFlag,
  };

  try {
    const result = await runLoop({
      apiKey: settings.apiKey,
      baseUrl: settings.baseUrl,
      model: session.model,
      messages: finalMessages,
      tools,
      hooks,
      decide,
      execute: (tool, args) =>
        isMcpTool(tool)
          ? executeMcpTool(settings.mcpServers, tool, (args ?? {}) as Record<string, unknown>).then((result) => ({
              result,
              changed: false,
            }))
          : executeTool(tool, args, toolCtx),
      title: settings.attributionTitle,
      referer: typeof location !== 'undefined' ? location.origin : undefined,
      maxSteps: 24,
    });

    abortHandle = result.activeStream ?? null;
    finalizeLive();

    if (result.stop === 'error') {
      addItem(sessionId, { kind: 'error', id: uid(), text: result.error ?? 'Unknown model error', at: Date.now() });
    } else if (result.stop === 'max_steps') {
      addItem(sessionId, {
        kind: 'note',
        id: uid(),
        text: 'Stopped at the 24-step safety limit. Continue by sending another message.',
        at: Date.now(),
      });
    } else if (result.stop === 'aborted') {
      addItem(sessionId, { kind: 'note', id: uid(), text: 'Run stopped.', at: Date.now() });
    }
  } catch (e: any) {
    finalizeLive();
    addItem(sessionId, { kind: 'error', id: uid(), text: e?.message ?? String(e), at: Date.now() });
  } finally {
    if (runState.pending) setRun({ pending: null });
    abortHandle = null;
    setRun({ running: false, sessionId: null, abortFlag: false });
  }
}

function approvalDescription(tool: string, args: any): string {
  if (isMcpTool(tool)) {
    return `External MCP call → ${tool.replace(/^mcp__/, '').replace('__', ' · ')}`;
  }
  switch (tool) {
    case 'write_file':
      return `Write file ${args?.path ?? ''} (${String(args?.content ?? '').length} chars)`;
    case 'edit_file':
      return `Edit ${args?.path ?? ''}`;
    case 'delete_file':
      return `Delete ${args?.path ?? ''}`;
    case 'run_js':
      return 'Run JavaScript in the app runtime';
    case 'task':
      return `Launch subagent: ${args?.description ?? ''}`;
    case 'web_search':
      return `Web search: ${args?.query ?? ''}`;
    default:
      return `${tool} ${JSON.stringify(args ?? {}).slice(0, 120)}`;
  }
}

// ---------- subagent (read-only child loop) ----------

async function runSubagent(parent: Session, prompt: string, description: string): Promise<string> {
  const settings = useSettings.getState();
  const project = projectFor(parent);
  if (!project) return JSON.stringify({ ok: false, error: 'no project' });

  const readOnly = toolsForMode(TOOLS, 'readonly');
  const system =
    'You are a read-only subagent of alter Codex working in a virtual mobile workspace. ' +
    `Task: ${description}. Explore with list_files/read_file/grep/glob/web_fetch, then return ONLY your final answer as text (max ~1200 words). Do not modify anything.`;

  let finalText = '';
  let steps = 0;
  const result = await runLoop({
    apiKey: settings.apiKey,
    baseUrl: settings.baseUrl,
    model: parent.model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: prompt },
    ],
    tools: readOnly,
    maxSteps: 12,
    title: settings.attributionTitle,
    hooks: {
      onTextDelta: (t) => {
        finalText += t;
      },
      onStepStart: () => {},
      onStepDone: () => {
        steps++;
      },
      requestApproval: async () => 'allow',
      onToolStart: () => {},
      onToolEnd: () => {},
      shouldAbort: () => runState.abortFlag,
    },
    decide: async () => 'allow',
    execute: (tool, args) => executeTool(tool, args, { ...makeWsCtx(project.id), webSearchEnabled: () => false, runSubagent: async () => 'nested tasks are not allowed' } as ToolCtx),
  });

  if (result.stop === 'error') return JSON.stringify({ ok: false, error: result.error });
  return finalText.trim() || JSON.stringify({ ok: true, note: 'subagent produced no text', steps });
}

// ---------- session actions ----------

export function createSession(): string {
  const ws = useWorkspace.getState();
  const settings = useSettings.getState();
  // separate storage per session: each session owns its workspace project
  const pid = ws.createProject('session');
  return useSessions.getState().create(pid, settings.defaultModel, settings.defaultMode);
}

export function setSessionMode(sessionId: string, mode: Mode) {
  sessionPatch(sessionId, { mode });
}

export function cycleMode(sessionId: string): Mode {
  const order: Mode[] = ['build', 'plan', 'auto', 'readonly'];
  const cur = useSessions.getState().sessions[sessionId]?.mode ?? 'build';
  const next = order[(order.indexOf(cur) + 1) % order.length];
  sessionPatch(sessionId, { mode: next });
  return next;
}

export async function validateKey(): Promise<{ ok: boolean; message: string }> {
  const s = useSettings.getState();
  const res = await getKeyInfo(s.baseUrl, s.apiKey.trim());
  if (res.ok) {
    const bits = [`Key valid${res.label ? ` (${res.label})` : ''}`];
    if (typeof res.usage === 'number') {
      bits.push(res.limit ? `$${res.usage.toFixed(2)} / $${res.limit.toFixed(2)} used` : `$${res.usage.toFixed(2)} used`);
    }
    s.set({ keyValidated: true, keyLabel: res.label, keyUsage: res.usage, keyLimit: res.limit ?? null });
    return { ok: true, message: bits.join(' · ') };
  }
  s.set({ keyValidated: false });
  return { ok: false, message: res.error ?? 'Validation failed' };
}

export function undoLastChange(projectId?: string): string | null {
  const ws = useWorkspace.getState();
  const id = projectId ?? ws.activeId;
  const project = ws.projects[id];
  if (!project) return null;
  const w = new Workspace(project.ws);
  const snap = w.undo();
  if (!snap) return null;
  ws.updateWS(id, w.toJSON());
  return snap.label;
}

export function redoLastChange(projectId?: string): string | null {
  const ws = useWorkspace.getState();
  const id = projectId ?? ws.activeId;
  const project = ws.projects[id];
  if (!project) return null;
  const w = new Workspace(project.ws);
  const snap = w.redo();
  if (!snap) return null;
  ws.updateWS(id, w.toJSON());
  return snap.label;
}

export { modelSupportsTools };
