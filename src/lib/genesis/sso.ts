/**
 * "Sign in with Closer" for the Genesis app.
 *
 * The Genesis app sends the browser to /api/genesis/sso?return=<its login
 * page>. A signed-in Closer user is sent back there with a one-minute,
 * single-use note in the URL fragment, which the Genesis app exchanges
 * with Genesis for its own session. The fragment never reaches a server
 * log or a Referer header.
 *
 * The note is only ever handed to an address listed in GENESIS_APP_URL.
 */

/** Path of the hand-off route, also the only `next` the login page will follow. */
export const SSO_PATH = '/api/genesis/sso';

const MAX_RETURN_LENGTH = 2048;

/** The Genesis app addresses allowed to receive a note, as origins. */
export function allowedGenesisAppOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const origins: string[] = [];
  for (const raw of (env.GENESIS_APP_URL ?? '').split(',')) {
    const value = raw.trim();
    if (!value) continue;
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' || url.protocol === 'http:') origins.push(url.origin);
    } catch {
      // Not a URL: ignored, so a typo cannot widen the list.
    }
  }
  return origins;
}

/**
 * The address to send the browser back to, or null when `raw` is not a
 * page of an allowed Genesis app. Any fragment on it is dropped: ours
 * replaces it.
 */
export function safeReturnUrl(
  raw: string | null | undefined,
  allowed: string[] = allowedGenesisAppOrigins()
): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_RETURN_LENGTH) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  if (!allowed.includes(url.origin)) return null;
  url.hash = '';
  return url.href;
}

export type SsoFailure = 'not_configured' | 'email_unconfirmed';

export const withNote = (returnUrl: string, note: string) =>
  `${returnUrl}#closer_note=${encodeURIComponent(note)}`;

export const withFailure = (returnUrl: string, reason: SsoFailure) =>
  `${returnUrl}#closer_error=${reason}`;

/**
 * The only post-login destination the login page accepts from `?next=`:
 * this app's own hand-off route. Anything else is ignored, so `next`
 * cannot become an open redirect.
 */
export function ssoNextPath(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string' || raw.length > MAX_RETURN_LENGTH + 64) return null;
  return raw.startsWith(`${SSO_PATH}?return=`) ? raw : null;
}
