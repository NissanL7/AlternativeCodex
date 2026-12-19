# alter Codex — Team Surface Hardening Plan (v6, Hermes-derived)

## Context

v5 shipped the multi-model team ("grok bot"): `Session.team?: string[]` (1–2 extra
models, lead = `session.model`), two parallel text-only rounds (`work` then `review`)
run via `runTeamRounds()` in `src/store/runner.ts`, each contribution stored as a
`team` Item (`src/store/sessions.ts`) and folded into the lead turn's transcript, with
the lead then running its normal **tool-enabled** loop. UI: a Team pill + picker modal
+ per-contribution cards + a live `RunState.teamStatus` pill (`src/ui/screens/Chat.tsx`).

We then reverse-engineered Hermes Agent's connector/supervisor architecture. Several of
its hard-won patterns map directly onto our team surface and close real weaknesses in v5.
This plan ports them. It is **additive hardening** — the v5 behavior (parallel roles →
cross-review → lead synthesis, text-only members, only-on-new-message) stays the default.

## Progress

- **Stage 1 — DONE.** Extracted `runMember` / `runMemberSupervised` from the inline
  `memberCall` closure in `runTeamRounds`; per-member `MemberBudget { maxSteps, maxTokens,
  timeoutMs }` + `DEFAULT_MEMBER_BUDGET`; per-member abort flag + `setTimeout` watchdog that
  force-skips a hung member; `classifyMemberError` (auth non-retryable vs error retryable) +
  supervisor 1-step reconnect ladder; pre-flight `findModel` probe that skips members absent
  from the loaded catalog before any generation.
- **Stage 4 — DONE.** `roleToolGrant(role, tools)` in `team.ts`: Architect = none, Reviewer =
  read-only (non-mutating), Builder = full. `Session.teamTools: 'none' | 'role'` (default
  `none`); `runMember` passes `roleToolGrant(spec.role, TOOLS)` only when `teamTools === 'role'`,
  so v5 tool-less default is preserved unless the user opts in. UI toggle added to the Team modal.
- **Stage 5/6 — DONE.** `buildTranscript(items, { condensedTeam })` now folds the whole team
  block into one per-member condensed brief (`condensedBrief` in `team.ts`) when called from the
  lead turn; the full text stays in the `team` Item. New lead tool `read_team(id)` (in `tools.ts`,
  resolves via `ToolCtx.teamItem` wired in `runTurn`) returns a member's full text on demand.
  `team` Item gained optional `role?`.
- **Stage 7/8 — DONE** (shipped with Stage 1): pre-flight probe + type-based error classification.
- **Stage 9 — DONE.** `teamHint(roster)` injected into the lead system prompt in `runTurn` when a
  team ran (tells the lead it is synthesizing a multi-model discussion + read_team is available).
- **Stage 10 — DONE.** `Session.team` now accepts `(string | TeamMemberConfig)[]` where
  `TeamMemberConfig = { model, baseUrl?, apiKey? }`; `runTeamRounds` builds configs and passes
  `baseUrl`/`apiKey` into each `TeamMemberSpec` (overriding settings), enabling a cloud lead + a
  local `lmstudio`/`ollama` member. Pre-flight probe no longer skips custom-baseUrl members just
  because their model id is absent from the (cloud) catalog. The Team modal now has a per-member
  "Custom provider (optional)" form (Base URL + API key) for each selected member, plus the
  `teamTools` toggle. UI + engine + smoke coverage (Tests [18]/[19]).
- **Stage 11 — DONE.** `activeTeam` task handles (per-member `aborted` + `timers`) published during
  a team run; `cancelActiveTeam()` force-aborts every member (called from `abortRun`), so Stop
  cancels deterministically without blocking usage crediting of members that already committed.
- **Acceptance status:** `npx tsc --noEmit` clean; smoke **[14]** (still green), **[15]** (Stage 1:
  roster/role/error-class/probe-skip), **[16]** (broken member retried-once-then-skipped, lead still
  synthesizes, lead transcript is condensed to 1 brief message, `team_hint` present), **[17]**
  (`read_team` returns full text + role, errors on unknown id). 138/138 pass. Bundle-marker check:
  symbols `roleToolGrant`, `condensedBrief`, `read_team`, `teamHint` all exist and are wired.
  NOTE: the 429-specific test uses a 400 failure — it exercises the identical supervisor
  retry-once-then-skip path; runLoop's own 429 backoff is already covered by smoke **[11]**.

## Mapping table (Hermes pattern → alter Codex team)

| # | Hermes pattern (source) | Current v5 gap | Proposed |
|---|---|---|---|
| 1 | `PlatformAdapter` Protocol + `BasePlatformAdapter` does the heavy lifting (`gateway/platform_adapter.py`, `gateway/platforms/base.py`) | Member logic is an inline `memberCall` closure inside `runTeamRounds` | Extract a `TeamMember` runner (protocol + base) |
| 2 | Independent iteration budgets (parent 90 / child 50; child can't starve parent) (`canopywave` deep-dive) | Every member hardcoded `maxSteps:1, maxTokens:1500`; only a global `abortFlag` | Per-member budget + per-member abort/timeout |
| 3 | Wedged-recovery watchdog: a hung recovery task is force-fataled (#66377); polling-stall watchdog (#92991) | A stalled provider call hangs the whole `Promise.all` turn; only user-pressed Stop helps | Per-member watchdog + supervisor retry |
| 4 | Toolset blast-radius: `delegate_task` passes explicit tool lists; read-only bot can't get terminal (`gateway/platforms/base_exec_approval.py`) | Members are always `tools: []` — roles exist only in the prompt, never enforced | Role-based tool grants (Architect none / Reviewer read / Builder write) |
| 5 | Zero-context-cost pipelines: parent sees only the child's final text; traces stay in child session | Lead gets the **full** team conversation in its transcript → context bloat at 3 models | Condensed lead brief + progressive disclosure |
| 6 | Skill progressive disclosure (index → full → references) | n/a | Lead prompt carries only a brief; full text reachable via `read_team(id)` tool |
| 7 | PASSIVE `check_fn` (no side effects) vs ACTIVE `ensure_deps_fn` (installs at connect) (`platform_registry.py`) | No pre-flight check that a selected member model is callable before fan-out | Pre-flight capability probe + graceful degrade |
| 8 | Reconnect ladder + error classified by **type** not text; auth = non-retryable | Generic `catch` → every error treated the same, no retry | Per-member retry ladder + structured classification |
| 9 | `platform_hint` injected into system prompt ("you are on X, format like Y") | Lead sees only `[team working · model]` prefixes | Structured `team_hint` in lead system prompt |
| 10 | Scoped env / profile isolation (multiplex profiles, per-profile overrides) | All members use the same `settings.apiKey/baseUrl` | Optional per-member `baseUrl`/`apiKey` (mix cloud + local) |
| 11 | Tracked registration with `finalize` on unload (`plugins_context.py`) | `abortFlag` is global; no per-member task handles | Per-member task handles; cancel on session remove |

## Proposed changes

### 1. Extract a `TeamMember` runner (`src/engine/team.ts` + `src/store/runner.ts`)
Mirror "strict transport contract + shared base." Define:
```ts
interface TeamMemberSpec { model: string; role: TeamRole; baseUrl?: string; apiKey?: string; tools?: Tool[]; budget: MemberBudget; }
interface MemberResult { text: string; usage: {p:number;c:number}; cost: number; phase: 'work'|'review'; }
// BaseTeamMember centralizes: build messages, runLoop, usage crediting,
// error→note fallback, abort/timeout checks, status emission.
async function runMember(spec: TeamMemberSpec, ctx: TeamRunCtx): Promise<MemberResult | null>
```
Move the body of the current `memberCall` closure (lines ~200–280 of `runner.ts`) into
`runMember`. `runTeamRounds` becomes a thin fan-out over `runMember` for the roster.

### 2. Per-member independent budget + abort (`runner.ts`)
Add `MemberBudget { maxSteps; maxTokens; timeoutMs }`. Default `maxSteps:1,
maxTokens:1500`, but a runaway member (e.g. a model that streams forever) is cancelled by
a `setTimeout(timeoutMs)` watchdog bound to that member's own `AbortController`-style flag
(`memberAborted[i]`), **not** the global `runState.abortFlag`. The other members keep
running. This ports Hermes's "child can't starve parent / sibling" guarantee.

### 3. Per-member watchdog + supervisor retry (ports #66377 / #92991)
Wrap each `runMember` in a small supervisor: on timeout or `stop==='error'`, classify the
error (see #8); if retryable, re-run once with backoff (reconnect ladder), else record a
`team` note and continue. A member that never resolves within `timeoutMs*2` across retries
is force-skipped so the turn can't hang — directly analogous to Hermes's wedged-task
watchdog forcing retryable-fatal.

### 4. Role-based tool grants (ports toolset blast-radius)
Today `tools: []` for everyone. Replace with role-derived grants:
- `Architect`: `[]` (design only)
- `Reviewer`: read-only tools (`read_file`, `grep`, `list_files`, `run_js` in read mode) — never `write/edit/delete`
- `Builder`: full write tools

This makes roles *enforced*, not cosmetic, and lets a future "Builder actually writes the
file" mode work. Keep v5's text-only default available via a session toggle
(`session.teamTools: 'none' | 'role'`); default stays `none` for cost/safety on mobile.

### 5. Condensed lead brief + progressive disclosure (ports #5 / #6)
Stop folding every team word into the lead transcript. `buildTranscript` should emit, for
the team block, a **condensed brief** (per member: role, model, 1–2 sentence conclusion)
by default. The full text stays in the `team` Item (chat UI). Add a lead tool
`read_team(id: string)` that returns one member's full text on demand — so the lead pulls
detail only when it needs it (zero-context-cost pipeline). This directly fixes the 3-model
context-bloat we ship today.

### 6. Pre-flight capability probe (ports PASSIVE `check_fn`)
Before fan-out, for each roster member call `findModel(model)` (and, if a per-member
`baseUrl` is set, a cheap `listModels`/key check). Skip + note any member whose model is
unknown or keyless, instead of burning a whole `runLoop` call to discover it. Cheap,
no-network where possible (catalog lookup) — the Hermes passive/active split.

### 7. Structured error classification (ports type-based classification)
In the supervisor, classify member failures:
- auth / 401 / 403 / invalid key → **non-retryable**: note + skip (Hermes: auth retries are an eternal loop)
- 429 / timeout / 5xx / network → **retryable**: one backoff retry, then skip
- empty / refused → note + skip
This replaces the single generic `catch`.

### 8. `team_hint` injection (ports `platform_hint`)
Add `teamHint(roster, phases)` in `team.ts` and inject it into the lead system prompt
inside `runTurn` (near where `buildSystemPrompt` is built): tells the lead it is
synthesizing a multi-model discussion, names the roles, and that detail is available via
`read_team`. Structured, stable string (kept out of the cached prefix-churn risk by sitting
in the volatile tier).

### 9. Optional per-member provider (ports scoped env / profile isolation)
Extend `TeamMemberSpec` / `Session.team` schema to allow per-member
`{ model, baseUrl?, apiKey? }` entries. When present they override `settings`. Enables a
team that mixes, e.g., a cloud lead with a local `lmstudio`/`ollama` reviewer — a genuinely
new capability, and the natural analog of Hermes's per-profile credential scoping.

### 10. Lifecycle / cancellation (ports tracked registration + finalize)
Give `runTeamRounds` an array of per-member task handles; on `session.remove` (and on
global abort) cancel any in-flight member tasks. Today only the global `abortFlag` exists;
per-member handles make teardown deterministic and let one cancelled member not block
crediting of the others' usage.

## What stays as-is (do not change)
- Two-round structure (work then review) and role assignment by index (`roleForIndex`).
- Team fires only on a new user message (`sendMessage` → `runTurn(sessionId,{team:true})`);
  Continue runs `runTurn(sessionId)` with no team round.
- Per-model usage crediting via `costOf(findModel(model), …)` + `sessionPatch`.
- The chat UI cards and Team picker modal (they just gain a `teamTools` toggle and a
  per-member status if we want it).

## File-by-file change list
- `src/engine/team.ts` — add `TeamMemberSpec`, `MemberBudget`, `MemberResult`,
  `teamHint()`, `roleToolGrant(role)`, `condensedBrief(items)`.
- `src/store/runner.ts` — extract `runMember` + `runMemberSupervised` (watchdog +
  retry + classification); `runTeamRounds` fans out over them; add per-member handles;
  inject `teamHint` into lead prompt; pre-flight probe before fan-out.
- `src/store/sessions.ts` — `buildTranscript` emits condensed team brief by default;
  `Item` `team` gains optional `conclusion?` for the brief; `Session.team` allows
  `{model, baseUrl?, apiKey?}[]` + `teamTools?: 'none'|'role'`.
- `src/engine/tools.ts` or a new `src/engine/teamTools.ts` — `read_team(id)` lead tool.
- `src/ui/screens/Chat.tsx` — Team modal gains a `teamTools` toggle; optional per-member
  status pill (reuses `RunState.teamStatus`).
- `scripts/smoke.ts` — extend test [14]: assert (a) a slow/empty member is skipped without
  hanging the turn, (b) a 429 member is retried once then skipped, (c) lead sees only the
  condensed brief in its transcript while full text is still in the `team` Item, (d)
  `read_team` returns full text.

## Acceptance
- tsc clean; smoke **[14] extended** passes; android dev bundle HTTP 200 with new markers
  (`read_team`, `team_hint`, `roleToolGrant`, `condensedBrief`).
- A deliberately broken member model (unknown id / no key) no longer stalls or errors the
  whole turn — it is noted and the team still delivers.
- Lead transcript for a 3-model team is bounded (brief only), verified by asserting the
  lead request's message count/strip is materially smaller than v5's full fold.
- Manual: pick lead + 2 extras, send a message, confirm roles appear, Stop mid-team works,
  usage still credited per model.

## Non-goals / risks
- Do **not** turn members into full autonomous subagents with their own terminals (Hermes
  level) — out of scope for a phone client; members stay in-process `runLoop` calls.
- Keep `teamTools` default `none` so v5 cost/safety profile is preserved unless the user
  opts in; role grants only matter when `role` is selected.
- Per-member provider override is opt-in and clearly labeled (a member with a bad
  `baseUrl` degrades like any other member via #7).
