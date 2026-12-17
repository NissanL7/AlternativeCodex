# PocketAgent — Mobile Codex-Alternative App: Research & Plan

*A standalone mobile coding agent that consolidates the features of every open-source Codex alternative (OpenCode, Cline, Goose, Pi, Qwen Code, Grok Build, xibe, Aider, Kilo, OpenHands…) and runs on the **OpenRouter** API.*

---

## 1. Deep research findings

### 1.1 The mobile landscape (what exists today)

| App | Model | Verdict |
|---|---|---|
| **OpenCode Mobile** (iOS/Android, official) | **Thin client** — pairs with your `opencode serve` over LAN/Tailscale/QR | Great, but requires a computer/server running 24/7 |
| **OpenCode Mobile** (3rd party, Play Store) | Thin client speaking OpenCode HTTP+SSE API | Same limitation; also keyboard-occlusion bugs |
| **Kilo Code Mobile** (iOS/Android) | Cloud Agents + `/remote` pairing with desktop sessions + PR review | Powerful, but **Kilo-locked**: Gateway models, Kilo credits, Kilo infrastructure |
| **Claude Code / Codex mobile** | Official cloud companions | Proprietary, single-vendor models |

**Gap identified:** every existing mobile coding agent is either (a) a *remote control* for a machine you must keep running, or (b) *locked to one vendor's cloud and billing*. **Nobody ships a fully standalone, BYOK, multi-model mobile agent** — an app where the phone itself holds the workspace, runs the agent loop, and talks directly to a model gateway. That is the product we build.

### 1.2 OpenRouter API (the engine) — verified facts

- **Endpoint:** `POST https://openrouter.ai/api/v1/chat/completions`, `Authorization: Bearer <key>`; OpenAI-compatible (`openai` SDK with `baseURL` works). Optional attribution headers `HTTP-Referer`, `X-Title`.
- **Streaming:** `stream: true` → SSE for *all* models; every stream ends with a **usage-carrying chunk** before `data: [DONE]` (finish_reason repeated in an empty-content delta). Mid-stream failures arrive as an error *inside* a chunk. Streams are cancellable via abort (stops billing).
- **Tool calling:** standard OpenAI schema — `tools: [{type:"function", function:{name, description, parameters}}]`; model returns `assistant.tool_calls` with `function.arguments` **as a JSON string**; results go back as `role:"tool"` messages with matching `tool_call_id`. **Tools must be included on every request**, including follow-ups. Multiple tool calls per turn are normal; stream deltas arrive split by index — collect until `finish_reason: "tool_calls"` before executing. `tool_choice: auto|none|required|{function}`. Models without tool endpoints return 404 → filter catalog by `supported_parameters=tools`.
- **Model catalog:** `GET https://openrouter.ai/api/v1/models` — ids, pricing (prompt/completion per token), context length, architecture/modalities, supported parameters.
- **Native server tools:** the API accepts `WebSearchServerTool` / `DatetimeServerTool` in `tools` (paid per use) — gives us search without scraping.
- **Ordered fallback:** `models: [primary, backup…]` array; `require_parameters: true` to guarantee tool support.
- **Also present:** `POST /api/v1/responses` (Responses API shape) and an official `@openrouter/agent` SDK that runs the tool loop — we implement our own loop (needed for permission gating, subagents, and streaming tool-call assembly anyway).
- **Security note:** OpenRouter warns keys in client bundles can be stolen. Our app is **personal BYOK** — key stored in device-secure storage, never transmitted anywhere except openrouter.ai, user may configure a proxy URL. Documented in-app.

### 1.3 Hard constraints of "agent on a phone"

| Desktop agent capability | On a phone | Our solution |
|---|---|---|
| Shell / build / test | ❌ no POSIX shell, no repo checkout | **Virtual Workspace** (app-owned project files) + `run_js` (Hermes-executed JS/TS snippets behind permission) + `web_fetch`/`web_search` |
| Local repo (git) | ❌ | Snapshot-based **undo/redo checkpoints** (git-like commit messages per change); git integration = Phase 2 via isomorphic-git |
| IDE, LSP, browser automation | ❌ | File viewer + diff viewer; browser tool = Phase 2 (expo webview) |
| MCP stdio servers | ❌ no process spawn | Remote **HTTP MCP client** = Phase 2 (protocol is JSON-RPC over HTTP/SSE, mobile-compatible) |
| Long-running background agents | OS kills background work | Foreground loop with queued follow-ups + resumable sessions (persistence) |
| Subagents | CPU cheap, model-bound | Child agent loops in the same process (sequential + background queue) |

**Architectural decision:** *standalone-first* (self-contained agent on device, OpenRouter as the only dependency), with a designed seam for Phase 2 "pair with a desktop backend" (same UI, different transport) — so we get the thing nobody has, without painting out the remote-control future.

---

## 2. Product definition

### 2.1 One-liner
**PocketAgent**: a standalone, BYOK mobile coding agent — the union of the best features of every open-source Codex alternative, powered by any of 300+ models through one OpenRouter key.

### 2.2 Feature map (research doc §features → this app)

| Feature (from alternatives) | Source | v1 (this build) | Phase 2 |
|---|---|---|---|
| Streaming chat + tool loop | all | ✅ | — |
| **Plan / Build modes** (Tab) | OpenCode, Cline, Kilo, Grok | ✅ | — |
| **Permissions allow/ask/deny per tool**, modes ask/auto/readonly | OpenCode, Goose, Codex | ✅ | pattern rules UI |
| **Sessions**: create/resume/fork/delete, persisted | all | ✅ | cloud sync |
| **Undo/redo** of agent file changes (checkpoints) | OpenCode, Cline | ✅ | — |
| **Skills** (`SKILL.md`, discover/load on demand) | Codex, OpenCode, Pi, Qwen | ✅ | skill marketplace |
| **Subagents** (task tool, child loops) | OpenCode, Cline, Qwen, Grok | ✅ (sequential + bg queue) | parallel workers |
| **AGENTS.md** workspace instructions | all | ✅ | — |
| **Model picker**: OpenRouter catalog, pricing, context, tool-support filter, mid-session switch, fallback `models[]` | — (our edge) | ✅ | — |
| **Cost/token tracking** per session | Kilo | ✅ | budgets/alerts |
| **Slash commands** (/model /plan /undo /compact /skills…) | all | ✅ | — |
| **Diff viewer** for every file change | Kilo, OpenCode | ✅ | — |
| **web_fetch + web_search** (native server tool) | Gemini, Grok, Cline | ✅ | — |
| **Context compaction** (auto-summarize) | OpenCode, Gemini | ✅ simple | smart compaction |
| **run_js** execution tool | Pi (extensions), Qwen | ✅ (permission-gated) | QuickJS sandbox |
| Dark/light theme | all | ✅ | — |
| MCP client | all | — | ✅ remote HTTP MCP |
| Pair with desktop `opencode serve` | OpenCode Mobile | — | ✅ transport layer |
| Voice input / push notifications | Kilo, OpenCode | — | ✅ |
| Git integration, worktrees, PR review | Aider, Kilo, Cline | — | ✅ isomorphic-git + GitHub API |
| Cron/scheduled tasks | Cline, Goose, Grok | — | ✅ |
| Chat channels (Telegram etc.) | Qwen, Cline | — | ✅ |
| Browser automation | Cline, Qwen, OI | — | ✅ webview tool |

### 2.3 Non-goals (v1)
No proprietary model lock-in, no accounts/telemetry, no server component, no app-store packaging in this milestone (Expo Go / web preview run it), no fake "shell" that pretends to build your repo.

---

## 3. Architecture

```
┌────────────────────────── UI (Expo / React Native, web preview) ─────────────────────────┐
│ SessionsList │ Chat (stream, tool cards, approval sheet, composer) │ Files (tree/diff)  │
│ Skills │ Models (catalog, search, pricing) │ Settings (key, defaults, theme)             │
└───────────────┬──────────────────────────────────────────────────────────────────────────┘
                │ zustand stores (persisted via AsyncStorage): settings, sessions, workspace
┌───────────────▼──────────────────────────────────────────────────────────────────────────┐
│ Agent Core (pure TS, platform-free)                                                     │
│  agent.ts   — loop: stream → assemble tool_calls → permission gate → execute → repeat   │
│  permissions.ts — allow/ask/deny rules × mode(plan|build|auto|readonly) → gate events    │
│  tools.ts   — list/read/write/edit/grep/delete/glob + web_fetch + web_search + run_js    │
│               + task(subagent) + skills loader                                          │
│  workspace.ts — virtual FS per project, snapshots (undo/redo), search                    │
│  skills.ts / prompt.ts / compact.ts / subagent.ts                                        │
└───────────────┬──────────────────────────────────────────────────────────────────────────┘
┌───────────────▼──────────────────────────────────────────────────────────────────────────┐
│ OpenRouter transport (orouter.ts)                                                       │
│  XHR-based SSE (works on RN + web), tool_call delta assembly, usage chunk parsing,      │
│  /models catalog, models[] fallback, abort, error-in-stream handling, attribution hdrs  │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

**Key decisions**
1. **XHR SSE client, not `fetch` readers** — React Native lacks `ReadableStream`; XHR `onprogress` works identically on RN and web.
2. **Engine is pure TypeScript, zero RN imports** — unit-testable in Node, reusable as the Phase-2 server core.
3. **Hand-rolled navigation** (state machine, 6 screens) — avoids react-native-screens/safe-area native pitfalls on web preview.
4. **Tiny markdown renderer** (headers/bold/inline-code/fences/lists/links) — no heavy markdown dep.
5. **zustand + AsyncStorage** for persistence; workspace files stored as a path→content map (JSON), snapshot ring for undo.
6. **run_js executes in Hermes `Function` constructor** behind the permission gate — clearly documented as *not* a security boundary (mirrors Pi's "no approvals by default → run in a container" honesty).

## 4. Screens & UX

1. **Sessions** — list with model badge, message count, cost, last-active; swipe-free tap actions (fork/delete); `+` new session; first-run onboarding (paste OpenRouter key).
2. **Chat** — streaming markdown; tool-call cards (name + args summary + result preview + elapsed); **approval sheet** (Allow once / Always allow / Reject) for `ask` tools; header pills: mode (Plan/Build/Auto/Readonly), model (opens picker), cost tokens; composer with slash-command autocomplete, file attachment via workspace picker.
3. **Files** — project switcher, tree, file viewer (monospace), **diff view** (red/green line diff of last checkpoint), Undo/Redo buttons, AGENTS.md editor.
4. **Skills** — list built-in + project skills, view/edit `SKILL.md`, create new.
5. **Models** — OpenRouter catalog: search, filter "tool-calling", show $/Mtok, context, provider; select → applies to session (mid-session switch).
6. **Settings** — API key (masked, validate button), default model, permission defaults, compaction threshold, theme, proxy URL, export/import workspace JSON, about + security notes.

## 5. Milestones

- **M0 — Scaffold** ✅ target: Expo TS app runs on web preview
- **M1 — Engine**: OpenRouter transport + agent loop + permissions + virtual workspace + tools (+ unit smoke test in Node)
- **M2 — Core UI**: Sessions + Chat with streaming, tool cards, approvals, slash commands, model picker, settings/key
- **M3 — Parity**: Files/diff/undo, skills, subagents, AGENTS.md, compaction, cost tracking, theme
- **M4 — Launch polish**: onboarding, error states, empty states, README, packaging notes (EAS build)

**Acceptance test (manual):** paste key → pick `openai/gpt-4o-mini` → "create a hello.py that prints hi and run it with run_js" → observe plan/ask approval → file appears in Files with diff → undo restores → session survives reload → cost shown.

## 6. Risks & mitigations

| Risk | Mitigation |
|---|---|
| CORS from browser preview | OpenRouter permits browser calls; Settings has **custom base URL/proxy** field; native app unaffected |
| Hermes lacks some JS (no `eval` strictness issues expected) | `run_js` wrapped in try/catch, timeout guard, permission gate |
| Big model tool-calling quirks (args as string, multi-call) | Follow OpenRouter's published loop guidance: JSON.parse in try/catch, one tool result per call_id, `require_parameters` |
| Expo web + websocket/HMR behind preview proxy | Metro binds 0.0.0.0; if HMR blocked, app still renders (poll reload) |
| Key theft on shared device | Key in AsyncStorage with optional obfuscation, masked UI, no logging, README warning |
| Scope creep (16 alternatives' features) | Strict v1 matrix above; Phase 2 backlog documented |

## 7. Repository structure

```
pocketagent/
  App.tsx                 # navigation state machine + providers
  app.json, package.json, tsconfig.json
  src/
    engine/               # pure TS — no react imports
      orouter.ts  agent.ts  tools.ts  workspace.ts
      permissions.ts  skills.ts  prompt.ts  compact.ts  subagent.ts  types.ts
    store/                # zustand stores + persistence
      settings.ts  sessions.ts  workspaceStore.ts
    ui/
      screens/  Sessions.tsx Chat.tsx Files.tsx Skills.tsx Models.tsx Settings.tsx
      components/ Markdown.tsx ToolCard.tsx ApprovalSheet.tsx DiffView.tsx
        Composer.tsx Pills.tsx Empty.tsx Icon.tsx
      theme.ts  nav.ts
    data/ built-in skills (SKILL.md content) + default AGENTS.md template
  README.md
```

*Companion docs in repo root: `codex-alternatives-research.md`, `codex-alternatives-features.md`.*
