import { beforeEach, describe, expect, it, vi } from 'vitest';

import attachFixture from '../../../../../../docs/signals-contract/attach-to-deal.request.json';
import { signBody } from '@/lib/signals/signature';

const secret = 'e'.repeat(64);
const dealId = '5e2d9c14-7a3b-4f60-8c1e-2b4a6d8f0c11';

const mocks = vi.hoisted(() => ({
  dealAccount: 'account-1' as string | null,
  findConnectionByAccount: vi.fn(),
  attachSignalToDeal: vi.fn(),
}));

vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: mocks.dealAccount ? { account_id: mocks.dealAccount } : null,
            error: null,
          }),
        }),
      }),
    }),
  }),
}));
vi.mock('@/lib/signals/store', () => ({
  findConnectionByAccount: mocks.findConnectionByAccount,
}));
vi.mock('@/lib/signals/inbound', () => ({
  attachSignalToDeal: mocks.attachSignalToDeal,
}));

import { POST } from './route';

const body = JSON.stringify(attachFixture);

function send(
  raw: string,
  options: { signature?: string | null; deal?: string } = {}
) {
  const headers = new Headers();
  const signature =
    options.signature === undefined ? signBody(secret, raw) : options.signature;
  if (signature !== null) headers.set('x-signature', signature);
  const id = options.deal ?? dealId;
  return POST(
    new Request(`https://x.test/api/deals/${id}/signals`, {
      method: 'POST',
      headers,
      body: raw,
    }),
    { params: Promise.resolve({ dealId: id }) }
  );
}

beforeEach(() => {
  mocks.dealAccount = 'account-1';
  mocks.findConnectionByAccount.mockResolvedValue({
    id: 'connection-1',
    accountId: 'account-1',
    webhookSecret: secret,
  });
  mocks.attachSignalToDeal.mockResolvedValue('influenced');
});

describe('POST /api/deals/{dealId}/signals', () => {
  it("links a signed signal to the deal, inside the deal's own account", async () => {
    const res = await send(body);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      deal_id: dealId,
      signal_id: attachFixture.signal_id,
      kind: 'influenced',
    });
    expect(mocks.attachSignalToDeal).toHaveBeenCalledWith(
      expect.anything(),
      'account-1',
      dealId,
      attachFixture.signal_id
    );
  });

  it('answers the same for a repeat, and reports a source as sourced', async () => {
    const first = await (await send(body)).json();
    const second = await (await send(body)).json();
    mocks.attachSignalToDeal.mockResolvedValue('sourced');
    const source = await (await send(body)).json();

    expect(second).toEqual(first);
    expect(source.kind).toBe('sourced');
  });

  it('refuses a missing, wrong or stale signature', async () => {
    expect((await send(body, { signature: null })).status).toBe(401);
    expect(
      (await send(body, { signature: signBody('f'.repeat(64), body) })).status
    ).toBe(401);
    expect(
      (
        await send(body.replace('0002', '0009'), {
          signature: signBody(secret, body),
        })
      ).status
    ).toBe(401);
    expect(mocks.attachSignalToDeal).not.toHaveBeenCalled();
  });

  it('answers 401 for a deal that does not exist, so ids cannot be probed', async () => {
    mocks.dealAccount = null;

    expect((await send(body)).status).toBe(401);
    expect((await send(body, { deal: 'not-a-uuid' })).status).toBe(401);
    expect(mocks.attachSignalToDeal).not.toHaveBeenCalled();
  });

  it("answers 401 when the deal's account has not turned Signals on", async () => {
    mocks.findConnectionByAccount.mockResolvedValue(null);

    expect((await send(body)).status).toBe(401);
    expect(mocks.attachSignalToDeal).not.toHaveBeenCalled();
  });

  it('refuses a kind other than influenced, or no signal id', async () => {
    const sourced = JSON.stringify({ ...attachFixture, kind: 'sourced' });
    const empty = JSON.stringify({ kind: 'influenced' });

    expect((await send(sourced)).status).toBe(400);
    expect((await send(empty)).status).toBe(400);
    expect((await send('nope')).status).toBe(400);
    expect(mocks.attachSignalToDeal).not.toHaveBeenCalled();
  });

  it('answers 404 when the deal was deleted between the check and the link', async () => {
    mocks.attachSignalToDeal.mockResolvedValue(null);

    expect((await send(body)).status).toBe(404);
  });
});
