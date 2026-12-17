import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const crm = {
  id: 'user-1' as string | null,
  email: 'staff@shop.test' as string | null,
  confirmed: true,
};

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock('@/lib/auth/session-user', () => ({
  getSessionUser: async () =>
    crm.id
      ? {
          ok: true,
          user: {
            id: crm.id,
            email: crm.email,
            email_confirmed_at: crm.confirmed ? '2026-01-01T00:00:00Z' : null,
          },
        }
      : { ok: false, response: new Response(null, { status: 401 }) },
}));

const identity = { value: {} as Record<string, unknown> };
vi.mock('@/lib/genesis/identity', () => ({ crmIdentity: async () => identity.value }));

import { ssoNextPath, safeReturnUrl } from '@/lib/genesis/sso';
import { GET } from './route';

const SECRET = 's'.repeat(40);
const APP = 'https://oms.shop.test';
const ask = (returnTo: string | null) =>
  GET(
    new Request(
      `http://crm.test/api/genesis/sso${returnTo === null ? '' : `?return=${encodeURIComponent(returnTo)}`}`
    )
  );

let user = 0;
beforeEach(() => {
  vi.stubEnv('GENESIS_APP_URL', `${APP}, http://localhost:8090`);
  vi.stubEnv('GENESIS_SSO_SECRET', SECRET);
  // A fresh user each test, so the per-user rate limit never carries over.
  crm.id = `user-${++user}`;
  crm.email = 'staff@shop.test';
  crm.confirmed = true;
  identity.value = {};
});
afterEach(() => vi.unstubAllEnvs());

describe('GET /api/genesis/sso', () => {
  it('sends a signed-in user back with a note in the fragment', async () => {
    const res = await ask(`${APP}/login`);
    expect(res.status).toBe(302);
    const location = new URL(res.headers.get('Location')!);
    expect(location.origin + location.pathname).toBe(`${APP}/login`);
    expect(location.search).toBe('');
    const note = decodeURIComponent(location.hash.replace('#closer_note=', ''));
    const claims = JSON.parse(Buffer.from(note.split('.')[1], 'base64url').toString());
    expect(claims).toMatchObject({
      iss: 'wacrm',
      aud: 'genesis-oms',
      email: 'staff@shop.test',
      email_verified: true,
    });
    expect(claims.exp - claims.iat).toBe(60);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
  });

  it('tells Genesis who the person is in Closer', async () => {
    identity.value = {
      name: 'Asha',
      crm_role: 'owner',
      crm_account: 'acc-1',
      wa_session: 'shop-session',
    };
    const res = await ask(`${APP}/login`);
    const note = decodeURIComponent(new URL(res.headers.get('Location')!).hash.replace('#closer_note=', ''));
    const claims = JSON.parse(Buffer.from(note.split('.')[1], 'base64url').toString());
    expect(claims).toMatchObject({
      email: 'staff@shop.test',
      email_verified: true,
      name: 'Asha',
      crm_role: 'owner',
      crm_account: 'acc-1',
      wa_session: 'shop-session',
    });
  });

  it('refuses an address that is not an allowed Genesis app, without redirecting', async () => {
    for (const bad of [null, 'https://evil.test/login', `${APP}.evil.test/login`, 'javascript:alert(1)', '/login']) {
      const res = await ask(bad);
      expect(res.status).toBe(400);
      expect(res.headers.get('Location')).toBeNull();
    }
  });

  it('sends someone not signed in to the Closer login, and back here after', async () => {
    crm.id = null;
    const res = await ask(`${APP}/login`);
    expect(res.status).toBeGreaterThanOrEqual(300);
    const location = res.headers.get('Location')!;
    expect(location.startsWith('/login?next=')).toBe(true);
    const next = decodeURIComponent(location.slice('/login?next='.length));
    expect(ssoNextPath(next)).toBe(next);
    expect(next).toBe(`/api/genesis/sso?return=${encodeURIComponent(`${APP}/login`)}`);
  });

  it('reports why it could not vouch for the user, without a note', async () => {
    crm.confirmed = false;
    expect((await ask(`${APP}/login`)).headers.get('Location')).toBe(
      `${APP}/login#closer_error=email_unconfirmed`
    );

    crm.confirmed = true;
    vi.stubEnv('GENESIS_SSO_SECRET', 'too-short');
    expect((await ask(`${APP}/login`)).headers.get('Location')).toBe(
      `${APP}/login#closer_error=not_configured`
    );
  });
});

describe('sso helpers', () => {
  it('drops a fragment and rejects credentials in the return address', () => {
    expect(safeReturnUrl(`${APP}/login#x`, [APP])).toBe(`${APP}/login`);
    expect(safeReturnUrl('https://user:pw@oms.shop.test/login', [APP])).toBeNull();
    expect(safeReturnUrl(`${APP}/login`, [])).toBeNull();
  });

  it('only follows next back to the hand-off route', () => {
    expect(ssoNextPath('/api/genesis/sso?return=x')).toBe('/api/genesis/sso?return=x');
    expect(ssoNextPath('/dashboard')).toBeNull();
    expect(ssoNextPath('//evil.test')).toBeNull();
    expect(ssoNextPath('https://evil.test/api/genesis/sso?return=x')).toBeNull();
    expect(ssoNextPath(null)).toBeNull();
  });
});
