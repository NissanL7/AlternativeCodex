// GitHub OAuth — device authorization grant (RFC 8628).
//
// Why device flow: GitHub has no dynamic client registration for its
// authorization server (github/github-mcp-server#1404) and no redirect URI
// registration for device codes — so a mobile app signs in the Claude-like
// way: show a short code, open github.com/login/device, poll for the token.
// The only thing configured once is a public OAuth App **client id**
// (not a token, not a secret — device flow needs neither).

export interface DeviceStart {
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete?: string;
  expires_in: number;
  interval: number;
}

export interface DeviceSession extends DeviceStart {
  clientId: string;
}

const FORM = 'application/x-www-form-urlencoded';

async function postForm(url: string, params: Record<string, string>): Promise<any> {
  const body = Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': FORM, Accept: 'application/json' },
    body,
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    // GitHub sometimes answers form-encoded even with Accept: json
    const out: Record<string, string> = {};
    for (const kv of text.split('&')) {
      const [k, v] = kv.split('=');
      if (k) out[k] = decodeURIComponent(v ?? '');
    }
    return out;
  }
}

/** Step 1 — get a user code. */
export async function startGitHubDeviceFlow(clientId: string, scopes: string): Promise<{ ok: boolean; data?: DeviceSession; error?: string }> {
  if (!clientId.trim()) return { ok: false, error: 'No client id — create a free OAuth App first (see the steps above).' };
  try {
    const obj = await postForm('https://github.com/login/device/code', {
      client_id: clientId.trim(),
      scope: scopes,
    });
    if (!obj?.device_code || !obj?.user_code) {
      return { ok: false, error: obj?.error_description ?? obj?.error ?? 'GitHub did not return a device code.' };
    }
    return {
      ok: true,
      data: {
        device_code: obj.device_code,
        user_code: obj.user_code,
        verification_uri: obj.verification_uri ?? 'https://github.com/login/device',
        verification_uri_complete: obj.verification_uri_complete,
        expires_in: Number(obj.expires_in ?? 900),
        interval: Math.max(3, Number(obj.interval ?? 5)),
        clientId: clientId.trim(),
      },
    };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? String(e) };
  }
}

export type PollResult =
  | { status: 'pending' }
  | { status: 'slow_down'; interval: number }
  | { status: 'ok'; token: string }
  | { status: 'error'; error: string };

/** Step 2 — poll until the user approves in the browser. */
export async function pollGitHubDeviceFlow(session: DeviceSession): Promise<PollResult> {
  try {
    const obj = await postForm('https://github.com/login/oauth/access_token', {
      client_id: session.clientId,
      device_code: session.device_code,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    });
    if (obj?.access_token) return { status: 'ok', token: obj.access_token };
    const err = obj?.error;
    if (err === 'authorization_pending') return { status: 'pending' };
    if (err === 'slow_down') return { status: 'slow_down', interval: Math.max(3, Number(obj.interval ?? session.interval + 5)) };
    if (err === 'expired_token') return { status: 'error', error: 'The device code expired — start again.' };
    if (err === 'access_denied') return { status: 'error', error: 'Authorization was denied on GitHub.' };
    return { status: 'error', error: obj?.error_description ?? err ?? 'Token exchange failed.' };
  } catch (e: any) {
    return { status: 'error', error: e?.message ?? String(e) };
  }
}

/** Scopes for the GitHub MCP server + future gist backups. */
export const GITHUB_MCP_SCOPES = 'repo read:user workflow gist';
