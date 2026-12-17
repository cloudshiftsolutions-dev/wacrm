import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  getSignalsStatus: vi.fn(),
  enableSignals: vi.fn(),
  disableSignals: vi.fn(),
}));

vi.mock('@/lib/auth/account', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth/account')>()),
  requireRole: mocks.requireRole,
}));
vi.mock('@/lib/signals/store', () => ({
  getSignalsStatus: mocks.getSignalsStatus,
  enableSignals: mocks.enableSignals,
  disableSignals: mocks.disableSignals,
}));

import { ForbiddenError } from '@/lib/auth/account';
import { DELETE, GET, POST } from './route';

const status = {
  enabled: true,
  connectionId: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
  webhookPath: '/api/signals/7c9e6679-7425-40de-944b-e07fc1f90ae7/events',
  issuer: 'urn:closer:account:account-1',
  publicKey: '-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----\n',
  createdAt: '2027-01-01T00:00:00+00:00',
  rotatedAt: null,
};
let admin = 0;

beforeEach(() => {
  admin += 1;
  mocks.requireRole.mockResolvedValue({
    userId: `admin-${admin}`,
    accountId: 'account-1',
    role: 'admin',
  });
  mocks.getSignalsStatus.mockResolvedValue(status);
  mocks.enableSignals.mockResolvedValue({
    status,
    webhookSecret: 'a'.repeat(64),
  });
  mocks.disableSignals.mockResolvedValue(undefined);
});

describe('/api/account/signals', () => {
  it('is for admins and owners only, on every method', async () => {
    mocks.requireRole.mockRejectedValue(
      new ForbiddenError('Insufficient role')
    );

    expect((await GET()).status).toBe(403);
    expect((await POST()).status).toBe(403);
    expect((await DELETE()).status).toBe(403);
    expect(mocks.requireRole).toHaveBeenCalledWith('admin');
    expect(mocks.enableSignals).not.toHaveBeenCalled();
    expect(mocks.disableSignals).not.toHaveBeenCalled();
  });

  it('GET shows the connection and never the secret', async () => {
    const body = await (await GET()).json();

    expect(body).toMatchObject(status);
    expect('webhookSecret' in body).toBe(false);
  });

  it('GET shows a disabled connection as disabled, not as an error', async () => {
    mocks.getSignalsStatus.mockResolvedValue({
      ...status,
      enabled: false,
      connectionId: null,
    });

    const res = await GET();

    expect(res.status).toBe(200);
    expect((await res.json()).enabled).toBe(false);
  });

  it("POST turns Signals on for the caller's account and shows the secret once", async () => {
    const body = await (await POST()).json();

    expect(mocks.enableSignals).toHaveBeenCalledWith(
      'account-1',
      `admin-${admin}`
    );
    expect(body.webhookSecret).toBe('a'.repeat(64));
    expect(body.connectionId).toBe(status.connectionId);
  });

  it('DELETE turns it off', async () => {
    const res = await DELETE();

    expect(mocks.disableSignals).toHaveBeenCalledWith('account-1');
    expect(await res.json()).toEqual({ enabled: false });
  });
});
