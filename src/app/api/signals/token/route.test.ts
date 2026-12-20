import { createPublicKey, verify } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { generateSigningKeyPair } from '@/lib/signals/token';

const mocks = vi.hoisted(() => ({
  getCurrentAccount: vi.fn(),
  getSigningKey: vi.fn(),
  getSignalsStatus: vi.fn(),
}));

vi.mock('@/lib/auth/account', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth/account')>()),
  getCurrentAccount: mocks.getCurrentAccount,
}));
vi.mock('@/lib/signals/store', () => ({
  getSigningKey: mocks.getSigningKey,
  getSignalsStatus: mocks.getSignalsStatus,
}));

import { UnauthorizedError } from '@/lib/auth/account';
import { GET, POST } from './route';

const keys = generateSigningKeyPair();
const accountId = '0b7f6a52-3c1d-4e8a-9f20-5d6c7b8a9e01';
const none = { configured: false, token: null, url: null, expiresAt: null };
let user = 0;

function signedIn(role: string) {
  user += 1;
  mocks.getCurrentAccount.mockResolvedValue({
    userId: `user-${user}`,
    accountId,
    role,
    supabase: {
      auth: {
        getUser: async () => ({
          data: {
            user: {
              email: 'ada@example.test',
              user_metadata: { full_name: 'Ada Admin' },
            },
          },
        }),
      },
    },
  });
}

beforeEach(() => {
  vi.stubEnv('SIGNALS_URL', 'https://signals.example.test/');
  mocks.getSigningKey.mockResolvedValue(keys.privateKey);
  signedIn('admin');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('POST /api/signals/token', () => {
  it('gives a signed-in member a token Signals can verify, and where to take it', async () => {
    const res = await POST();
    const body = await res.json();
    const [header, claims, signature] = body.token.split('.');
    const decoded = JSON.parse(Buffer.from(claims, 'base64url').toString());

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(body.configured).toBe(true);
    expect(body.url).toBe('https://signals.example.test');
    expect(decoded).toMatchObject({
      iss: `urn:closer:account:${accountId}`,
      aud: 'closer-signals',
      sub: `user-${user}`,
      role: 'admin',
      email: 'ada@example.test',
      name: 'Ada Admin',
    });
    expect(decoded.exp - decoded.iat).toBe(300);
    expect(
      verify(
        null,
        Buffer.from(`${header}.${claims}`),
        createPublicKey(keys.publicKey),
        Buffer.from(signature, 'base64url')
      )
    ).toBe(true);
  });

  it('gives an agent the member role', async () => {
    signedIn('agent');

    const { token } = await (await POST()).json();
    const claims = JSON.parse(
      Buffer.from(token.split('.')[1], 'base64url').toString()
    );

    expect(claims.role).toBe('member');
  });

  it('refuses somebody who is not signed in', async () => {
    mocks.getCurrentAccount.mockRejectedValue(new UnauthorizedError());

    expect((await POST()).status).toBe(401);
  });
});

describe('POST /api/signals/token — Signals not configured', () => {
  it('answers configured: false when the deployment has no SIGNALS_URL', async () => {
    vi.stubEnv('SIGNALS_URL', '');

    const res = await POST();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(none);
    expect(mocks.getSigningKey).not.toHaveBeenCalled();
  });

  it('answers configured: false when the account has not turned Signals on', async () => {
    mocks.getSigningKey.mockResolvedValue(null);

    const res = await POST();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(none);
  });

  it('answers configured: false, not a 500, when the stored key cannot sign', async () => {
    mocks.getSigningKey.mockResolvedValue('not a key');

    const res = await POST();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(none);
  });
});

describe('GET /api/signals/token', () => {
  it('says Signals can be opened when the deployment and the account are set up', async () => {
    mocks.getSignalsStatus.mockResolvedValue({ enabled: true });

    const res = await GET();

    expect(await res.json()).toEqual({ configured: true });
    expect(mocks.getSigningKey).not.toHaveBeenCalled();
  });

  it('says no when the account has not turned Signals on', async () => {
    mocks.getSignalsStatus.mockResolvedValue({ enabled: false });

    expect(await (await GET()).json()).toEqual({ configured: false });
  });

  it('says no without asking the database when the deployment has no SIGNALS_URL', async () => {
    vi.stubEnv('SIGNALS_URL', '');

    expect(await (await GET()).json()).toEqual({ configured: false });
    expect(mocks.getSignalsStatus).not.toHaveBeenCalled();
  });

  it('refuses a visitor who is not signed in', async () => {
    mocks.getCurrentAccount.mockRejectedValue(new UnauthorizedError());

    expect((await GET()).status).toBe(401);
  });
});
