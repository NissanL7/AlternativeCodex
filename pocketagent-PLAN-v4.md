# alter Codex — v4 plan: Claude-style MCP sign-in + session storage

Branch: `arena/be259a20-alternativecodex` · follows v3 (`ab745f0`)

## Why

Field feedback on v3:

1. **GitHub MCP sign-in failed on device** ("Not Found") and — more importantly —
   the user rejected the model behind it: entering a client id (any kind of setup
   secret) is not how Claude custom connectors work.
2. **Sessions** should read like the reference: title, storage path, time, status,
   one primary action at the bottom.
3. **Every session needs its own storage**, and the files in it must be
   viewable/editable and downloadable.

## 1. GitHub MCP removed

- `src/engine/oauth.ts` (GitHub device flow only) — **deleted**.
- Settings: GitHub preset chip, "Sign in with GitHub" card, client-id input and
  `githubClientId` setting — **removed**.
- Smoke suite that tested the GitHub flow — replaced (see §4).

## 2. MCP = custom URL + automatic sign-in (Claude custom-connector style)

New `src/engine/mcpAuth.ts` (pure TS — Hermes-safe, no Node crypto):

| Piece | Spec | Behavior |
| --- | --- | --- |
| `sha256Bytes/sha256Hex` | FIPS 180-4 | pure-TS SHA-256 (verified against RFC vectors) |
| `parseWwwAuthenticate` / `discoverAuth` | RFC 9728 + RFC 8414 | on 401, read `WWW-Authenticate: resource_metadata` → protected-resource doc → AS metadata (openid-configuration fallback) |
| `registerClient` | RFC 7591 DCR | registers a **public** client (`token_endpoint_auth_method: none`, `redirect_uris: [altercodex://oauth/callback]`) — the user never types a client id/secret |
| `buildAuthorizeUrl` / `exchangeCode` | RFC 7636 PKCE (S256) | browser flow; returns via deep link `altercodex://oauth/callback` |
| `deviceStart` / `devicePoll` | RFC 8628 device flow | **preferred**: shows a code on screen, user approves in any browser — no redirect at all |
| `refreshTokenCall` | RFC 6749 | silent refresh when a stored refresh token exists |

**Flow in Settings.testMcp** (runs on Add / Test / preset):

```
connect → mcpInitialize
  ├─ ok → list tools (unchanged)
  └─ 401/403 → stored refresh token? → silent refresh → retry
              → else signInFlow:
                   discoverAuth(url, www-auth)
                   → registerClient (DCR, automatic)
                   → device endpoint? → show code + "Open browser" → poll → attach Bearer
                   → else authorize+PKCE → open browser → Linking callback → exchange → attach
                   → neither → explain + keep manual header as fallback
```

Attached material lives on `McpServerConfig` (`auth: Bearer …`, `refreshToken`,
`tokenEndpoint`, `clientId`, `expiresAt`) and is used for `tools/list` /
`tools/call` as before.

Android: `AndroidManifest.xml` gains the `altercodex://oauth` intent-filter on
MainActivity (PKCE return). `Linking.addEventListener('url')` +
`getInitialURL()` wired in Settings (covers warm and cold starts).

Manual `Authorization` header stays as an advanced fallback for servers that
offer no OAuth metadata — it is no longer required for the normal path.

## 3. Sessions: reference layout + separate storage

### Storage model

- Each **new session creates its own workspace project**
  (`runner.createSession` → `workspaceStore.createProject`) — files, snapshots
  and history are private to that session ("separate storage like the agent").
- First user message renames the project to the session title
  (`renameProject`), so the storage path follows the conversation.
- **Fork clones the project** (deep copy of `ws`) — forked session starts with
  the same files but diverges immediately.
- Deleting a session removes its project **iff no other session references it**
  (`p-default` is never deleted).

### UI (reference image)

- Card: title (top-left) · `timeAgo` (top-right) · `~/p/<project name>` path row
  with folder icon · bottom row: model + tokens + cost (left) and mode status tag
  (right) · dots menu.
- Header: kicker + "Sessions" only (the old `+` moved to the action bar).
- Floating action bar above the tab capsule: **New Session** (primary pill) +
  **Sort** toggle (Time ⇄ Name).
- Card menu: Open · **Storage** · Fork · Delete (delete warns that storage goes too).

### Session storage screen (modal)

- Lists every file in the session's project (sorted, monospace).
- Tap a file → full-screen editor (multiline, monospace) → **Save** writes back
  through `Workspace.write` (undo history kept) · **Download** saves it via SAF.
- **Download all (N files as JSON)** exports the whole session storage through
  the Android Storage Access Framework (folder picker, no permissions prompt
  beyond the picker).

## 4. Verification

| Gate | Result |
| --- | --- |
| `npx tsc --noEmit` | clean |
| `npx tsx scripts/smoke.ts` | **104 / 104** |
| Metro bundle (android + web) | HTTP 200 (5.5 MB dev android, 3.18 MB web) |

New/changed smoke suites:

- **[12] MCP OAuth** — SHA-256 vectors (`''`, `'abc'`), RFC 7636 appendix B PKCE
  vector, discovery chain (RFC 9728 → RFC 8414), DCR public-client assertions
  (auth method `none`, redirect `altercodex://oauth/callback`), device flow
  start + poll (`authorization_pending` → token), authorize URL contents,
  code exchange (grant + verifier).
- **[13] Per-session storage** — session owns a private project; two sessions
  don't see each other's files; fork clones files; deleting a session removes
  its orphaned project while the fork's clone survives.

Bundle markers confirmed: `altercodex://oauth/callback`,
`oauth-protected-resource`, `device_authorization_endpoint`,
`authorization_pending`, `SESSION STORAGE` present;
`github.com/login/device` / `Sign in with GitHub` **absent**.

## 5. Out of scope (next)

- OAuth token refresh proactively before `expiresAt` (fields are stored; the
  401 path already refreshes once).
- Storage screen inside the Chat menu (reachable from Sessions card menu now).
- Server-side token revocation / sign-out button.

## 6. Field fixes (after first v4 build)

Reported from device: (a) no sign-in window for `https://mcp.dropbox.com/mcp`,
(b) session-storage downloads did nothing.

### (a) Sign-in window — Dropbox case

Discovery worked; the failure was one layer deeper. Dropbox publishes
`registration_endpoint` (www.dropbox.com) but **enforces an allowlist**:
dynamic registration returns `403 registration_not_supported` unless the
client is Claude Code / Claude Web / ChatGPT Codex / ChatGPT Web / Cursor
(Dropbox Help, "connect Dropbox MCP server"). Our DCR got refused, so no
`client_id` existed, so the browser flow could not start — the old fallback
message ("no registration/device flow") was wrong and the status stayed
stuck on "connecting…".

Fixes:

1. DCR now sends `application_type: native` (MCP spec) and retries with the
   minimal RFC 7591 body before giving up; the real error (status + code)
   is surfaced instead of a generic message.
2. `mcpStatus` leaves "connecting…" the moment sign-in starts
   (`sign-in required…`), so the button returns to "Test".
3. **RFC 8707 `resource` indicator** added to the authorize URL and token
   exchange (required by the MCP authorization spec — some servers reject
   requests without it).
4. When the server refuses automatic registration but has an authorization
   endpoint, the card now explains exactly why and offers a one-time
   **public client id** input ("Open sign-in window") — for Dropbox that is
   the app key from dropbox.com/developers (public, not a secret; PKCE means
   no app secret is ever entered). It is stored on the server config
   (`oauthClientId`) and every later connect reuses it — the browser window
   opens and the user just signs in with their account.
5. Order of attempts: stored client id → DCR (zero entry) → device flow →
   PKCE browser → one-time client-id prompt.

Servers with open DCR (Context7 and most hosted MCPs) keep the fully
zero-entry flow.

### (b) Downloads

- Every outcome is now announced with an `Alert` (saved / denied / error) —
  nothing happens silently anymore.
- Direct folder save (SAF) is kept, but any failure or denial falls back to
  **write-to-cache + system share sheet** (`expo-sharing`, added as a
  dependency) where the user picks Download / Save to Files / Drive — this
  path works even when the folder picker is refused.
- "Download all" uses the same two-step path.

Verification: tsc clean, smoke **107/107**, android+web bundles HTTP 200
with the new markers (`Open sign-in window`, `registration_not_supported`,
`Share sheet opened`, `application_type`, `expo-sharing`).
