# alter Codex — Plan v3 (audit, fixes, storage & MCP architecture)

Date: 2026-12-18 · Branch: `arena/be259a20-alternativecodex` · Built on top of v2.1 (Android APK shipped)

---

## 1. Field audit — errors seen on device, root causes, fixes

| # | Symptom (from screenshots) | Root cause | Fix (this release) |
|---|---|---|---|
| 1 | `400 — Only valid tools of type 'function' … 0.type: Invalid input` | **Wire format bug**: `tools` were sent flat (`{name, description, parameters}`) instead of the Chat-Completions shape `{type:"function", function:{…}}`. Strict providers (the "toolcall" router, GLM) reject; lenient ones accept — hence "first try works, later fails". | Transport now wraps every tool (and `tool_choice`) into OpenAI shape before `JSON.stringify`. |
| 2 | `400 — Provider returned error` forever after one failure | **Transcript poisoning**: if a run is stopped mid-tool-loop, the transcript keeps an assistant `tool_calls` message whose answers are missing → every later request is invalid. | `buildTranscript()` now repairs chains: unanswered calls get a synthetic `interrupted` tool result; orphan tool messages are dropped. Repair runs on every request. |
| 3 | `429 — Provider returned error` (free-model rate limits) | No retry — one429 = failed turn. | Retry with backoff (2 tries, 1.5 s / 4 s) on 429/5xx when nothing has streamed yet; aborts and 4xx are never retried. |
| 4 | `402 — insufficient OpenRouter credits … never purchased credits` | The account has **no credits**; paid models (incl. the default `gpt-4o-mini`) are blocked account-wide. Not an app bug — but the app made it look like one. | Actionable message (credits link + "switch to a $0 model"), **new FREE ($0) group pinned to the top of the model picker**, error text includes the model id. |
| 5 | "App not optimized for mobile" | Header pill row wrapped into stray second line (seen in screenshot 1); composer/tab bar could sit under Android gesture bar; suggestion taps lost to keyboard. | Pills → single horizontal scroll row; `react-native-safe-area-context` insets on composer + tab capsule; `keyboardShouldPersistTaps`. |
| 6 | "MCP is not working / no token like Claude" | MCP required manually pasting a Bearer header; no presets; no sign-in flow. | Preset catalog (GitHub remote MCP one-tap), **GitHub device-flow sign-in** (open github.com/login/device, enter code — no token pasting), Test/Status kept, PAT fallback kept. |
| 7 | "Data not lost like you" | Data IS persistent (AsyncStorage) but invisible, unexportable, wiped on uninstall, no cloud. | **Export/Import backup to device storage** (SAF → Documents), plus GitHub cloud backup in phase 2 (§3). |

---

## 2. Where data lives today (answer to "tell me the storage of data")

Everything is **virtual** — the agent never touches the real filesystem:

| Data | Store | Android location | Survives restart | Survives uninstall | User-visible |
|---|---|---|---|---|---|
| Sessions, chat transcripts, cost | zustand → AsyncStorage key `pocketagent.sessions` | app-private sandbox `/data/data/com.altercodex.app/` (AsyncStorage RocksDB/SQLite) | yes | **no** | no |
| Settings, API key, MCP servers, theme | AsyncStorage `pocketagent.settings` | same sandbox | yes | no | no |
| Workspace files the AI writes (`AGENTS.md`, `src/*` …) | in-memory file map, snapshot history (undo), persisted `pocketagent.workspace` | same sandbox | yes | no | no |
| Skills created in-app | workspace files `skills/<id>/SKILL.md` | same sandbox | yes | no | no |
| APK itself | Play-style install | `/data/app/…` | yes | n/a | yes |

So: **durable across app restarts, but it is app-private and dies with the uninstall** — like a notebook locked inside the app. v3 adds ways out (§3).

---

## 3. Storage — the different ways (chosen architecture)

| Way | How | Pros | Cons | Status |
|---|---|---|---|---|
| **A. Local sandbox** (today) | AsyncStorage per-app | instant, offline, zero setup | invisible, wiped on uninstall, no sync | shipped |
| **B. Device storage (SAF)** | `expo-file-system` Storage Access Framework → user-picked folder (e.g. Documents/alterCodex) | user-visible real files, survives uninstall, "internal storage of my device" | manual export/import | **shipped this release** (Settings → Data) |
| **C. GitHub (cloud, "like my memory")** | Sign in once (device flow §4), snapshot workspace+sessions to a private gist/repo via Contents/Gist API; restore anywhere | survives uninstall, versioned, multi-device, closest to how a git-backed agent remembers | needs network + sign-in | phase 2 (auth lands now) |
| **D. Other clouds** (Dropbox/Drive) | vendor APIs + OAuth | redundant with C | extra integrations | not planned |

Auto-backup cadence (phase 2): snapshot after every N tool-edits or on app background.

---

## 4. MCP — the different ways (chosen architecture)

| Way | How | Token entry? | Status |
|---|---|---|---|
| **A. Manual server** | name + URL + optional Authorization header | yes (header) | shipped (v2) |
| **B. Presets** | one-tap: GitHub remote (`https://api.githubcopilot.com/mcp/`), context7, … | no for add; auth per preset | **shipped this release** |
| **C. GitHub device-flow sign-in** (Claude-like) | Settings → create a free OAuth App once (public **client id** — not a token/secret) → "Sign in with GitHub" shows `WDJB-MJHT`-style code + opens github.com/login/device → app polls → stores `gho_…` as the server's Authorization header | **no token ever pasted** | **shipped this release** |
| **D. Dynamic client registration / hosted OAuth app** | would need GitHub to support DCR (they don't — verified upstream issue #1404) or our own registered app + secret | — | blocked upstream; revisit if GitHub adds DCR |

Notes: GitHub MCP remote = streamable HTTP; scopes `repo,read:user,workflow,admin:org`; PAT still accepted as fallback. MCP tools surface as `mcp__<server>__<tool>`, permission-gated (ask in Build, hidden in Plan/Read-only, auto in Auto).

---

## 5. Shipped in this release (v3.0)

1. Tool wire-format fix (the400s) · transcript repair (the "works once then broken" loop) ·429/5xx retry · actionable402/400/404 messages
2. Model picker: **FREE ($0) group first**
3. Mobile: scrollable pill header, safe-area composer/tab bar, keyboard tap-through
4. MCP: preset catalog + GitHub device-flow sign-in (no token) + PAT fallback
5. Data: **Export/Import backup** to device storage (Settings → Data), storage map documented (§2)
6. Tests: wire-format, transcript-repair, retry, device-flow suites added to smoke (≥48 → …)

## 6. Phase 2 (next)

- GitHub cloud snapshot/restore (§3C) on the token from §4C
- Auto-backup on background + per-edit journal
- More MCP presets; MCP tool count shown in chat header
- Play Store packaging (release keystore, feature graphic)

## 7. Acceptance (this release)

`tsc --noEmit` clean · smoke all pass · web bundle 200 · APK rebuilt (`com.altercodex.app`) · grep shows every `body.tools` entry carries `type:"function"` · free group first in picker · device-flow round-trip passes with mocked fetch.
