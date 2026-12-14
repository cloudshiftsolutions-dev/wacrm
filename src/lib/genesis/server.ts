import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth/session-user';
import { decrypt, encrypt } from '@/lib/whatsapp/encryption';

/**
 * Server side of the Genesis screens.
 *
 * Genesis (the WhatsApp sales agent + order management API) has its own staff
 * accounts and roles. The browser never sees its access token: this server
 * keeps it in an encrypted, httpOnly cookie and adds it to each request.
 */

const COOKIE = 'genesis_session';
const COOKIE_PATH = '/api/genesis';
const REQUEST_TIMEOUT_MS = 30_000;

/** Base URL of the Genesis API, or null when this deployment has none. */
export function genesisBaseUrl(): string | null {
  const raw = process.env.GENESIS_API_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.href.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export type GenesisErrorCode =
  | 'not_configured'
  | 'crm_session'
  | 'genesis_session'
  | 'unreachable';

export function genesisError(code: GenesisErrorCode, detail: string, status: number) {
  return NextResponse.json({ code, detail }, { status });
}

/** The signed-in CRM user and the Genesis URL, or the response to send instead. */
export async function genesisContext(): Promise<
  | { ok: true; userId: string; baseUrl: string }
  | { ok: false; response: NextResponse }
> {
  const session = await getSessionUser();
  if (!session.ok) {
    return {
      ok: false,
      response: genesisError('crm_session', 'Please sign in again.', 401),
    };
  }
  const baseUrl = genesisBaseUrl();
  if (!baseUrl) {
    return {
      ok: false,
      response: genesisError(
        'not_configured',
        'GENESIS_API_URL is not set on this server.',
        503
      ),
    };
  }
  return { ok: true, userId: session.user.id, baseUrl };
}

/**
 * The cookie names the CRM user it was made for, so on a shared computer the
 * next person to sign in to the CRM does not inherit someone's Genesis access.
 */
export async function saveToken(userId: string, token: string, expiresAt: string) {
  const expires = new Date(expiresAt);
  (await cookies()).set(COOKIE, encrypt(JSON.stringify({ userId, token })), {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: COOKIE_PATH,
    ...(Number.isNaN(expires.getTime()) ? {} : { expires }),
  });
}

export async function clearToken() {
  (await cookies()).set(COOKIE, '', { path: COOKIE_PATH, maxAge: 0 });
}

export async function readToken(userId: string): Promise<string | null> {
  const value = (await cookies()).get(COOKIE)?.value;
  if (!value) return null;
  try {
    const saved = JSON.parse(decrypt(value)) as { userId?: string; token?: string };
    return saved.userId === userId && saved.token ? saved.token : null;
  } catch {
    return null; // written with an old key, or tampered with
  }
}

/** Call Genesis. Returns null when it cannot be reached. */
export async function callGenesis(
  baseUrl: string,
  path: string,
  init: { method?: string; token?: string | null; body?: string }
): Promise<Response | null> {
  const headers: Record<string, string> = { Accept: 'application/json, application/pdf' };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  try {
    return await fetch(`${baseUrl}${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body,
      cache: 'no-store',
      redirect: 'manual', // never carry the token to another address
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    console.error('[genesis] request failed:', err instanceof Error ? err.name : 'unknown');
    return null;
  }
}

/**
 * Turn the catch-all route segments into a Genesis path. Only `/oms/...` is
 * reachable, and not its sign-in endpoints: those return tokens, which must
 * stay on this server.
 */
export function omsPath(segments: string[], search: string): string | null {
  if (segments.length === 0 || segments[0] === 'auth') return null;
  if (segments.some((s) => s === '' || s === '.' || s === '..' || /[/\\]/.test(s))) return null;
  return `/oms/${segments.map(encodeURIComponent).join('/')}${search}`;
}
