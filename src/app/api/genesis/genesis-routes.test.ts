import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const jar = new Map<string, string>();
const crm = {
  id: 'user-1' as string | null,
  email: 'staff@shop.test' as string | null,
  confirmed: true,
};
const fetchMock = vi.fn();

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => (value ? jar.set(name, value) : jar.delete(name)),
  }),
}));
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

import { GET as me, POST as login } from './session/route';
import { GET, POST } from './oms/[...path]/route';

const call = (path: string[], init?: RequestInit, search = '') =>
  (init?.method === 'POST' ? POST : GET)(new Request(`http://crm.test/api/genesis/oms/x${search}`, init), {
    params: Promise.resolve({ path }),
  });
const signIn = () =>
  login(
    new Request('http://crm.test/api/genesis/session', {
      method: 'POST',
      body: JSON.stringify({ email: 'a@b.test', password: 'pw' }),
    })
  );

describe('Genesis routes', () => {
  beforeEach(async () => {
    jar.clear();
    crm.id = 'user-1';
    crm.email = 'staff@shop.test';
    crm.confirmed = true;
    vi.stubEnv('GENESIS_API_URL', 'https://genesis.test/');
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () =>
      Response.json({ access_token: 'secret-token', expires_at: '2099-01-01T00:00:00Z' })
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('never gives the browser the token, in the body or readable in the cookie', async () => {
    const res = await signIn();
    expect(await res.text()).not.toContain('secret-token');
    expect([...jar.values()].join()).not.toContain('secret-token');
  });

  it('adds the token and keeps the path and query', async () => {
    await signIn();
    fetchMock.mockImplementation(async () => Response.json({ ok: true }));
    expect((await call(['orders', 'SP 1'], undefined, '?page=2')).status).toBe(200);
    const [url, init] = fetchMock.mock.calls.at(-1)!;
    expect(url).toBe('https://genesis.test/oms/orders/SP%201?page=2');
    expect(init.headers.Authorization).toBe('Bearer secret-token');
    expect(init.redirect).toBe('manual');
  });

  it('does not reach sign-in endpoints or climb out of /oms', async () => {
    await signIn();
    fetchMock.mockClear();
    for (const path of [['auth', 'login'], ['..', 'admin'], ['orders', '..', '..', 'x'], ['a/b'], []]) {
      expect((await call(path)).status).toBe(404);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not hand one CRM user's session to the next", async () => {
    await signIn();
    crm.id = 'user-2';
    expect((await call(['orders'])).status).toBe(401);
    expect((await me()).status).toBe(401);
  });

  it('needs a CRM sign-in', async () => {
    crm.id = null;
    expect((await call(['orders'])).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ends the session when Genesis refuses the token', async () => {
    await signIn();
    fetchMock.mockImplementation(async () => new Response('{}', { status: 401 }));
    expect((await (await call(['orders'])).json()).code).toBe('genesis_session');
    expect(jar.size).toBe(0);
  });

  it('warns to check before retrying a change that got no answer', async () => {
    await signIn();
    fetchMock.mockRejectedValue(new Error('timeout'));
    const res = await call(['orders'], { method: 'POST', body: '{}' });
    expect(res.status).toBe(502);
    expect((await res.json()).detail).toMatch(/Check whether the change was saved/);
  });

  it('says so when this server has no Genesis address', async () => {
    vi.stubEnv('GENESIS_API_URL', '');
    const res = await me();
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe('not_configured');
  });

  describe('signing in with the CRM account', () => {
    const SSO = 'sso-test-secret-0123456789abcdef0123';
    const crmCalls = () =>
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/oms/auth/crm'));
    const noteClaims = (init: RequestInit) => {
      const { note } = JSON.parse(String(init.body)) as { note: string };
      return JSON.parse(Buffer.from(note.split('.')[1], 'base64url').toString()) as Record<string, unknown>;
    };

    beforeEach(() => {
      vi.stubEnv('GENESIS_SSO_SECRET', SSO);
      fetchMock.mockImplementation(async (url: string) =>
        String(url).endsWith('/oms/auth/crm')
          ? Response.json({ access_token: 'crm-token', expires_at: '2099-01-01T00:00:00Z' })
          : Response.json({ id: 's1', name: 'Staff', permissions: [] })
      );
    });

    it('signs in by confirmed CRM email and keeps the token on the server', async () => {
      const res = await me();
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.via).toBe('crm');
      expect(JSON.stringify(body)).not.toContain('crm-token');
      const [, init] = crmCalls()[0];
      const claims = noteClaims(init);
      expect(claims).toMatchObject({ email: 'staff@shop.test', email_verified: true, aud: 'genesis-oms' });
      expect(Number(claims.exp) - Number(claims.iat)).toBe(60);
      // The next request reuses the saved session.
      await call(['orders']);
      expect(crmCalls()).toHaveLength(1);
      expect(fetchMock.mock.calls.at(-1)![1].headers.Authorization).toBe('Bearer crm-token');
    });

    it('signs in for a Genesis screen too, not only the session check', async () => {
      expect((await call(['orders'])).status).toBe(200);
      expect(crmCalls()).toHaveLength(1);
    });

    it('never vouches for an unconfirmed email', async () => {
      crm.confirmed = false;
      expect((await me()).status).toBe(401);
      expect(crmCalls()).toHaveLength(0);
    });

    it('is off when the secret is missing or short', async () => {
      vi.stubEnv('GENESIS_SSO_SECRET', 'short');
      expect((await (await me()).json()).code).toBe('genesis_session');
      expect(crmCalls()).toHaveLength(0);
    });

    it('says so when no Genesis staff account has the email', async () => {
      fetchMock.mockImplementation(async () => new Response('{}', { status: 403 }));
      const res = await me();
      expect(res.status).toBe(401);
      expect((await res.json()).code).toBe('genesis_no_staff');
    });

    it('renews an expired CRM sign-in and repeats the request once', async () => {
      await me();
      let first = true;
      fetchMock.mockImplementation(async (url: string) => {
        if (String(url).endsWith('/oms/auth/crm')) {
          return Response.json({ access_token: 'crm-token-2', expires_at: '2099-01-01T00:00:00Z' });
        }
        if (first) {
          first = false;
          return new Response('{}', { status: 401 });
        }
        return Response.json({ ok: true });
      });
      const res = await call(['orders'], { method: 'POST', body: '{"a":1}' });
      expect(res.status).toBe(200);
      const last = fetchMock.mock.calls.at(-1)!;
      expect(last[1].headers.Authorization).toBe('Bearer crm-token-2');
      expect(last[1].body).toBe('{"a":1}');
    });

    it('does not renew a password session with the CRM email', async () => {
      fetchMock.mockImplementation(async () =>
        Response.json({ access_token: 'password-token', expires_at: '2099-01-01T00:00:00Z' })
      );
      await signIn();
      fetchMock.mockImplementation(async () => new Response('{}', { status: 401 }));
      await call(['orders']);
      expect(crmCalls()).toHaveLength(0);
    });
  });
});
