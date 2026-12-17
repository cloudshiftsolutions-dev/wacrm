import { beforeEach, describe, expect, it, vi } from 'vitest';

import dealsFixture from '../../../../../../docs/signals-contract/deals-updated-since.response.json';
import { ApiError } from '@/lib/api/v1/respond';

const mocks = vi.hoisted(() => ({
  requireApiKey: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('@/lib/auth/api-context', () => ({
  requireApiKey: mocks.requireApiKey,
}));

import { GET } from './route';

function get(query: string) {
  return GET(new Request(`https://x.test/api/v1/signals/deals${query}`));
}

beforeEach(() => {
  mocks.rpc.mockResolvedValue({ data: dealsFixture.data, error: null });
  mocks.requireApiKey.mockResolvedValue({
    supabase: { rpc: mocks.rpc },
    accountId: 'account-1',
  });
});

describe('GET /api/v1/signals/deals', () => {
  it('needs an API key with the signals:read scope', async () => {
    await get('?since=2027-01-31T00:00:00Z');

    expect(mocks.requireApiKey).toHaveBeenCalledWith(
      expect.anything(),
      'signals:read'
    );
  });

  it("returns the contract shape for the key's own account", async () => {
    const res = await get('?since=2027-01-31T00:00:00Z');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(dealsFixture);
    expect(mocks.rpc).toHaveBeenCalledWith(
      'signals_deals_updated_since',
      expect.objectContaining({
        p_account_id: 'account-1',
        p_since: '2027-01-31T00:00:00Z',
      })
    );
  });

  it('returns the won deal with its amount and the signal that sourced it', async () => {
    const { data } = await (await get('?since=2027-01-31T00:00:00Z')).json();

    expect(data[0]).toMatchObject({
      status: 'won',
      amount: 12000,
      currency: 'INR',
      deleted: false,
      source_signal_id: 'sig_01JFIXTURE0000000000000001',
    });
  });

  it('pages with a cursor when there are more rows than the limit', async () => {
    const first = await (
      await get('?since=2027-01-31T00:00:00Z&limit=2')
    ).json();

    expect(first.data).toHaveLength(2);
    expect(first.meta.next_cursor).toEqual(expect.any(String));

    await get(
      `?since=2027-01-31T00:00:00Z&limit=2&cursor=${first.meta.next_cursor}`
    );
    expect(mocks.rpc).toHaveBeenLastCalledWith(
      'signals_deals_updated_since',
      expect.objectContaining({
        p_cursor_at: dealsFixture.data[1].updated_at,
        p_cursor_id: dealsFixture.data[1].id,
      })
    );
  });

  it('answers an empty list for an account with no signal deals', async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null });

    expect(await (await get('?since=2027-01-31T00:00:00Z')).json()).toEqual({
      data: [],
      meta: { next_cursor: null },
    });
  });

  it('refuses a missing or unreadable since', async () => {
    const res = await get('');

    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('bad_request');
    expect((await get('?since=soon')).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('passes on a key failure in the v1 envelope', async () => {
    mocks.requireApiKey.mockRejectedValue(
      new ApiError(
        'forbidden',
        "This API key is missing the 'signals:read' scope",
        403
      )
    );

    const res = await get('?since=2027-01-31T00:00:00Z');

    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('forbidden');
  });

  it('answers 500 without the database error', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'on fire' } });

    const res = await get('?since=2027-01-31T00:00:00Z');

    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('fire');
  });
});
