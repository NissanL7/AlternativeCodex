# Deep Research: Open-Source GitHub Alternatives to OpenAI Codex

*Compiled 2026-12-17. Star counts, licenses, and activity pulled live from the GitHub API at compile time; qualitative claims sourced from the citations inline.*

---

## 0. First, what you're actually replacing

"Codex" is three different products under one brand, and the alternatives differ accordingly:

| Codex surface | Open source? | What an alternative must match |
|---|---|---|
| **Codex CLI** (terminal agent, Rust) | ✅ Apache-2.0, `openai/codex`, **138.9k★** | Local terminal agent with sandbox, approvals, MCP, AGENTS.md |
| **Codex Web / cloud** (clone repo → sandbox → PR) | ❌ proprietary | Autonomous issue-to-PR agents, often self-hosted |
| **Codex desktop / IDE extension** | ❌ proprietary | Editor and desktop surfaces |

So "open-source Codex alternative" splits into three hunts: **(A) terminal harnesses**, **(B) autonomous/cloud agents**, **(C) the ecosystem layer** (managers, skills, switchers that wrap Codex itself).

Worth stating up front: **Codex CLI itself is already open source (Apache-2.0, 138.9k★, Rust)**. If openness alone is your requirement, you may not need to switch [taku.ai]. The reasons people actually switch are: model/provider lock-in, plan limits, sandbox preference, and the cloud agent being closed.

---

## 1. The honest weaknesses of Codex (why people leave)

1. **Provider lock-in is real despite the open license.** Since v0.146.0, `wire_api = "chat"` was removed — the config's `WireApi` enum has exactly one variant, `Responses`, and old values are a *hard startup error*. You can add a `[model_providers]` block, but only gateways speaking OpenAI's **Responses API** work. Live testing showed Claude, DeepSeek, Grok and GLM all failing through Codex via a gateway while the same key worked fine in OpenCode on standard chat/completions [ofox.ai].
2. **Plan limits.** Codex on ChatGPT shares one allowance with the rest of ChatGPT; Plus/Business have rolling five-hour and weekly caps; overage = credits or waiting [contenox.com, taku.ai].
3. **Cloud agent is closed** and sends repository content to OpenAI infrastructure — a governance problem for IP-sensitive codebases [tekai.dev].
4. **Security track record.** BeyondTrust disclosed a critical command-injection in task creation (branch-name Unicode smuggling → GitHub token theft across web/CLI/SDK/IDE); hotfixed within a week, hardened further by early 2026. Also: network egress is *not* blocked inside the sandbox by default — use `--no-network` for sensitive work [techbytes.app].
5. **Enterprise controls thin**: no centralized policy, no audit logging across developer instances [tekai.dev].
6. **Context window**: 192K nominal, community reports of auto-compression not triggering in practice [tekai.dev].

Codex's genuine strengths to beat: **best-in-class OS sandbox** (Seatbelt on macOS, Landlock+seccomp/bubblewrap on Linux, native Windows sandbox), native Windows support, ChatGPT sign-in, and a top benchmark row (58.18% on Terminal-Bench 4.0 with GPT-6) [tekai.dev, contenox.com].

---

## 2. Tier 1 — Direct terminal-harness replacements (the "Codex CLI for people" list)

Live GitHub API data, 2026-12-17:

| Project | Stars | License | Lang | Last push | Release | Shape |
|---|---|---|---|---|---|---|
| **anomalyco/opencode** (OpenCode) | **233.8k** | MIT | Rust | today | v2.6.1 (today) | TUI + desktop + IDE + mobile + SDK |
| **earendil-works/pi** (Pi) | **127.5k** | MIT | TypeScript | today | — | Minimal terminal harness, extensible |
| **google-gemini/gemini-cli** | 110.0k | Apache-2.0 | TypeScript | today | — | Google's terminal agent (free tier moved to Antigravity CLI, Jun 2026) |
| **openai/codex** (the baseline) | 138.9k | Apache-2.0 | Rust | today | — | OpenAI's own CLI |
| **openinterpreter/openinterpreter** | 69.1k | Apache-2.0 | Rust | Dec 14 | — | Codex CLI fork + "harness emulation" |
| **Aider-AI/aider** | 50.5k | Apache-2.0 | Python | May 2026 | v0.86.2 (Feb 2026) | Git-native pair programmer |
| **QwenLM/qwen-code** | 31.4k | Apache-2.0 | TypeScript | today | v0.29.5 (Dec 6) | Gemini CLI fork tuned for Qwen |
| **xai-org/grok-build** | 28.3k | Apache-2.0 | Rust | Sep 29 | — | xAI's terminal agent, Codex code ported in |
| **xibe-ai/xibe** | 0.6k | MIT | — | — | — | Native binary, imports Codex sessions/config |

### 2.1 OpenCode — the strongest overall Codex alternative
- **MIT, 233.8k★ — more stars than Codex itself.** Maintained by Anomaly; releases are extremely fresh (v2.6.1 shipped today).
- **200+ providers** via Models.dev (75+ documented), local models via Ollama/LM Studio/llama.cpp, free models with no account, and **ChatGPT Plus/Pro or GitHub Copilot sign-in** so you keep a subscription you already pay for [openalternative.co, openai alternatives].
- Surfaces: terminal TUI (primary), desktop app (beta), VS Code/JetBrains/Neovim/Zed/Emacs extensions, mobile apps, TypeScript SDK.
- Two built-in agents (`build` full-access, `plan` read-only) switchable with Tab; multi-session on one project; plugins, MCP, custom agents, skills (`SKILL.md`), `/undo` [opencode.ai].
- Reads `AGENTS.md` and `~/.agents/skills` — the same folders Codex uses, so migration of rules/skills is copy-paste [atomicagent.io].
- **Caveats:** Claude Pro/Max subscription logins were removed in Mar 2026 after Anthropic legal requests (API keys still fine) [openalternative.co]. With a ChatGPT sign-in, context caps to Codex's defaults and usage hits the same plan limits. Sandbox is "basic" compared to Codex's OS-level enforcement; Docker sandbox is the recommended isolation. Model-agnostic means *you* own the model-quality decision [ofox.ai].

### 2.2 Pi — the minimal, fast-growing harness
- **MIT, 127.5k★**, TypeScript, active daily. Deliberately minimal: no subagents or plan mode out of the box — you add them via extensions, skills, prompt templates, or ask Pi to build the feature itself [ml.ai].
- Runs interactively, print/JSON mode for scripts, RPC, or embedded via SDK. `/login` for subscriptions/API keys; manages a **llama.cpp router directly** via `/llama`, plus Ollama/LM Studio/vLLM [openalternative.co].

### 2.3 Gemini CLI
- Apache-2.0, 110k★. 1M-token context is its headline. **But**: free individual access and AI Pro/Ultra sign-in *moved to Antigravity CLI on Jun 18, 2026* — the repo is open, the free tier moved [atomicagent.io]. Best considered if you're in Google's model ecosystem.

### 2.4 Open Interpreter — the "harness emulation" wild card
- Apache-2.0, 69.1k★, **current version is a fork of OpenAI's Codex CLI** (rewritten in Rust).
- Killer feature: `/harness` switches between agent harnesses modeled on Claude Code, Kimi Code, Qwen Code, SWE-agent etc., so each model runs inside the loop it performs best in. Any OpenAI-compatible endpoint works via `/model`.
- Speaks the **Codex exec protocol** and runs as an ACP agent → tools built on the Codex SDK can swap it in. Keeps data in shared formats (AGENTS.md, `.agents/skills`, MCP) [openalternative.co].

### 2.5 Aider — the git-native veteran
- Apache-2.0, 50.5k★. Every AI edit is an automatic, atomic, revertible commit with a generated message; repo map; connects to almost any LLM including local [aider].
- **Honest caveat**: last push May 2026, latest release Feb 2026 — development has slowed markedly vs. venture-backed tools [taku.ai]. Choose it for stability and git discipline, not momentum.

### 2.6 Qwen Code
- Apache-2.0, 31.4k★, fork of Gemini CLI, speaks OpenAI/Anthropic/Gemini/Qwen APIs + Ollama/vLLM with runtime provider switching; desktop app, experimental web UI, VS Code/Zed/JetBrains, headless `qwen -p` for CI [ml.ai]. Best if you run open-weight Qwen models.

### 2.7 Grok Build
- Apache-2.0, 28.3k★, Rust TUI, includes code ported from Codex. Grok models by default; headless CI mode; ACP in editors [openalternative.co].

### 2.8 xibe — the drop-in Codex replacement
- MIT, small but purpose-built: 25 MB static binary, 47 ms startup, sandboxed by default, one-command SSH air-gap.
- **Reads your `~/.codex/` history, AGENTS.md and MCP config** (`xibe mcp import --from codex`), and lists your Codex sessions in its thread list — switch harness without losing history. Signs in with ChatGPT, Claude, Copilot or Kimi plans, any API key, or Ollama [xibe.ai].

---

## 3. Tier 2 — IDE, desktop & general-purpose agents

| Project | Stars | License | Notes |
|---|---|---|---|
| **cline/cline** | 72.2k | Apache-2.0 | Most-installed open-source VS Code agent. Plan/Act modes, per-step approvals, checkpoints, `.clinerules`, headless CLI 2.0 (JSON output for CI), JetBrains plugin, desktop app, SDK. Enterprise: on-prem/air-gapped, SSO, RBAC [cline, openhands.dev] |
| **Kilo-Org/kilocode** | 28.3k | MIT | Fork of Roo Code (itself a Cline fork); Code/Architect/Debug/Ask/Custom modes, 500+ models at provider pricing, VS Code + JetBrains + CLI + Slack. Owned by Anaconda [kilo, contenox] |
| **RooCodeInc/Roo-Code** | 24.2k | Apache-2.0 | The parent of Kilo — **last push May 2026**, effectively in maintenance |
| **aaif-goose/goose** (Linux Foundation) | 57.8k | Apache-2.0 | Rust desktop app + CLI + API; local-first (no hosted option); 25+ providers; **70+ MCP extensions**, subagents (10 parallel), Recipes (portable YAML workflows), ACP server — can reuse Claude Code/Codex subscriptions inside Goose. Moved to the Agentic AI Foundation at the Linux Foundation, Apr 2026 — the neutral-governance pick [goose] |
| **OpenHands/OpenHands** (fmr. OpenDevin) | 95.8k | MIT | See Tier 3 — it's both |
| **TabbyML/tabby** | 33.9k | (source-available) | Self-hosted *completion server* + agentic layer; air-gapped regulated environments. Different category from autonomous agents [openhands.dev] |

---

## 4. Tier 3 — Replacing Codex *Web* / the cloud agent

This is where the real gap is, because Codex's cloud side is closed.

| Project | Stars | License | What it is |
|---|---|---|---|
| **OpenHands Agent Canvas** | 95.8k | MIT (core) | Self-hosted "developer control center": runs the OpenHands agent in Docker/VM/cloud sandboxes **and drives Claude Code, Codex, Gemini CLI, Pi, OpenCode or any ACP agent**. Automations on Slack/GitHub/Linear webhooks or schedules. Doesn't replace Codex so much as *orchestrate* it [rework.com]. Local UI or Docker; Ollama needs `OLLAMA_CONTEXT_LENGTH` ≥ 22k (32,768 recommended) [aq.dev] |
| **Roomote** (`roocodeinc/roomote`) | — | Apache-2.0 (source-available terms) | Self-hosted agent that assigns work from Slack/issue tracker/GitHub/web → investigates → opens reviewable PRs on *your* infra. Self-review loops with live preview URLs, parallel tasks, model-agnostic (uses OpenCode as harness), integrates Jira/Linear/Sentry/Supabase/Vercel/Figma/Notion [openalternative.co/roomote] |
| **lonetis/agentor** | — | — | Self-hosted alternative to "Codex in the Cloud": spawns isolated Docker workers, each with live tmux terminal, code-server VS Code, virtual desktop, port/domain mapping, GitHub/GitLab integration, managed via web dashboard or MCP. Pre-installs Claude Code, Codex, Antigravity per worker [github.com/lonetis/agentor] |
| **stablyai/orca** | 191.4k | MIT | Fleet of bots driven by your *existing subscriptions* (Claude Code, Grok, Codex…) on desktop/mobile/remote runtimes |
| **Coder Agents** (commercial) | — | — | GA Sep 2026: control plane + orchestration + execution entirely in your VPC/on-prem/air-gapped, any model endpoint [aq.dev] |

---

## 5. Tier 4 — The ecosystem layer (huge, and easy to miss)

Surprisingly, the most-starred repos in the "Codex" topic aren't harnesses at all — they're tooling *around* multiple agents:

| Project | Stars | License | What it does |
|---|---|---|---|
| **affaan-m/ECC** | 324.2k | MIT | Agent-harness performance optimization: skills, instincts, memory, security for Claude Code, Codex, OpenCode, Cursor |
| **NousResearch/hermes-agent** | 273.8k | (NOASSERTION) | "The agent that grows with you" |
| **stablyai/orca** | 191.4k | MIT | Multi-agent fleet over your subscriptions |
| **farion1231/cc-switch** | 162.1k | MIT | Cross-platform desktop switcher for Claude Code / Codex / OpenCode / DeepSeek harnesses |
| **paperclipai/paperclip** | 122.6k | MIT | Open-source app for managing agents at work |
| **addyosmani/agent-skills**, **garrytan/gstack**, **Graphify-Labs/graphify** | 125–162k | various | Skills/QA/knowledge-graph packs that plug into Codex-compatible harnesses |

The pattern: **AGENTS.md, `.agents/skills`, MCP and ACP are winning as portable standards**, so the ecosystem increasingly treats any harness (Codex, Claude Code, OpenCode) as swappable. That's the deepest reason a switch is low-risk now.

---

## 6. Head-to-head: what actually differs

| Dimension | Codex CLI | OpenCode | Cline | Goose | OpenHands | Aider |
|---|---|---|---|---|---|---|
| License | Apache-2.0 | MIT | Apache-2.0 | Apache-2.0 (LF) | MIT | Apache-2.0 |
| Sandbox | **OS-level (best)** | Docker recommended | Approvals/checkpoints | Local-first | Docker/VM | Git as safety net |
| Providers | Responses-API only (narrowing) | **200+** | 30+ | 25+ | any | almost any |
| Free/local start | ChatGPT plan | **free models, no account** | BYOK | BYOK | BYOK | BYOK |
| Cloud/PR agent | ✅ (closed) | via third parties | Cline cloud | ❌ | ✅ self-hosted | via CI |
| Windows | **native + sandbox** | native desktop/CLI | native | native | Docker | Python |
| Benchmark rows | ✅ TB 4.0: 58.18% | ❌ no submissions | ❌ | ❌ | ❌ | ❌ |

*Terminal-Bench 4.0 top rows (Nov 2026): Claude Code/Opus 5.5 64.85% > Codex/GPT-6 58.18% > Grok Build/Grok 4.7 37.58%. No open-source harness has a submitted row — treat marketing claims accordingly* [contenox.com].

---

## 7. Recommendations by profile

1. **Want Codex without OpenAI lock-in →** **OpenCode** (MIT, biggest community, ChatGPT/Copilot sign-in kept, fresh releases daily).
2. **Already deep in `~/.codex/` (history, MCP, AGENTS.md) →** **xibe** (imports all of it) or **Open Interpreter** (Codex fork with harness emulation).
3. **Minimal + hackable + local models →** **Pi** (MIT, 127k★, build your own features).
4. **VS Code / approvals-per-step / enterprise governance →** **Cline** (Apache-2.0, air-gapped enterprise, headless CI).
5. **Neutral governance & deep MCP →** **Goose** (Linux Foundation, Recipes, subagents).
6. **Replacing Codex Web with self-hosted issue→PR →** **OpenHands Agent Canvas** (orchestrates Codex too), **Roomote**, or **Agentor** for sandboxed worker fleets.
7. **Git-discipline purist, slower pace OK →** **Aider**.
8. **Fully offline / air-gapped →** OpenCode or Cline + Ollama (set context ≥16–32k), or **Tabby** for completion.

---

## Sources

- GitHub API (live, 2026-12-17): star/license/push data for all repos in the tables above
- [openai/codex](https://github.com/openai/codex) — official repo, Apache-2.0
- [Open Source AI Coding Agents in 2026: The 12 Worth Using](https://openalternative.co/blog/best-open-source-ai-coding-agents)
- [Top 7 Self-Hosted and Open-Source AI Coding Agents in 2026](https://www.openhands.dev/blog/open-source-ai-coding-agents)
- [OpenCode vs Codex CLI Compared (2026)](https://ofox.ai/blog/opencode-vs-codex-cli-terminal-coding-agent-2026/)
- [Codex alternative: open-source and other options in 2026](https://contenox.com/compare/codex-alternative/)
- [OpenAI Codex Alternatives: Pick the Part You're Replacing](https://taku.ai/blog/openai-codex-alternatives)
- [Codex CLI: Architecture and Practical Assessment](https://tekai.dev/references/2026-04-11-codex-cli-review) / [Review](https://tekai.dev/catalog/codex-cli)
- [Is OpenAI Codex Safe to Use? Security Risks](https://techbytes.app/posts/is-openai-codex-safe-use-security-risks-sandbox-modes/)
- [Self-Hosted AI Coding Agents: Every Option Compared](https://aq.dev/guides/self-hosted-ai-coding-agents/)
- [Codex Alternatives (2026): Free, Local, No ChatGPT Plan](https://atomicagent.io/compare/codex-alternatives/)
- [Roomote](https://openalternative.co/roomote) · [agentor](https://github.com/lonetis/agentor) · [xibe](https://xibe.ai/alternatives/codex-cli-alternative/) · [opencode.ai](https://opencode.ai/)
