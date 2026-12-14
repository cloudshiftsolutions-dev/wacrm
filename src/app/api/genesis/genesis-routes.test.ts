import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const jar = new Map<string, string>();
const crm = { id: 'user-1' as string | null };
const fetchMock = vi.fn();

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => (value ? jar.set(name, value) : jar.delete(name)),
  }),
}));
vi.mock('@/lib/auth/session-user', () => ({
  getSessionUser: async () =>
    crm.id ? { ok: true, user: { id: crm.id } } : { ok: false, response: new Response(null, { status: 401 }) },
}));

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
});
