# Complete Feature Lists — All Codex Alternatives

*Companion to `codex-alternatives-research.md`. Every feature below was sourced from official docs, READMEs, or detailed reviews (Dec 2026). ✅ = built-in, ➕ = via extension/plugin, ❌ = deliberately absent.*

---

## 1. Codex CLI (openai/codex) — the baseline — Apache-2.0, 138.9k★

**Surfaces:** terminal TUI (Rust single binary), VS Code extension, desktop app (`codex app`), cloud web agent (closed), `codex exec` (headless), `codex app-server` (JSON-RPC), official SDK (TypeScript + Python)

**Agent & workflow**
- ✅ Interactive agent loop: reads repo, edits files, runs commands, iterates
- ✅ Plan-then-execute with approval gates
- ✅ `codex exec` non-interactive mode — read-only sandbox by default, final message → stdout, progress → stderr, `--json` JSONL events, `--output-schema` to force JSON Schema output, `--ephemeral`, `--skip-git-repo-check`, session resume (`exec resume --last`)
- ✅ `codex review` — review uncommitted changes, a base branch (`--base main`), or a commit; also `/review` in TUI
- ✅ Subagents (`/subagents`), background tasks
- ✅ Skills (`SKILL.md` folders in `.agents/skills/` + `~/.agents/skills`), invoked via `$name` or `/skills`; `$skill-creator` writes skills for you
- ✅ Plugins — bundle skills + MCP servers + hooks; `codex plugin add <plugin>@<marketplace>`, marketplaces
- ✅ Hooks system (prompt auditing, Mar 2026)
- ✅ MCP client (dual MCP support: client + can serve)
- ✅ AGENTS.md project instructions
- ✅ Config profiles (`codex -p review` layers `~/.codex/review.config.toml`), `codex features list` feature flags

**Safety**
- ✅ OS-level sandbox — 3 modes: `read-only`, `workspace-write` (default), `danger-full-access` (explicit opt-in)
- ✅ Platform enforcement: Apple Seatbelt (macOS), Landlock + seccomp + bubblewrap (Linux/WSL2), native Windows sandbox
- ✅ Approval policies: `on-request`, `never`, granular (per-category: sandbox escalation, rules, MCP elicitations, skill scripts…); retired: `untrusted`
- ✅ Permission presets via `/permissions`: Read Only / Default / Approve-for-me / Full Access
- ✅ **Auto-review** (`--approve-for-me`): a separate reviewer agent answers approval requests (blocks secret exfil, credential probing, destructive actions); "not a deterministic security guarantee"
- ✅ Network off by default in workspace-write (`sandbox_workspace_write.network_access = true` to enable)
- ✅ `.git`, `.agents`, `.codex`, `.aws` always read-only
- ✅ `--dangerously-bypass-approvals-and-sandbox` (`--yolo`) — for externally-sandboxed envs only

**Models & platform**
- ✅ OpenAI models first-class (ChatGPT plan sign-in or API key)
- ✅ Local models via Ollama / LM Studio (`--oss` flag, built-in Ollama client)
- ✅ Custom providers via `[model_providers]` — **Responses API only** (`wire_api = "chat"` removed, hard error)
- ✅ app-server: JSON-RPC 2.0 over stdio (stable) / WebSocket (experimental) — threads/turns/items primitives, approval callbacks (`execCommandApproval`, `applyPatchApproval`), `review/start`
- ✅ Remote-control pairing (experimental): pair codes, `--remote ws://`
- ✅ App/connector integrations (`features.apps`)
- ✅ Windows native (PowerShell + own sandbox), macOS, Linux
- ❌ Multi-provider routing as a first-class feature (Responses-API gate only)

---

## 2. OpenCode (anomalyco/opencode) — MIT, 233.8k★

**Surfaces:** terminal TUI, `opencode mini` (small TUI), desktop app (beta: macOS/Win/Linux), web UI (`opencode pair`), VS Code integration (auto-installs from terminal), JetBrains/Neovim/Zed/Emacs extensions, mobile apps (iPhone TestFlight, Android), headless `opencode run`, server `opencode serve`, ACP agent (`opencode acp`), SDK (`@opencode/sdk`, `@opencode/client`)

**Architecture (v2)**
- ✅ Shared background service — one server per user owns sessions, config, integrations, permissions; TUI/web/desktop all connect; `--standalone` for private server, `service set disabled true` to opt out
- ✅ Sessions live in server DB — every client sees them; resume/branch/fork (`--continue`, `--session`, `--fork`)
- ✅ OpenAPI server interface for external programs

**Agents**
- ✅ Primary agents: **build** (full access), **plan** (restricted) — Tab to switch
- ✅ Built-in subagents: **general** (multi-step w/ tools), **explore** (read-only codebase search), **scout** (read-only external docs/dependency research) — plus hidden Compaction/Title/Summary system agents
- ✅ Custom agents as markdown files in `.opencode/agents/` (or `~/.config/opencode/agents/`) — system prompt, model, primary/subagent role, tool permissions; invoked via `@` mentions
- ✅ Subagents run in background child sessions, can use a different model; nesting depth default 1
- ✅ Experimental todo list (`"experimental": { "todo": true }`)

**Tools**
- ✅ Built-in: read, edit, shell/bash, glob, grep, webfetch (markdown/text/html, 120s timeout), websearch, subagent, execute (Code Mode), external_directory, attachments, references
- ✅ **Code Mode** — small JS interpreter (`@opencode/codemode`); agent composes tool calls in a script (map/filter/parallel calls in one round trip); on by default for every MCP server (`codemode: false` to opt out)
- ✅ Browser tool
- ✅ Language-server tooling (auto-selects LSP for the model)
- ✅ Git **worktree** creation for isolated branches (experimental: ask OpenCode to create one and move its session there)
- ✅ Background shell commands + hotkey to background a long-running foreground command

**Permissions & safety**
- ✅ Ordered `permissions` array: action + resource + effect (`allow`/`ask`/`deny`), **last match wins**; actions: shell, edit, read, glob, grep, subagent, skill, webfetch, websearch, external_directory, MCP tools
- ✅ Per-agent permission overrides (`agents.<id>.permissions`)
- ✅ Managed/enterprise policy: centrally disable providers, deny `experimental.server.pair`, strict `plugin.use` allowlists, deny `skill.use` (`*:*`) — user config can't override managed denies
- ✅ `--auto` mode approves everything not explicitly denied (ask auto-rejects in `run` mode)
- ✅ Defaults: allow-everything base; ask on external dirs, `.env` reads, doom-loop detection
- ✅ `/undo` + `/redo` — git-snapshot-based rollback of messages and file changes (requires git repo; doesn't revert pushes/deploys/MCP side effects)
- ✅ `/share` public session links (can be disabled project-wide: `"share": "disabled"`); enterprise SSO-restricted sharing

**Extensions**
- ✅ **Skills** — `SKILL.md` in `.opencode/skills/`, discovered from `.claude/skills/` and `.agents/skills/` too (Claude Code skills work unmodified); per-skill allow/ask/deny incl. wildcard + `@sha256:` version pinning for MCP skills; advertised to model with ID+name+description only (body loaded on demand)
- ✅ **Plugins** — JS/TS files or npm packages (installed via Bun); hooks (`tool.execute.before`, `session.idle`, compaction), custom tools, hot reload; project plugins in `.opencode/plugins/`; CLI: `opencode plugin add/list/check/update/remove`; ~40 community plugins (Helicone, Sentry, Firecrawl, Tavily, Daytona…)
- ✅ **Custom commands** — markdown files in `.opencode/commands/` → slash commands
- ✅ MCP: local (command) and remote (URL + headers, OAuth via `/mcps` screen), connection pooling across directories (v2.5), `opencode mcp add`
- ✅ ACP server — editors (Zed etc.) drive OpenCode with its tools/permissions/rules intact

**Models & enterprise**
- ✅ 200+ providers via Models.dev (75+ documented), free models no-account, Ollama/LM Studio/llama.cpp, ChatGPT Plus/Pro sign-in, GitHub Copilot sign-in (Claude subscription login removed Mar 2026)
- ✅ `/models` switch mid-session; multi-session parallel on one project
- ✅ Enterprise: provider allowlists, SSO-restricted share, self-hosting, managed policy
- ✅ `/init` scans repo and writes AGENTS.md; falls back to CLAUDE.md
- ❌ Claude Pro/Max subscription routing (removed after Anthropic legal request)

---

## 3. Pi (earendil-works/pi) — MIT, 127.5k★

**Surfaces:** terminal TUI (TypeScript), print/JSON mode for scripts, RPC, embeddable via SDK, ACP agent (Zed), package manager (`pi install npm:/git:`)

**Philosophy: deliberately minimal core — everything else is an extension**

**Core (built-in)**
- ✅ 4 default tools: `read`, `bash`, `edit`, `write` (full set incl. optional: `powershell`, `grep`, `find`, `ls`, `codemode`, `tool_search` — configurable via `defaultTools`)
- ✅ **No approval prompts by default** — runs with your account's permissions (docs say: run in a container)
- ✅ Session tree: `/fork` (branch from a previous message), `/clone`, `/compact`, resume
- ✅ `!command` shell passthrough (sends output to model), `!!command` (hidden)
- ✅ `@` file fuzzy search, Tab path completion, image paste (Ctrl+V), external editor (Ctrl+G), multi-line input
- ✅ Thinking-level selection (`/thinking`), border color shows current level
- ✅ Project trust dialog before loading `.pi/` settings/extensions/skills
- ✅ Prompt templates (Markdown, `/name`)
- ✅ Skills per Agent Skills spec — reads `.agents/skills/` and `~/.agents/skills/`; registered as `/skill:name` commands
- ✅ MCP built in since Pi 1.0 (`pi mcp add`), incl. codemode for composing tool calls

**Local models**
- ✅ **Native llama.cpp router integration** — `/llama` downloads/loads/unloads GGUF models from a folder or Hugging Face, on demand; `/model` selects loaded model
- ✅ `models.json` for Ollama, LM Studio, vLLM, SGLang (OpenAI-compatible endpoints), classifier and image model entries
- ✅ Credential precedence: `--api-key` → `auth.json` → `models.json` → env vars
- ✅ `/login` for built-in providers (subscriptions/API keys), `/logout`, `/scoped-models` for Ctrl+P cycling

**Extensibility (the actual product)**
- ✅ **Extensions** — TypeScript modules in `~/.pi/agent/extensions/` or `.pi/extensions/`; register custom tools (`pi.registerTool()`), commands (`pi.registerCommand()`), providers, event handlers, custom TUI components (`ctx.ui.custom()`), session persistence, permission gates, git checkpointing, path protection, custom compaction, hot-reload (`/reload`)
- ✅ **Packages** — bundle skills+extensions+templates+themes; `pi install npm:` / `git:`; dependencies via adjacent package.json
- ✅ Built-in extension shims: `builtin:mcp`, `builtin:llama.cpp`, `builtin:codemode`, `builtin:tool-search` (disable individually)
- ✅ Themes (custom terminal styling)
- ❌ (by design) subagents, plan mode, permission popups, built-in to-dos, background bash — build/install them yourself

---

## 4. Gemini CLI (google-gemini/gemini-cli) — Apache-2.0, 110.0k★

**Surfaces:** terminal CLI, Gemini CLI Companion extension (VS Code-compatible: adds 10 recent files, cursor position, selection ≤16KB), JetBrains/Zed via ACP Agent Registry, headless mode, `--acp` mode (JSON-RPC over stdio)

**Built-in tools**
- ✅ Filesystem: `ls`, `read_file` (text/images/PDFs), `read_many_files` (globs, base64 media), `write_file`, `glob`, `search_file_content` (regex), `replace` (single/many)
- ✅ Shell: `run_shell_command`
- ✅ Web: `web_fetch`, `google_web_search` (Google Search grounding)
- ✅ Memory: `save_memory` (persistent cross-session)
- ✅ Todos for complex workflows
- ✅ Experimental **browser agent** (off by default, Chrome 144+): navigates pages, clicks, extracts

**Context & instructions**
- ✅ **1M token context window** (Gemini 3 models; Gemini 4 Neon not optimized — use Antigravity)
- ✅ Hierarchical `GEMINI.md`: `~/.gemini/GEMINI.md` → workspace files → just-in-time directory-level files; `/memory show` lists loaded context
- ✅ `.gemini/settings.json` project settings, `.geminiignore`

**Extensions & MCP**
- ✅ **Extensions** — package prompts + MCP servers + custom commands; install from URL/git with `--ref`, enable/disable/update/link; Google Cloud examples (security scan, Cloud Run deploy)
- ✅ MCP servers (stdio local + remote HTTP sync/streaming, **OAuth 2.0**); `/mcp` manager shows CONNECTED/CONNECTING status, tools, discovery
- ✅ Custom commands: `~/.gemini/commands/` (user) + `.gemini/commands/` (project, versioned, overrides user)
- ✅ Agent Skills (`/skills` enable/disable/link/reload)

**Modes & automation**
- ✅ Plan mode 🔬 (read-only), Subagents 🔬, Remote subagents 🔬
- ✅ Checkpointing (session snapshots), Rewind (replay sessions)
- ✅ Sandboxing (isolate tool execution), Policy Engine (replaces `--allowed-tools`)
- ✅ Hooks (behavior customization scripts), model routing (auto fallback), model selection + thinking budget config
- ✅ Headless mode for scripts/CI
- ✅ Slash commands `/` (e.g. `/mcp`, `/memory`, `/tools`, `/extensions`), `@` file injection, `!` shell passthrough (bare `!` toggles shell mode)
- ✅ Quotas: Google sign-in 60 req/min, 1000 req/day; API key 1000 req/day; paid/Vertex for more
- ✅ Telemetry config (`GEMINI_TELEMETRY_*`)
- ❌ Free tier moved to **Antigravity CLI** (Jun 18, 2026) — repo open but free sign-in relocated

---

## 5. Open Interpreter (openinterpreter/openinterpreter) — Apache-2.0, 69.1k★

*The Codex CLI fork optimized for open models (Kimi K3, GLM 5.3, DeepSeek, Qwen)*

**Core**
- ✅ Rust rewrite based on Codex (`codex-rs`) — shares TUI, sandboxing, approvals, AGENTS.md, skills, MCP, exec mode, slash commands
- ✅ **`/harness` emulation** — switch the model's harness mid-session: `native`, `claude-code`, `claude-code-bare`, `zcode`, `kimi-code` (Rust reimplementation Moonshot recommends for Kimi), `kimi-cli`, `qwen-code`, `deepseek-tui`, `swe-agent`, `minimal`; auto-selects by model family; `harness_guidance` reliability mode
- ✅ `/model` provider/model switcher; generated provider catalog (refresh via `scripts/write_provider_catalog.py`)
- ✅ **`--chat-completions`** mode — runs any OpenAI-compatible provider (vs Codex's Responses-only)
- ✅ Native sandboxing on macOS, Linux, **Windows**
- ✅ `interpreter exec` headless for scripts/CI; `interpreter resume --last`
- ✅ Background commands (`/ps` list, `/stop` end)
- ✅ MCP client (`[mcp_servers]` config, per-server `default_tools_approval_mode = "prompt"`) **and** `interpreter mcp-server` (expose itself as an MCP server)
- ✅ **`interpreter acp`** — ACP agent for editors
- ✅ **Codex SDK drop-in**: `new Codex({ codexPathOverride: "interpreter" })` — one-line swap; speaks the Codex exec protocol (compat test script included)
- ✅ Shared standards: `AGENTS.md`, `.agents/skills/`, MCP, ACP — no lock-in format
- ✅ **QA skill** built in — drives web apps via `agent-browser`, native apps via `trycua` (operate & test interfaces)
- ✅ Hooks, permissions, skills, exec support
- ✅ Session persistence, provider-specific guides (Kimi K3, DeepSeek, GLM)
- ✅ Python legacy fork lives on at `endolith/open-interpreter`

---

## 6. Aider (Aider-AI/aider) — Apache-2.0, 50.5k★

**Surfaces:** terminal CLI (Python, pip/pipx/uv), watch mode for any editor, cloud option

**Git-native core**
- ✅ **Auto-commit** every AI edit as its own git commit with generated message (`--no-auto-commits` to disable) — revert/bisect/blame keep working
- ✅ **Repo map** — tree-sitter-parsed structural map of the whole repo (files as graph nodes, ranked by relevance, `--map-tokens` budget, default ~1K); `/map`, `/map-refresh`
- ✅ **Diff-based edit formats** — whole-file, diff, fenced diff, or model-specific formats
- ✅ Multi-file coordinated refactors in one request

**Modes**
- ✅ `/code` (default — edits), `/ask` (questions only), `/architect` (two-model: planner + coder), `/help`
- ✅ `--architect` + `--weak-model` for cheap-planner workflows

**Quality loops**
- ✅ `/test <cmd>`, `--test-cmd` + `--auto-test` — runs tests after every edit, failures feed back until fixed
- ✅ `/lint <cmd>`, `--lint-cmd` + `--auto-lint` — built-in linters for popular languages, re-runs until clean
- ✅ `/run <cmd>` — run any command, see output in chat

**Workflow**
- ✅ **Watch mode** (`--watch-files`) — inline `AI!` (do it) / `AI?` (answer) / plain `AI` (multi-line instruction) comments in any file trigger edits/answers from your editor; works across `#`, `//`, `--`, `<!--` syntaxes
- ✅ **Voice input** — `/voice` or `--voice` via Whisper (also image/URL input)
- ✅ `/add`, `/drop`, `/diff`, `/undo` (git-aware)
- ✅ `.aider.conf.yml` config, `.aider*` ignore files, `--map-tokens`
- ✅ Nearly any model: OpenAI, Anthropic, Gemini, DeepSeek, xAI, Azure, Bedrock, Vertex, OpenRouter, GitHub Copilot, Ollama, any OpenAI-compatible endpoint (via LiteLLM)
- ✅ Holds no state beyond the repo — no cloud, no server index, no account
- ❌ No MCP, no plugins, no skill system, no sandbox/approval system, no subagents — git is the safety net
- ⚠️ Development slowed: last release Feb 2026 (v0.86.2), last main push May 2026

---

## 7. Qwen Code (QwenLM/qwen-code) — Apache-2.0, 31.4k★

**Surfaces:** terminal TUI, headless (`-p`, text/JSON/streaming-JSON), Desktop app (macOS/Win/Linux), Web UI (`qwen serve --open`, experimental), daemon (`qwen serve` — HTTP + SSE, ACP, multiple workspaces, Web Shell), IDE plugins (VS Code, Zed, JetBrains), chat channels, SDKs

**Agents**
- ✅ **SubAgents** — own system prompt, context, model, approval mode, tools; foreground/background; `subagent_type: "fork"` inherits parent conversation; `/agents create` wizard, `/agents manage`; `list_agents` + `send_message` to resume/continue background agents (20-notification queue cap)
- ✅ **Agent Teams** (experimental) — leader + teammates sharing task list, read-only investigators, optional single worktree writer
- ✅ **Agent Arena** (experimental) — same task on multiple models in isolated git worktrees, compare side by side, merge winner
- ✅ **Dynamic Workflows** (opt-in) — model writes JS workflows orchestrating agents: parallel fan-out, verification passes, resumable runs
- ✅ **Goals** — `/goal` keeps session working until an independent verifier accepts, within token budget
- ✅ **Scheduled tasks** — `/loop` + cron tools
- ✅ Auto-Memory (`QWEN.md` + Auto-Memory across sessions)

**Tools & integrations**
- ✅ Skills (instructions, scripts, templates, resources)
- ✅ MCP (any server) + Extensions packaging prompts/MCP/subagents/skills/commands — **installs Gemini CLI Extensions, Claude Code Marketplace, Qoder, and Agent Plugins v1** formats
- ✅ Hooks (before/after tool calls, session start/end — scripts, HTTP, functions, prompts)
- ✅ **LSP integration** (experimental) — go-to-definition, references, diagnostics, code actions
- ✅ **Computer Use & Browser Use** via native MCP tools
- ✅ Voice input (configurable ASR), **Qwen Live** (experimental speech-to-speech + screen sharing), image generation tool (PNG)
- ✅ Session Workflow view (flowchart of plan/execution, experimental) — approval requests surface in main UI

**Safety**
- ✅ 5 approval modes; **Sandboxing** — macOS Seatbelt, Linux/Windows Docker or Podman (`-s` flag)
- ✅ Checkpointing for state restore
- ✅ Per-task subagent permissions (read-only enforcement travels with dispatch), permission templates in `.qwen/fork-profiles/`, private per-clone task instructions
- ✅ Channel pairing mode with viewable/revocable approver list

**Channels** (one agent process, isolated sessions per user)
- ✅ Telegram, WeChat, QQ Bot, DingTalk (+ interactive cards, webhook sending), DingTalk Workspace, WeCom (+ callback), Feishu (+ webhook), GitHub, GitLab (todos/@mentions as inbound), Email
- ✅ Session scopes: user / chat_thread / single; multiSession (8 named tasks)

**Models**
- ✅ OpenAI, Anthropic, Gemini, Qwen APIs + third-party + Ollama/vLLM; runtime switching; headless execution budgets
- ⚠️ Origin: fork of Gemini CLI v0.8.2, independent since v0.1

---

## 8. Grok Build (xai-org/grok-build) — Apache-2.0, 28.3k★

**Surfaces:** full-screen Rust TUI (`grok`), headless (`grok -p`), ACP (`grok agent stdio`), desktop app (formerly Cursor lineage, Grok Build 2.0)

**Agent workflow**
- ✅ **Plan mode** (`/plan`) — plan review gate before any edit; only plan file editable until approved
- ✅ **Permission modes**: Ask (default), Auto (classifier approves safe tools), Always-approve (`--yolo`/Ctrl+O), plus deny rules & hooks still applying
- ✅ **Up to 8 parallel subagents**, each in its own **git worktree**; subagents exchange messages/findings (2.0)
- ✅ **Agent Dashboard** — sessions grouped by status, turn summaries, approval requests answered in-place, dispatch new work to dirs/worktrees
- ✅ Persistent sessions + memory (`/memory`, cross-session project knowledge), resume/fork/search/export (`~/.grok/sessions/`)
- ✅ `/goal <objective>` — keep working until verified; `/tasks`, `/loop`
- ✅ Background tasks: servers, builds, test suites, monitors, queued messages — Ctrl+B task pane, Ctrl+G background a foreground cmd, live streaming rows, `x` to stop; loop recovery from repetitive output

**Automation**
- ✅ Headless: plain text or JSON output, resume sessions, `--max-turns`, `--allow`/`--deny` per run, `--sandbox workspace|strict`, `-w/--worktree`, JSON-schema constrained responses
- ✅ **`/loop` scheduler** — interval (min 60s) recurring detached subagent fires, 7-day expiry, max 50 active, stop conditions, durable option; **monitor tool** — streams long-running script output as notifications

**Integrations**
- ✅ MCP client — **imports existing configs** from `~/.claude.json`, `.cursor/mcp.json`, project `.mcp.json`
- ✅ ACP server (JSON-RPC/stdio)
- ✅ AGENTS.md, plugins, hooks, skills (each skill = its own slash command), marketplace for skills/plugins
- ✅ Web search + fetch, ripgrep grep, todo lists, cross-session `memory_search`
- ✅ Cross-session memory

**Safety**
- ✅ Sandbox **off by default** — enable `grok --sandbox workspace` (Landlock on Linux, Seatbelt on macOS; network blocking for child processes Linux-only)
- ✅ Local session storage with file snapshots
- ✅ Auth: grok.com browser login (paid plans from $8/mo Plus) or `XAI_API_KEY`
- ⚠️ Last repo push Sep 29, 2026 (activity cooled vs. daily releases earlier)

---

## 9. xibe (xibe-ai/xibe) — MIT, ~0.6k★ (new)

**Surfaces:** single static C++26 binary (~23–25 MB, ~47 ms start, ~21 MB idle), ACP (Zed/JetBrains), MCP server, scripts/CI, air-gapped SSH mode

**The Codex migration story**
- ✅ **`xibe sessions`** — lists your Codex AND Claude Code sessions in the thread list (Ctrl+J); open and continue them as xibe threads, any model; re-reads sessions bidirectionally (no duplicates when you switch back)
- ✅ Reads `~/.codex/AGENTS.md` (or `$CODEX_HOME/AGENTS.md`), `.claude/skills/`, `.claude/agents/`, `.claude/commands/` as-is
- ✅ **`xibe mcp import --from codex|claude|junie|cursor|vscode`** — one-command MCP migration (with `--dry-run`, `--force`); translates `config.toml` fields (command/args/env/cwd/url/headers/timeouts); refuses to copy secrets into files (use `xibe mcp-login` OAuth 2.1+PKCE instead)
- ✅ Signs in with your existing **ChatGPT plan, Claude Pro/Max, GitHub Copilot, or Kimi** subscription
- ⚠️ Drops encrypted/signed reasoning from Codex/Claude (account-bound), keeps readable parts

**Model freedom**
- ✅ API keys: OpenAI, DeepSeek, Gemini, Grok, Mistral, Groq, OpenRouter, …; Ollama local models; OpenAI-compatible endpoints

**Performance & context**
- ✅ **Built-in local retrieval** — `search_code` (repo), `search_docs` (docs/skills/memory); keyword out of the box, `ollama pull nomic-embed-text` for semantic; `xibe rag-bench` measures recall@k/MRR/nDCG
- ✅ Parallel tool calls; read-only tools start while model still writing

**Safety**
- ✅ **Sandboxed by default** — `claybin` backend: seccomp + Landlock + cgroup2 (Linux), seatbelt + rlimits (macOS), AppContainer + job objects (Windows); masks `~/.ssh`, `~/.aws`, `.env`; file tools refuse outside-workspace paths; network proxy refuses LAN/localhost/cloud-metadata
- ✅ `--read-only` (hides write/network tools), `--no-network` (empty network namespace, hard-required sandbox)
- ✅ **`xibe airgap user@host`** — run on an internet-less machine; laptop relays over SSH SOCKS5 with end-to-end pinned TLS; `--setup` copies credentials; `--acp` prints Zed config for remote ACP; clipboard relay for screenshots/files

**Tool suite**
- ✅ read, edit, write, apply_patch, shell, grep, glob, outline, find_definition, repo_map, git, test, diagnostics, web, search_code, search_docs, task, todo, remember — each with a purpose-built UI widget
- ✅ **Smart Mode** — flagship model plans, cheaper models execute; effort scales per turn; router learns your repo across sessions
- ✅ Subagents (`task` tool)
- ✅ CI: `xibe run "..."`, `--json`, `--events jsonl`, `--timeout`, clear exit codes

---

## 10. Cline (cline/cline) — Apache-2.0, 72.2k★

**Surfaces:** VS Code extension (5M+ installs), JetBrains plugin, CLI (interactive TUI + one-shot + JSON + yolo + zen background modes), desktop app (macOS/Windows, Tauri), SDK (`@cline/sdk`), cloud agents, Kanban board; ACP in Zed/Neovim

**Modes & approvals**
- ✅ **Plan mode** (read-only: explores, asks, proposes strategy — no writes/commands) ↔ **Act mode** (executes; every edit/command needs approval unless auto-approve)
- ✅ Granular auto-approve toggles: read project files, read all, edit project, edit all, safe commands, all commands, browser, MCP, notifications; **YOLO mode** (enterprise-gated, dangerous)
- ✅ `--auto-approve false`, Shift+Tab toggle in TUI; desktop-integrated approval via env (`CLINE_TOOL_APPROVAL_MODE=desktop`)

**Safety & history**
- ✅ **Shadow git repository** — checkpoint commit after every tool use; three restore modes: Restore Files / Restore Task Only / Restore Files & Task; `/undo`, checkpoint timeline
- ✅ Linter/compiler-error watching — fixes missing imports, type mismatches as it works
- ✅ `.clinerules` project rules (shared across CLI/VS Code/JetBrains), `.clineignore` (parsed at task start)
- ✅ `CLINE_SANDBOX` isolation mode (dedicated data dir)

**Tools**
- ✅ `read_file` (chunked), `write_to_file`, `replace_in_file`, `search_files` (ripgrep), `list_files`, `list_code_definition_names`, `execute_command`, **`browser_action` (headless Puppeteer** — clicks through dev servers, screenshots, reads console errors), `use_mcp_tool`, `access_mcp_resource`
- ✅ Sub-agent spawning + **agent teams** (coordinator → specialists, persistent team state)
- ✅ Checkpoints, diff review per edit, modify-and-reject individual hunks

**MCP & marketplace**
- ✅ **MCP Marketplace** (one-click browse/install; clones+builds from GitHub URL), stdio + HTTP/SSE transports, per-server `alwaysAllow`, timeouts, env; `cline mcp` interactive wizard; MCP Rules (trigger phrases → activate servers); admin allow-listing
- ✅ **Customize marketplace** (4.0+) for Skills, MCP servers, Plugins
- ✅ Skills (model loads rules on demand), slash commands, file mentions (`@file` + images)

**Automation & integrations**
- ✅ **Cron schedules** (persist across restarts, independent of terminal) — daily PR digests, weekly dep checks
- ✅ Event-driven runs, background `--zen` hub daemon
- ✅ Chat connectors: **Telegram, Google Chat, WhatsApp, Slack, Discord, Linear**
- ✅ Headless for CI/CD: piped input, NDJSON `--json` output, GitHub Actions/GitLab pipelines
- ✅ OAuth login (Cline account, **ChatGPT Subscription (`openai-codex`)**, OCA), configurable thinking budgets, retry limits (`--retries`)

**SDK**
- ✅ ClineCore (agent loop), Agent API, Events API, Gateway API (provider routing), Tools API, plugin system; custom tools + lifecycle hooks for logging/audit/policy

**Enterprise**
- ✅ On-prem/air-gapped, SSO, RBAC, centralized billing, admin-gated YOLO/MCP marketplace, JetBrains SSO/SLA (Enterprise tier)
- ⚠️ Subagents: available in CLI/Desktop, NOT in VS Code/JetBrains (as of Nov 2026); plan mode doesn't gate side-effecting MCP tools; checkpoints cover workspace-root files only

---

## 11. Kilo Code (Kilo-Org/kilocode) — MIT, 28.4k★

**Surfaces:** VS Code extension (1.5M+ installs, Marketplace + Open VSX), JetBrains (full family), CLI (npm/curl/Homebrew/AUR — documented as "a fork of OpenCode, enhanced"), Cloud Agents (isolated containers, GitHub/GitLab), desktop app, mobile (iOS/Android), Slack; **session state persists across all surfaces**

**Agents**
- ✅ Four built-in: **Code** (full tools), **Plan** (read-only + plan files in `.kilo/plans/` — successor to Architect), **Ask** (read-only Q&A), **Debug** (root-cause tracing)
- ✅ **Custom agents** — markdown + YAML frontmatter or `kilo.jsonc`; own model, prompt, permissions, step limit; global/project/org scoping; reads legacy `.roomodes`/`.roo/rules/` on startup (Roo migration)
- ✅ Subagent delegation built into Code/Debug — general-purpose + fast read-only explore subagents (Orchestrator mode deprecated)
- ✅ **Agent Manager** — parallel agents across **git worktrees**, unified control panel; within-agent parallel file reads/searches/commands
- ✅ **Model comparison** — run Claude/GPT/Gemini/etc. on same prompt simultaneously, side-by-side results

**Editing & review**
- ✅ **Inline autocomplete** (multiline ghost text, tab-accept) — ⚠️ being removed in pre-release (Mistral retires Codestral Dec 31, 2026)
- ✅ Fast edits, code actions, task/todo lists, **checkpoints** (snapshot restore), browser use, AI git commit generation, enhance-prompt
- ✅ Local code review in VS Code (line-level comments on diffs → structured feedback to agent)
- ✅ **Kilo Code Reviewer** — automated PR review on GitHub/GitLab (free), inline comments for bugs/security/perf/style
- ✅ **Codebase indexing** (opt-in) — full project awareness without tool-call token burn

**Models & marketplace**
- ✅ **Kilo Gateway** — 500+ models / 60+ providers, billed at provider's rate (no markup), BYOK, streaming, usage tracking, mid-task switching, free-models option
- ✅ Local Ollama models
- ✅ **MCP client** + **MCP Server Marketplace** (one-click GitHub/Linear/Postgres…, private team servers), per-tool allow/ask/deny glob permissions
- ✅ **Kilo Marketplace** — community agents, skills, MCP servers, plugins
- ✅ **Memory Bank** — persistent architecture decisions/patterns/project context across sessions
- ✅ App Builder mode (full-stack app generation)
- ✅ Autonomous CI flag (`--auto`) — auto-approves unless deny rule (trusted envs only)

**Enterprise**
- ✅ AI Management Dashboard, org-scoped config
- ⚠️ Telemetry: CLI/Desktop default-on (opt-outs), VS Code highest-level only, **JetBrains always with no opt-out**

---

## 12. Roo Code (RooCodeInc/Roo-Code) — Apache-2.0, 24.2k★ — *maintenance mode*

- ✅ Code / Architect / Ask / Debug modes, Boomerang/Orchestrator delegation
- ✅ VS Code extension only; MCP support; custom modes (`.roomodes`)
- ⚠️ **Discontinued May 15, 2026** — users migrated to Kilo Code (which reads Roo config) or Cline

---

## 13. Goose (aaif-goose/goose) — Apache-2.0, 57.8k★ — Linux Foundation (AAIF)

**Surfaces:** native desktop app (macOS/Windows/Linux, Rust), full CLI, ACP server (`goose acp` stdio + `goose serve` HTTP/WebSocket), embeddable via **oi-kit** (Rust components, Python + Kotlin bindings, alpha), custom distros (preconfigured providers/extensions/branding)

**Models**
- ✅ 85+ providers: Anthropic, OpenAI, Gemini, OpenRouter, Bedrock, Azure OpenAI, Vertex, Databricks, Snowflake, LiteLLM, xAI, Mistral…
- ✅ **Native local inference** — loads local models directly inside goose, no Ollama/server needed; also Ollama, LM Studio, Docker Model Runner, Ramalama
- ✅ **Subscription reuse**: ChatGPT Codex + GitHub Copilot sign-ins; **ACP providers** — run Claude Code, Codex, Amp, Pi inside goose (existing subscriptions)
- ✅ Per-subagent model override (`GOOSE_SUBAGENT_MODEL` / `GOOSE_SUBAGENT_PROVIDER`)

**Extensions (the heart of Goose)**
- ✅ **70+ documented MCP extensions** — GitHub, JetBrains, Playwright, Browserbase, Google Drive, databases, Computer Controller; MCP Apps render **interactive UIs (buttons, forms, visualizations) inside Desktop**
- ✅ Built-in: Developer, Memory extensions
- ✅ Per-session dynamic MCP server add

**Workflows**
- ✅ **Recipes** — portable YAML: instructions + extensions + parameters + provider settings + retry logic + response schemas; launch from CLI, desktop, deeplinks, slash commands, CI/GitHub Actions; **subrecipes** (isolated sub-agents w/ own config, run sequentially/parallel)
- ✅ **Cron scheduling** — `goose schedule add` with cron expressions
- ✅ **Subagents** — parallel/sequential, own context/model, extension scoping (e.g. `extensions: ["developer"]` for no-network analysis)
- ✅ **Goosetown** (built on primitives) — multi-agent "flocks": researchers/writers/workers/reviewers, "Town Wall" broadcast channel, adversarial cross-model reviews
- ✅ Skills

**Safety**
- ✅ **4 permission modes**: Autonomous (default — edits/deletes without asking), Manual Approval, Smart Approval (high-risk only), Chat Only; per-tool permissions
- ✅ Opt-in **prompt-injection detection** (patterns + optional ML classifier)
- ✅ Opt-in **adversary reviewer** — independent reviewer that can block tool calls (⚠️ fails open; checks shell by default)
- ✅ Anonymous opt-in usage telemetry (excludes conversations/code)
- ❌ No commercial support/compliance certifications of its own

**Standards**
- ✅ ACP server (connect from Zed, JetBrains, VS Code) AND ACP client (consume other agents)
- ✅ AGENTS.md co-governance — AAIF hosts MCP + AGENTS.md alongside Goose (founding project Dec 9, 2025)
- ✅ Headless `goose run`
- ⚠️ ACP providers can't fork/resume sessions yet; Gemini CLI/OAuth providers deprecated; chat mode + `goose review` removed in v1.60

---

## 14. OpenHands Agent Canvas (OpenHands/OpenHands) — MIT (core), 95.8k★

**Surfaces:** browser client (React), `agent-canvas` launcher (npm), OpenHands SDK (Python), legacy `openhands serve`

**Architecture**
- ✅ **Client/backend split** — Canvas renders; Agent Server executes; Automation Server schedules; workspace/sandbox isolates
- ✅ **Switchable backends**: local machine (no Docker required), Docker/Kubernetes, remote VM, Modal, OpenHands Cloud, Enterprise — switch from the header
- ✅ Multiple backends connected at once; conversations bound to one backend; remote backend = always-on agents while laptop closed
- ✅ Multiple simultaneous agents, each in its own **git worktree**

**Agents**
- ✅ Built-in **OpenHands agent** (bring-your-own LLM)
- ✅ **ACP agents**: Claude Code, Codex, Gemini CLI (subscription login auto-detected from `~/.codex/auth.json`, Keychain, etc. — login takes priority over API key), plus Pi and OpenCode (local backends only); any custom ACP server via Command field
- ✅ Model catalog queried from the agent itself (`POST /api/acp/models`) — shows what your plan can actually run

**Model access patterns**
- ✅ Direct provider key (Anthropic/OpenAI/Google/…), OpenHands LLM key, ACP subscription login, local/OpenAI-compatible (Ollama, LM Studio, LiteLLM)
- ⚠️ Ollama needs `OLLAMA_CONTEXT_LENGTH` ≥ 22,000 (32,768 recommended)

**Automations**
- ✅ **Automation Server** — cron schedules + webhook/event triggers, run history, dispatch conversations
- ✅ Integrations: Slack, GitHub (webhooks), Linear, Notion
- ✅ Automations library examples: PR triage digest, nightly security pass

**Workspace & tools**
- ✅ Conversations, files, terminal, browser, settings, secrets, MCP config UI
- ✅ Library of MCP connections + Agent Skills + custom additions
- ✅ Execution: shell, file read/write, connected tools; browser UI shows agent's browser/terminal/files
- ✅ Docker sandbox default & recommended (sandbox-free install = full filesystem access — docs warn)
- ✅ Sessions/agent profiles/LLM profiles stored server-side; backend connection info in Canvas

**Business**
- ✅ Free self-hosted core; Teams $500/mo (10 users + $50/seat, 5,000 sessions/mo cap), Enterprise custom; Coder Agents (VPC/on-prem/air-gapped) GA'd Sep 2026 as separate platform

---

## 15. Tabby (TabbyML/tabby) — source-available (Apache-2.0 core), 33.9k★

*Different category: self-hosted completion server, not an autonomous agent*

**Server**
- ✅ Single Rust binary / Docker — embedded SQLite, file storage, **no external DBMS/cloud**; OpenAPI REST + GraphQL
- ✅ Server-side inference: llama.cpp (GGUF), or remote OpenAI/Azure/Ollama APIs; separate models for completion/chat/embedding; runtime model switching (StarCoder2, DeepSeek-Coder, CodeLlama, CodeGemma, Qwen2.5-Coder, Mistral Code, Mistral Embedding)
- ✅ GPU flexibility: CUDA, ROCm, Vulkan, CPU-only

**Context engine**
- ✅ **Repository indexing** — Tree-sitter parsing → symbol/signature extraction → BM25 + semantic search, RRF fusion (RAG); multi-branch indexing (v0.32.0), GitLab MR context, incremental updates
- ✅ **Answer Engine** — Q&A over repos, docs, issues, PRs, custom pages (shareable knowledge base, fully on-prem)
- ✅ Inline chat alongside ghost-text completions

**Clients**
- ✅ VS Code (Marketplace + Open-VSX), JetBrains family, Vim, Neovim, Emacs — shared LSP-based tabby-agent; configurable debounce (default 150 ms)

**Enterprise (free in OSS)**
- ✅ SSO: GitHub, GitLab, LDAP, generic OAuth, SAML 2.0 (Okta/Azure AD/Google Workspace)
- ✅ RBAC, team management, API tokens, admin dashboard, usage analytics (acceptance rates, model usage, API volume), audit logs, notifications
- ✅ **Pochi agentic layer** (Dec 2025): reads GitHub issue → writes code → creates PR → responds to review comments, fully inside your infra
- ✅ Helm chart (K8s GPU selectors, PVCs, ingress), air-gapped install docs, SkyPilot/BentoCloud deployment
- ✅ Pricing: Community free ≤5 users (full features), Team $19/seat/mo, Enterprise custom, Tabby Cloud from $20 free credits

---

## 16. Roomote (roocodeinc/roomote) — Apache-2.0 w/ source-available terms

- ✅ Self-hosted autonomous agent on your own infrastructure
- ✅ Work assignment from **Slack, issue trackers (Jira/Linear), GitHub, or web UI**
- ✅ Full lifecycle: repo-backed answers → scoped fixes → DB migrations → bug investigations → **reviewable PRs** through your normal review workflow
- ✅ **Self-review loops** — runs the actual app, reviews own changes, attaches previews/screenshots as proof
- ✅ **Live preview URLs** for reviewers (running instance, not just diff)
- ✅ **Parallel tasks** — unlimited concurrent, incl. live multi-user sessions on same issue
- ✅ **Model-agnostic** — Claude, GPT, or open-weight; swap providers without workflow change (uses OpenCode as harness → token-efficient)
- ✅ Broad integrations: Jira, Linear, Sentry, Grafana, Supabase, BigQuery, Snowflake, Figma, Notion, PostHog, Vercel
- ✅ Every prompt/decision/line of agent in the repo; self-host, modify, redistribute for internal use/education/professional services (restriction: competing commercial products built on top)

---

## 17. Agentor (lonetis/agentor) — self-hosted "Codex in the Cloud" alternative

- ✅ **Docker worker fleet** — each worker: live tmux terminal (browser, touch-friendly), code-server VS Code (browser + native tunnel), full virtual desktop (Chromium), TCP port + subdomain mapping (Let's Encrypt/self-signed, optional basic auth)
- ✅ Pre-installed agents per worker: **Claude Code, OpenAI Codex, Google Antigravity** — signed in once per user, shared across all their workers
- ✅ **Self-configuring workers** — setup script (installs deps at every start) + init script (starts dev server/agent); agents can edit their own scripts, rebuild images, switch environments via built-in `agentor` command
- ✅ **Agents control the platform** (opt-in, per environment): manage other workers/environments/mappings
- ✅ **Rex terminal access** — SSH/tailnet gateway; every worker = a Rex session, new session = new worker
- ✅ GitHub + GitLab (.com & self-managed): search/pick/create repos & branches, clone private with your token, `gh`/`glab` signed in inside workers
- ✅ SSH keys: generate/import, attach per user, for commit signing + ssh; per-container worker identity tokens
- ✅ **Environments** — reusable settings: CPU/mem limits, network firewall (full/package-managers-only/custom allow-list/blocked), Docker-in-Docker (admin-gated), env vars, scripts, git credential policy (none for untrusted code)
- ✅ Apps per worker: Chromium w/ remote debugging, SOCKS5 proxy, VS Code tunnel, SSH server
- ✅ Users & roles: email/password/passkey login, admins/users, per-user worker isolation
- ✅ **MCP server** — drive Agentor over OAuth from Claude Code/Codex, revocable; also controllable from the Rex app or an AI agent
- ✅ Install: `curl … install.sh | bash` + `docker compose up -d` (Docker Engine 24+)

---

## 18. Ecosystem layer (managers/wrappers)

| Tool | Stars | License | Features |
|---|---|---|---|
| **affaan-m/ECC** | 324.2k | MIT | Agent-harness performance optimization: skills, instincts, memory, security, research-first workflows for Claude Code/Codex/OpenCode/Cursor |
| **NousResearch/hermes-agent** | 273.8k | NOASSERTION | "Agent that grows with you" — self-improving agent framework |
| **stablyai/orca** | 191.4k | MIT | Fleet of bots driven by existing subscriptions (Claude Code, Grok, Agy, Codex); desktop, mobile, remote runtimes |
| **farion1231/cc-switch** | 162.1k | MIT | Cross-platform desktop all-in-one switcher for Claude Code / Codex / OpenCode / DeepSeek harnesses (official site ccswitch.io) |
| **paperclipai/paperclip** | 122.6k | MIT | Open-source app to manage agents at work |
| **addyosmani/agent-skills** | 125.4k | — | Production-grade engineering skills packs for coding agents |
| **garrytan/gstack** | 144.6k | — | Review, QA, destructive-command guard, PRs-with-evidence for Claude Code & others |
| **Graphify-Labs/graphify** | 162.0k | — | Codebase → queryable knowledge graph skill (local deterministic AST parsing, no vector store) |

---

## Quick cross-tool feature matrix

| Feature | Codex | OpenCode | Pi | Gemini | OI | Aider | Qwen | Grok | xibe | Cline | Kilo | Goose | OpenH | Tabby |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| OS sandbox | ✅best | ➕Docker | ❌ | ✅ | ✅ | ❌ | ✅ | ➕opt | ✅best | ➕ | ✅ | ➕ | ✅Docker | n/a |
| Approval modes | ✅4 | ✅ | ❌ | ✅ | ✅ | git-only | ✅5 | ✅4 | ✅ | ✅granular | ✅ | ✅4 | ✅ | n/a |
| Subagents | ✅ | ✅3+custom | ➕ | ✅exp | ❌ | ❌ | ✅fork+teams | ✅8 | ✅ | ✅teams | ✅ | ✅ | ✅ | n/a |
| Plan mode | ✅ | ✅ | ➕ | ✅exp | via harness | `/ask`+architect | ✅ | ✅ | Smart Mode | ✅ | ✅ | — | ✅ | n/a |
| MCP client | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ | ✅+import | ✅+import | ✅+mkt | ✅+mkt | ✅70+ | ✅ | n/a |
| MCP server | ✅ | ❌ | ✅ | via ACP | ✅ | ❌ | — | ❌ | ✅ | ❌ | ✅ | ❌ | ❌ | n/a |
| ACP agent | ❌ | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ | ✅ | — | ✅ | ✅ | n/a |
| Skills | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | n/a |
| Plugins/hooks | ✅ | ✅hot-reload | ✅TS | ✅ | hooks | ❌ | ✅hooks | ✅ | ❌ | ✅SDK | ✅ | extensions | ✅ | n/a |
| Undo/checkpoints | ✅ | ✅/undo | ➕git | ✅ | ✅ | git commits | ✅ | snapshots | ✅fork | ✅shadow-git | ✅ | ❌ | ✅ | n/a |
| Headless/CI | ✅exec | ✅run | ✅JSON | ✅ | ✅exec | ✅ | ✅-p | ✅-p | ✅run | ✅--json | ✅ | ✅run | ✅ | API |
| Local models | ➕Ollama | ✅ | ✅native | ❌ | ✅ | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ | ✅native | ✅ | ✅core |
| Cron/schedule | ❌ | ❌ | ➕ | ❌ | ❌ | ❌ | ✅/loop | ✅/loop | ❌ | ✅cron | ✅ | ✅ | ✅ | n/a |
| Browser use | ❌ | ✅ | ➕ | ✅exp | ✅QA skill | ❌ | ✅ | web tools | web | ✅puppeteer | ✅ | Playwright | ✅ | n/a |
| Git worktrees | ❌ | ✅ | ❌ | ❌ | ❌ | n/a | ✅arena | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ | n/a |
| Multi-surface (IDE/desktop/mobile) | IDE+app | ✅all+mobile | term+ACP | IDE+ACP | term+ACP | term | ✅all+chat | TUI+app | term+ACP | ✅all | ✅all+Slack | desktop+CLI | web | IDE plugins |
| Chat/messaging channels | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅9+ | ❌ | ❌ | ✅5+ | ✅Slack | ❌ | ✅Slack | ❌ |

*Legend: ✅ built-in · ➕ extension/optional · ❌ absent · n/a not applicable*
