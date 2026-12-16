import { createHmac, randomUUID } from 'node:crypto';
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
 *
 * When GENESIS_SSO_SECRET is set (the same value as Genesis's CRM_SSO_SECRET),
 * a CRM user is signed in to Genesis without a password: this server signs a
 * short-lived note with their verified CRM email, and Genesis signs in the
 * staff account with that email.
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
  | 'genesis_no_staff'
  | 'unreachable';

const SSO_SECRET_MIN_LENGTH = 32;
const SSO_NOTE_SECONDS = 60;

/** Secret shared with Genesis for CRM sign-in, or null when it is off. */
export function genesisSsoSecret(): string | null {
  const secret = process.env.GENESIS_SSO_SECRET?.trim();
  return secret && secret.length >= SSO_SECRET_MIN_LENGTH ? secret : null;
}

/**
 * A note for Genesis's POST /oms/auth/crm: an HS256 JWT naming the CRM user's
 * verified email, valid for one minute and usable once.
 */
export function crmSignInNote(secret: string, email: string, now = Date.now()): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const iat = Math.floor(now / 1000);
  const unsigned = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({
    iss: 'wacrm',
    aud: 'genesis-oms',
    iat,
    exp: iat + SSO_NOTE_SECONDS,
    jti: randomUUID(),
    email,
    email_verified: true,
  })}`;
  return `${unsigned}.${createHmac('sha256', secret).update(unsigned).digest('base64url')}`;
}

export type SignInMethod = 'crm' | 'password';

export function genesisError(code: GenesisErrorCode, detail: string, status: number) {
  return NextResponse.json({ code, detail }, { status });
}

/** The signed-in CRM user and the Genesis URL, or the response to send instead. */
export async function genesisContext(): Promise<
  | { ok: true; userId: string; email: string | null; baseUrl: string }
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
  // Only a confirmed CRM email may stand in for a Genesis password.
  const { email, email_confirmed_at: confirmed } = session.user;
  return {
    ok: true,
    userId: session.user.id,
    email: email && confirmed ? email : null,
    baseUrl,
  };
}

/**
 * The cookie names the CRM user it was made for, so on a shared computer the
 * next person to sign in to the CRM does not inherit someone's Genesis access.
 */
export async function saveToken(
  userId: string,
  token: string,
  expiresAt: string,
  via: SignInMethod = 'password'
) {
  const expires = new Date(expiresAt);
  (await cookies()).set(COOKIE, encrypt(JSON.stringify({ userId, token, via })), {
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

export async function readSession(
  userId: string
): Promise<{ token: string; via: SignInMethod } | null> {
  const value = (await cookies()).get(COOKIE)?.value;
  if (!value) return null;
  try {
    const saved = JSON.parse(decrypt(value)) as { userId?: string; token?: string; via?: string };
    if (saved.userId !== userId || !saved.token) return null;
    return { token: saved.token, via: saved.via === 'crm' ? 'crm' : 'password' };
  } catch {
    return null; // written with an old key, or tampered with
  }
}

export async function readToken(userId: string): Promise<string | null> {
  return (await readSession(userId))?.token ?? null;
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

type SignedInCrmUser = { userId: string; email: string | null; baseUrl: string };

/**
 * Sign in to Genesis as the staff account with the CRM user's confirmed email,
 * and keep its token. 'no_staff' when Genesis has no active account with that
 * email; null when CRM sign-in is off or Genesis did not accept it.
 */
export async function crmSignIn(ctx: SignedInCrmUser): Promise<string | 'no_staff' | null> {
  const secret = genesisSsoSecret();
  if (!secret || !ctx.email) return null;
  const res = await callGenesis(ctx.baseUrl, '/oms/auth/crm', {
    method: 'POST',
    body: JSON.stringify({ note: crmSignInNote(secret, ctx.email) }),
  });
  if (!res) return null;
  if (res.status === 403) return 'no_staff';
  if (!res.ok) {
    // 404: Genesis has CRM sign-in off; 401: the two secrets differ.
    console.warn('[genesis] CRM sign-in refused:', res.status);
    return null;
  }
  const data = (await res.json().catch(() => null)) as { access_token?: unknown; expires_at?: unknown } | null;
  if (typeof data?.access_token !== 'string') return null;
  await saveToken(ctx.userId, data.access_token, String(data.expires_at ?? ''), 'crm');
  return data.access_token;
}

/** Message for a CRM user whose email has no Genesis staff account. */
export const NO_STAFF_DETAIL =
  'No Genesis staff account uses your CRM email. Ask a Genesis admin to add one, or sign in with a Genesis password.';

