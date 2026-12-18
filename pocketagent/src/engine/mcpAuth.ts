// MCP OAuth — the Claude-connector-style flow for ANY custom MCP server.
//
// enter URL → probe → if the server demands auth:
//   1. discovery (RFC 9728 protected-resource → RFC 8414 AS metadata)
//   2. prefer Device Authorization Grant when the AS advertises one
//      (shows a code — no redirect needed)
//   3. else Dynamic Client Registration (no client id setup!) +        Authorization Code with PKCE, redirecting to altercodex://oauth/callback
//   4. exchange code → access_token attached as Authorization header
//
// No PATs, no client ids, no secrets entered by the user.

export const REDIRECT_URI = 'altercodex://oauth/callback';
export const CLIENT_NAME = 'alter Codex';

// ---------- SHA-256 (pure TS — the engine must run in Node tests + Hermes) ----------

const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(x: number, n: number): number {
  return ((x >>> n) | (x << (32 - n))) >>> 0;
}

function utf8Bytes(s: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const c2 = s.charCodeAt(++i);
      const cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
      out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    } else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

/** SHA-256 → raw bytes. */
export function sha256Bytes(msg: string): number[] {
  const bytes = utf8Bytes(msg);
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  bytes.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255, (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);

  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Array(64);
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = ((bytes[off + i * 4] << 24) | (bytes[off + i * 4 + 1] << 16) | (bytes[off + i * 4 + 2] << 8) | bytes[off + i * 4 + 3]) | 0;
    }
    for (let i = 16; i < 64; i++) {
      const s0 = (rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)) >>> 0;
      const s1 = (rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)) >>> 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let i = 0; i < 64; i++) {
      const S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const t1 = (h + S1 + ch + K[i] + w[i]) | 0;
      const S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const t2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  return H.flatMap((x) => [(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255]);
}

export function sha256Hex(msg: string): string {
  return sha256Bytes(msg)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function base64Url(bytes: number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    out += B64[b0 >> 2];
    out += B64[((b0 & 3) << 4) | ((b1 ?? 0) >> 4)];
    if (b1 === undefined) break;
    out += B64[((b1 & 15) << 2) | ((b2 ?? 0) >> 6)];
    if (b2 === undefined) break;
    out += B64[b2 & 63];
  }
  return out;
}

export function randomString(bytes = 32): string {
  const arr: number[] = [];
  const g: any = globalThis as any;
  if (g.crypto?.getRandomValues) {
    const a = new Uint8Array(bytes);
    g.crypto.getRandomValues(a);
    for (const b of a) arr.push(b);
  } else {
    for (let i = 0; i < bytes; i++) arr.push(Math.floor(Math.random() * 256));
  }
  return base64Url(arr);
}

export function pkcePair(verbatimVerifier?: string): { verifier: string; challenge: string } {
  const verifier = verbatimVerifier ?? randomString(48);
  return { verifier, challenge: base64Url(sha256Bytes(verifier)) };
}

// ---------- metadata discovery ----------

export interface AsMetadata {
  issuer?: string;
  authorization_endpoint?: string;
  token_endpoint?: string;
  device_authorization_endpoint?: string;
  registration_endpoint?: string;
  scopes_supported?: string[];
}

async function getJson(url: string): Promise<any | null> {
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/** Parse `WWW-Authenticate: Bearer resource_metadata="…"` for the resource URL. */
export function parseWwwAuthenticate(header: string | null | undefined): { resourceMetadata?: string } {
  if (!header) return {};
  const m = /resource_metadata="([^"]+)"/.exec(header);
  return m ? { resourceMetadata: m[1] } : {};
}

/**
 * serverUrl + optional401 challenge → AS metadata.
 * Follows RFC 9728 (protected resource) → RFC 8414 (AS metadata), with
 * openid-configuration fallback.
 */
export async function discoverAuth(serverUrl: string, wwwAuth?: string | null): Promise<{ ok: boolean; meta?: AsMetadata; error?: string }> {
  let resourceMetaUrl = parseWwwAuthenticate(wwwAuth).resourceMetadata;
  const u = new URL(serverUrl);
  const origin = u.origin;
  const path = u.pathname.replace(/\/$/, '');

  if (!resourceMetaUrl) {
    // path-aware protected-resource lookup, then origin root
    const candidates = [
      `${origin}/.well-known/oauth-protected-resource${path}`,
      `${origin}/.well-known/oauth-protected-resource`,
    ];
    for (const c of candidates) {
      const j = await getJson(c);
      if (j && (j.authorization_servers || j.resource)) {
        resourceMetaUrl = c;
        break;
      }
    }
  }

  let issuer: string | undefined;
  if (resourceMetaUrl) {
    const res = await getJson(resourceMetaUrl);
    issuer = res?.authorization_servers?.[0];
  }

  if (!issuer) {
    // some servers skip protected-resource metadata entirely
    issuer = origin;
  }

  const iu = new URL(issuer);
  const ipath = iu.pathname.replace(/\/$/, '');
  const asCandidates = [
    `${iu.origin}/.well-known/oauth-authorization-server${ipath}`,
    `${iu.origin}/.well-known/oauth-authorization-server`,
    `${iu.origin}/.well-known/openid-configuration${ipath}`,
    `${iu.origin}/.well-known/openid-configuration`,
  ];
  for (const c of asCandidates) {
    const j = await getJson(c);
    if (j && (j.authorization_endpoint || j.token_endpoint)) {
      return { ok: true, meta: { ...j, issuer: j.issuer ?? issuer } };
    }
  }
  return { ok: false, error: 'No OAuth metadata found on this server (no sign-in possible).' };
}

// ---------- dynamic client registration ----------

export interface RegResult {
  ok: boolean;
  clientId?: string;
  error?: string;
  status?: number;
  code?: string;
}

async function postRegistration(endpoint: string, body: Record<string, unknown>): Promise<RegResult> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => null);
  if (!res.ok || !j?.client_id) {
    return {
      ok: false,
      status: res.status,
      code: j?.error,
      error: j?.error_description ?? j?.error ?? `Registration failed (HTTP ${res.status}).`,
    };
  }
  return { ok: true, clientId: j.client_id };
}

export async function registerClient(meta: AsMetadata, scopes?: string): Promise<RegResult> {
  if (!meta.registration_endpoint) return { ok: false, error: 'Server requires sign-in but offers no automatic registration.' };
  try {
    // full body first (application_type: native — required by the MCP spec for mobile clients)
    let r = await postRegistration(meta.registration_endpoint, {
      client_name: CLIENT_NAME,
      redirect_uris: [REDIRECT_URI],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      application_type: 'native',
      ...(scopes ? { scope: scopes } : {}),
    });
    if (r.ok) return r;
    // some servers reject extra metadata — retry with the minimal RFC 7591 set
    r = await postRegistration(meta.registration_endpoint, {
      client_name: CLIENT_NAME,
      redirect_uris: [REDIRECT_URI],
      token_endpoint_auth_method: 'none',
      application_type: 'native',
    });
    return r;
  } catch (e: any) {
    return { ok: false, error: e?.message ?? String(e) };
  }
}

// ---------- authorization code + PKCE ----------

export function buildAuthorizeUrl(
  meta: AsMetadata,
  clientId: string,
  challenge: string,
  state: string,
  opts?: { scope?: string; resource?: string },
): string {
  const url = new URL(meta.authorization_endpoint!);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', REDIRECT_URI);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', state);
  if (opts?.scope) url.searchParams.set('scope', opts.scope);
  // RFC 8707 resource indicator — required by the MCP authorization spec
  if (opts?.resource) url.searchParams.set('resource', opts.resource);
  return url.toString();
}

export async function exchangeCode(
  meta: AsMetadata,
  clientId: string,
  code: string,
  verifier: string,
  resource?: string,
): Promise<{ ok: boolean; token?: string; refreshToken?: string; expiresIn?: number; error?: string }> {
  try {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
      client_id: clientId,
      code_verifier: verifier,
    });
    if (resource) body.set('resource', resource);
    const res = await fetch(meta.token_endpoint!, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: body.toString(),
    });
    const j = await res.json().catch(() => null);
    if (!res.ok || !j?.access_token) {
      return { ok: false, error: j?.error_description ?? j?.error ?? `Token exchange failed (HTTP ${res.status}).` };
    }
    return { ok: true, token: j.access_token, refreshToken: j.refresh_token, expiresIn: j.expires_in };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? String(e) };
  }
}

export async function refreshTokenCall(
  meta: AsMetadata,
  clientId: string,
  refreshToken: string,
): Promise<{ ok: boolean; token?: string; refreshToken?: string; expiresIn?: number; error?: string }> {
  try {
    const res = await fetch(meta.token_endpoint!, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: clientId,
      }).toString(),
    });
    const j = await res.json().catch(() => null);
    if (!res.ok || !j?.access_token) return { ok: false, error: j?.error ?? `HTTP ${res.status}` };
    return { ok: true, token: j.access_token, expiresIn: j.expires_in };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? String(e) };
  }
}

// ---------- device authorization grant (RFC 8628) ----------

export interface DeviceSession {
  device_code: string;
  user_code: string;
  verification_uri: string;
  interval: number;
  expiresAt: number;
  clientId: string;
}

export async function deviceStart(meta: AsMetadata, clientId: string, scopes?: string): Promise<{ ok: boolean; data?: DeviceSession; error?: string }> {
  if (!meta.device_authorization_endpoint) return { ok: false, error: 'Sign-in endpoint missing on server.' };
  try {
    const res = await fetch(meta.device_authorization_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({ client_id: clientId, ...(scopes ? { scope: scopes } : {}) }).toString(),
    });
    const j = await res.json().catch(() => null);
    if (!res.ok || !j?.device_code) return { ok: false, error: j?.error_description ?? j?.error ?? `HTTP ${res.status}` };
    return {
      ok: true,
      data: {
        device_code: j.device_code,
        user_code: j.user_code,
        verification_uri: j.verification_uri ?? j.verification_uri_complete ?? 'https://example.com/device',
        interval: Math.max(3, Number(j.interval ?? 5)),
        expiresAt: Date.now() + Number(j.expires_in ?? 900) * 1000,
        clientId,
      },
    };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? String(e) };
  }
}

export type DevicePoll =
  | { status: 'pending' }
  | { status: 'slow_down'; interval: number }
  | { status: 'ok'; token: string; refreshToken?: string; expiresIn?: number }
  | { status: 'error'; error: string };

export async function devicePoll(meta: AsMetadata, session: DeviceSession): Promise<DevicePoll> {
  try {
    const res = await fetch(meta.token_endpoint!, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        device_code: session.device_code,
        client_id: session.clientId,
      }).toString(),
    });
    const j = await res.json().catch(() => null);
    if (j?.access_token) return { status: 'ok', token: j.access_token, refreshToken: j.refresh_token, expiresIn: j.expires_in };
    const err = j?.error;
    if (err === 'authorization_pending') return { status: 'pending' };
    if (err === 'slow_down') return { status: 'slow_down', interval: Math.max(3, Number(j.interval ?? session.interval + 5)) };
    if (err === 'expired_token') return { status: 'error', error: 'The code expired — start sign-in again.' };
    if (err === 'access_denied') return { status: 'error', error: 'Sign-in was denied.' };
    return { status: 'error', error: j?.error_description ?? err ?? `HTTP ${res.status}` };
  } catch (e: any) {
    return { status: 'error', error: e?.message ?? String(e) };
  }
}
