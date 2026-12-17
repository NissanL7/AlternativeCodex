# PocketAgent 📱

**A standalone mobile coding agent that consolidates the features of every open-source Codex alternative — running on the OpenRouter API.**

Unlike existing mobile coding apps (OpenCode Mobile, Kilo Mobile), PocketAgent is **not a remote control** for a computer you must keep running, and it is **not locked to one vendor's cloud**. The phone itself holds the workspace, runs the agent loop, and talks directly to any of 300+ models through a single OpenRouter key.

```
📱 UI (Expo / React Native — runs on iOS, Android, and web)
   Sessions · Chat · Files · Skills · Models · Settings
        │
🧠 Agent core (pure TypeScript — no UI dependencies)
   agent loop · permissions · skills · subagents · compaction · checkpoints
        │
🔌 OpenRouter transport (XHR-SSE, works on RN + web)
   streaming · tool-call assembly · usage/cost · model catalog · cancellation
```

## Feature map (research → implementation)

Every feature traces back to the alternatives analyzed in `../codex-alternatives-research.md` and `../codex-alternatives-features.md`:

| Feature | Inspired by | Status |
|---|---|---|
| Streaming chat + tool-calling loop | all | ✅ |
| **Plan / Build / Auto / Read-only modes** | OpenCode Tab, Cline, Kilo, Grok | ✅ |
| **Permissions allow/ask/deny** per tool + "always" choices | OpenCode, Goose, Codex approvals | ✅ |
| **Sessions**: create / resume / fork / delete, persisted | all | ✅ |
| **Undo/redo checkpoints** for every file change | OpenCode `/undo`, Cline shadow-git | ✅ |
| **Skills** (SKILL.md, project + builtin, `load_skill`) | Codex, OpenCode, Pi, Qwen | ✅ |
| **Subagents** (`task` tool, read-only child loop) | OpenCode, Cline, Qwen, Grok | ✅ |
| **AGENTS.md** project instructions injected into every prompt | all | ✅ |
| **Model picker** — full OpenRouter catalog, search, tool-call filter, context & $/Mtok, mid-session switch | our edge | ✅ |
| **Cost & token tracking** per session/step | Kilo | ✅ |
| **Slash commands** `/model /plan /build /auto /readonly /undo /redo /clear /help /new` | all | ✅ |
| **Diff viewer** (line diff vs previous checkpoint) | Kilo, OpenCode | ✅ |
| **web_fetch** (reader-proxy + direct) and optional native **web_search** | Gemini, Grok, Cline | ✅ |
| **Context compaction** (auto-summarize over threshold) | OpenCode, Gemini | ✅ |
| **run_js** — JavaScript execution as the shell replacement | Pi/Qwen execution tools | ✅ |
| Virtual **workspace projects** (multi-project file maps) | all | ✅ |
| Dark/light theme, export backup | all | ✅ |
| MCP client (remote HTTP), desktop pairing, git/isomorphic-git, PR review, voice, cron, chat channels | MCP everywhere, OpenCode Mobile, Kilo, Aider, Cline, Qwen | 🔜 phase 2 |

## Running

```bash
cd pocketagent
npm install
npx expo start --web        # web preview
npx expo start              # then Expo Go on your phone (same network)
```

Then in **Settings**: paste an OpenRouter key from https://openrouter.ai/keys and hit *Validate key*.

Smoke test of the engine (no network/UI, mocked transport):

```bash
npx tsx scripts/smoke.ts     # 48 assertions: workspace, permissions, tools, loop, transcript
```

Typecheck: `npx tsc --noEmit`.

## How a turn works

1. Composer → `sendMessage` pushes a user item; the transcript is rebuilt from display items.
2. If the transcript exceeds the token threshold (default 24k), the old portion is **compacted** into a handoff note via one completion call.
3. `runLoop` streams `POST /api/v1/chat/completions` (`stream: true`) over XHR — content deltas render live; `tool_calls` deltas assemble by index until `finish_reason`.
4. Each tool call passes the **permission gate**: mode × settings defaults × session "always" overrides → allow / deny / approval sheet (Allow once · Always allow · Deny · Always deny).
5. Allowed tools execute against the **virtual workspace** (every mutation snapshots for undo) or the web/JS/subagent runtime; results return as `role: "tool"` messages keyed by `tool_call_id`.
6. Loop ends when the model returns no tool calls (or at the 24-step safety cap). Usage accumulates into session cost.

## Permission modes

| Mode | What the model can do |
|---|---|
| **Build** (default) | Reads allowed; `write_file / edit_file / delete_file / run_js / task / web_fetch` **ask** |
| **Plan** | Mutating tools are *not even sent* to the model — analysis only |
| **Auto** | Everything allowed without prompts (use in disposable projects) |
| **Read-only** | Only `list/read/grep/glob/web_fetch/skills/task` exist |

"Always allow/deny" choices are stored per-session; baseline defaults live in Settings.

## Security notes (read this)

- Your API key is stored in **device AsyncStorage only** and sent solely to your configured `baseUrl` (default `https://openrouter.ai/api/v1`).
- `run_js` executes model-written JavaScript in the app runtime. It is **permission-gated, not a security boundary** (same honesty as Pi's docs) — keep Build/Ask mode on for untrusted prompts.
- `web_fetch` routes through the `r.jina.ai` reader proxy first (CORS-friendly text extraction), then falls back to direct fetch. Page content is untrusted data.
- The workspace is app-local: no shell, no repo checkout, no git. Undo/redo checkpoints are the safety net (git integration is phase 2).

## Project layout

```
pocketagent/
├── App.tsx                  # navigation root (tabs + chat overlay + modals)
├── scripts/smoke.ts         # 48-assertion engine test (mocked XHR transport)
└── src/
    ├── engine/              # pure TS — zero React/RN imports (reusable server-side later)
    │   ├── agent.ts         # the loop: stream → gate → execute → repeat
    │   ├── orouter.ts       # XHR-SSE client, catalog, key check, cost
    │   ├── workspace.ts     # virtual FS + snapshots + line diff
    │   ├── permissions.ts   # mode × rules × overrides
    │   ├── tools.ts         # 11 tools (files, grep/glob, web, run_js, task, skills)
    │   ├── skills.ts        # SKILL.md registry (builtin + project)
    │   ├── compact.ts       # context compaction
    │   └── prompt.ts        # system prompt (AGENTS.md, skills, mode)
    ├── store/               # zustand + AsyncStorage (settings, sessions, workspace, runner)
    └── ui/                  # screens (Sessions/Chat/Files/Skills/Models/Settings) + components
```

## Design decisions

- **XHR for SSE**, not `fetch` ReadableStream — React Native lacks streaming bodies; XHR `onprogress` works identically on native and web.
- **Engine has no UI imports** — the same core can back a server or CLI later (phase 2 "pair with desktop" reuses it).
- **Hand-rolled navigation** — six screens, zero native nav deps, reliable web preview.
- **Transcript = display items** — one source of truth; `buildTranscript()` reconstructs OpenRouter messages (assistant items carry `tool_calls`, tool items carry `tool_call_id`).

Built while researching 18 open-source Codex alternatives — see the companion docs in the repository root.
