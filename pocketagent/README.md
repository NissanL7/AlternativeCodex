# alter Codex

Standalone mobile agent on **OpenRouter** — liquid-glass UI, zero emoji (Ionicons),
4 permission modes, file workspace with checkpoints, skills, subagents, compaction,
and an MCP client (streamable HTTP).

## Run the app (web preview)

```bash
npm install
npx expo start --web --port 8081
```

## Build the Android APK

The native `android/` project is committed (`com.pocketagent.app`, v2.0.0,
release signed with the debug keystore — fine for sideloading).

**Option A — GitHub Actions (recommended):**
push to `arena/be259a20-alternativecodex` (or *Actions → Android APK → Run workflow*).
The `Android APK` workflow builds `assembleRelease` and uploads
`alter-Codex-Android` artifact containing `alter Codex.apk`.
> Requires GitHub *Billing & plans* to be healthy on the account (private-repo
> Actions minutes).

**Option B — locally (needs JDK 17 + Android SDK):**

```bash
cd pocketagent/android
./gradlew assembleRelease
# output: app/build/outputs/apk/release/app-release.apk (rename as you like)
```

**Option C — dev build on a device:**

```bash
cd pocketagent
npm install
npx expo run:android
```

## Tests

```bash
npx tsc --noEmit          # type check
npx tsx scripts/smoke.ts  # engine + MCP smoke suite (61 assertions)
```

## First run

1. Settings → paste OpenRouter key (`https://openrouter.ai/keys`)
2. Pick a model (tool-capable models are grouped first)
3. Tap **+** and ask the agent to build something
