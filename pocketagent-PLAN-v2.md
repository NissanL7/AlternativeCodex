# PocketAgent v2 — Liquid Glass UI, Icon System, Feature Audit & MCP

*Plan for the interface overhaul requested: liquid-glass theme modeled on how modern
Codex alternatives (OpenCode, Cline, Kilo, Grok Build) present themselves, zero emoji,
dead-weight removed, plus a full feature audit — closing the one real gap: **MCP**.*

---

## 1. Feature audit (current v1 → v2 scope)

| # | Feature | v1 status | v2 action |
|---|---|---|---|
| 1 | Streaming chat + tool loop (OpenRouter XHR-SSE) | ✅ | keep |
| 2 | Plan / Build / Auto / Read-only modes | ✅ | keep |
| 3 | Permissions allow/ask/deny + always-choices + settings defaults | ✅ | keep |
| 4 | Sessions: create/resume/fork/delete/persist | ✅ | keep |
| 5 | Undo/redo checkpoints + line-diff viewer | ✅ | keep |
| 6 | Skills (4 builtin + project SKILL.md + load_skill) | ✅ | keep |
| 7 | Subagents (`task`, read-only child loop) | ✅ | keep |
| 8 | AGENTS.md injection | ✅ | keep |
| 9 | Model catalog: search, tool-filter, pricing, context, mid-session switch | ✅ | keep |
| 10 | Cost/token tracking per session & step | ✅ | keep |
| 11 | Slash commands (10) | ✅ | keep |
| 12 | web_fetch (reader-proxy→direct) + optional native web_search | ✅ | keep |
| 13 | Context compaction over threshold | ✅ | keep |
| 14 | run_js execution tool | ✅ | keep |
| 15 | Multi-project virtual workspaces | ✅ | keep |
| 16 | Dark/light theme, data export | ✅ | re-skin |
| 17 | **MCP connection** | ❌ **none** | ✅ **BUILD: streamable-HTTP MCP client** |
| 18 | Git / isomorphic-git, PR review | ❌ | phase 3 (documented) |
| 19 | Desktop pairing (`opencode serve` transport) | ❌ | phase 3 |
| 20 | Voice, cron, chat channels, browser automation | ❌ | phase 3 |

### MCP answer (explicit)
**v1 had no MCP connection whatsoever** — no client, no config, no tools. Every serious
alternative (OpenCode, Cline, Goose, Pi, Qwen, Gemini CLI, xibe…) ships MCP, so v2 adds
a real one:

- **Transport:** MCP *streamable HTTP* (`POST` JSON-RPC, `Accept: application/json, text/event-stream`) — the only mobile-viable transport (no stdio process spawning on a phone). Handles both plain-JSON and SSE responses, optional `Mcp-Session-Id` header negotiation, `initialize` → `notifications/initialized` handshake.
- **Config:** Settings → MCP servers: name, URL, optional `Authorization` header, enable/disable, "Test & list tools".
- **Wiring:** discovered tools enter the agent's tool list as `mcp__<server>__<tool>` with JSON-schema parameters; results return as normal tool messages; **permission-gated** (ask in Build mode — external side effects), disabled in Plan/Read-only.
- **Failure mode:** a dead server degrades to a tool-result error, never a crash; list-tools cached per run.

---

## 2. Liquid Glass design system (the visual spec)

Reference: Apple's Liquid Glass + the restrained, dense aesthetic of OpenCode/Cline/Grok
terminals. Principles:

1. **Depth by layering, not boxes.** Deep gradient backdrop → floating glass panels → content. Panels are *translucent* (never opaque cards).
2. **Glass recipe** (the `Glass` primitive):
   - tint: `rgba(255,255,255,0.06)` dark / `rgba(255,255,255,0.55)` light
   - 1px specular border: `rgba(255,255,255,0.14)` (top-edge feel via slightly stronger alpha)
   - `expo-blur` backdrop blur (web = CSS `backdrop-filter`, native = real blur) with graceful rgba fallback
   - radius: 20–24 for panels, 14 for rows, full-round for pills
   - shadow: `0 8 24 rgba(0,0,0,0.28)` for floating elements (sheets, composer, tab bar)
3. **Backdrop:** solid deep base (`#070b14` dark / `#eef2f8` light) + 3 soft radial glow blobs (accent blue, violet, mint) blurred behind everything — gives the glass something to refract.
4. **Accent:** single vivid blue (`#4f8cff`) with cyan-leaning gradient for primary actions (`expo-linear-gradient`). Semantic colors kept minimal: green ok, red destructive, amber warn.
5. **Type:** system font for prose; **monospace reserved for tool names, paths, code, tokens** (terminal DNA from the alternatives). Compact 12–13px labels, uppercase micro-labels with letterspacing for section headers.
6. **Motion:** sheets slide, rows press-scale via opacity (no gratuitous animation).
7. **Icons only — no emoji anywhere.** `@expo/vector-icons` **Ionicons** (bundled font, works offline, native + web). One consistent stroke family; filled variants for active state.

### Icon map (emoji → Ionicons)
| Old | New |
|---|---|
| 💬 📁 📚 ⚙️ (tabs) | `chatbubbles` / `folder-open` / `book` / `settings` (outline, filled when active) |
| + / ⋯ / ‹ | `add` / `ellipsis-vertical` / `chevron-back` |
| 🗂 ⑂ 🗑 (menu) | `arrow-forward-circle-outline` / `git-branch` / `trash-outline` |
| 🔧 (tool count) | `construct-outline` |
| ⏳ 🟢 🔴 (tool status) | `time` / `checkmark-circle` / `close-circle` / `remove-circle` |
| 📁📖✏️✂️🗑🔎🔍🌐⚡🧩📚📘 (tools) | `apps` `eye` `save` `create` `trash` `search` `grid` `globe` `flash` `layers` `library` `book` |
| 📝 📄 (files) | `document-text` / `document` |
| ↩ ↪ | `arrow-undo` / `arrow-redo` |
| ⚠️ ✅ ❌ ⬇️ ↗ | `warning` `checkmark-circle` `close-circle` `download` `open-outline` |
| ⏹ ↑ ▾ ✓↻ | `stop` `arrow-up` `chevron-down` `checkmark` `refresh` (kept as icons, they're symbols not emoji) |

### Dead weight removed (the "unnecessary things" pass)
1. `Skills.tsx` — stray **Chinese label “内置”** → `BUILTIN` badge (bug from v1).
2. `Settings` — **"Get a key ↗" button was dead** (toggled password visibility instead of opening a URL) → real `Linking.openURL('https://openrouter.ai/keys')`.
3. `Settings` — X-Title attribution field hidden (power-user setting, fixed default kept in code).
4. `Sessions` — welcome banner shortened to one line.
5. `Files` — stats line condensed; redundant per-row size text kept only on files >1k.
6. `Chat` — header pill row unified (mode · model · cost/ tokens as3 glass pills max, stop/continue replaces cost pill while running); "🔧 N tool calls" line → single icon+count chip.
7. `App.tsx` — removed the no-op ApprovalSheet comment block; tab bar becomes a floating glass capsule.
8. Empty states standardized (icon + one line + one action), no prose walls.

### Per-screen treatment
| Screen | Changes |
|---|---|
| **Shell** | glow-blob backdrop; floating **glass tab capsule** (4 icons, active = filled + tint pill) |
| **Sessions** | glass cards w/ press feedback, icon-only action row, slim setup notice |
| **Chat** | glass header (frosted, safe-area), glass pill controls, user bubble = accent gradient, assistant = bare markdown (clean), tool cards = glass rows w/ icon + mono name, approval sheet = floating glass panel with4 pill buttons, composer = glass bar w/ gradient send button |
| **Files** | glass rows, pinned AGENTS.md as accent-tinted glass, viewer toolbar glass, diff summary bar glass |
| **Skills** | glass cards, `BUILTIN`/`PROJECT` mono badges (no emoji), body in glass panel |
| **Models** | glass rows, mono ids, colored tool-capability chip, sticky glass search bar |
| **Settings** | glass sections w/ uppercase micro-labels, toggle rows, key field w/ validation status icon, MCP section added |
| **Approval sheet** | glass, drag handle, icon per choice, destructive = red tint |

---

## 3. MCP build plan

1. `src/engine/mcp.ts` — `McpServerConfig`, `mcpInitialize`, `mcpListTools`, `mcpCallTool` (JSON + SSE response parsing, session header, timeout, error → string result).
2. `settings` store — `mcpServers: {id,name,url,auth?,enabled}[]`.
3. `runner` — per turn: for each enabled server (cached `tools/list`), prepend `McpToolDef`s; dispatch names `mcp__*` in `execute`.
4. `permissions` — `mcp__` prefix → `ask` in build/auto-except-auto, denied in plan/readonly.
5. **Settings → MCP section** — add/test/toggle/remove server; shows discovered tool names.
6. Smoke tests — mocked `fetch`: initialize + list + call round-trip; permission prefix check.

## 4. Acceptance

- `npx tsc --noEmit` clean · `npx tsx scripts/smoke.ts` ≥ old assertions + MCP tests pass
- Web bundle builds; **zero emoji** (`grep` for emoji codepoints returns none in `src/` + `App.tsx`)
- Every screen renders glass layers with blur fallback; icons all Ionicons
- MCP: add `https://…/mcp` server → Test → tool count appears → agent can call the tool after approval
