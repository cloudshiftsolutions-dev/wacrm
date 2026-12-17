import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

import { decodeCursor } from '@/lib/api/v1/pagination';
import {
  dealsUpdatedSince,
  DEALS_DEFAULT_LIMIT,
  DEALS_MAX_LIMIT,
  DealsQueryError,
  parseDealsQuery,
} from './deals';

const accountId = '0b7f6a52-3c1d-4e8a-9f20-5d6c7b8a9e01';

function row(n: number, over: Record<string, unknown> = {}) {
  return {
    id: `5e2d9c14-7a3b-4f60-8c1e-2b4a6d8f0c${String(n).padStart(2, '0')}`,
    stage: 'Proposal',
    status: 'won',
    amount: '12000.00',
    currency: 'INR',
    closed_at: '2027-02-03T10:00:00+00:00',
    updated_at: `2027-02-03T10:00:00.4129${String(n).padStart(2, '0')}+00:00`,
    deleted: false,
    source_signal_id: 'sig_1',
    signal_ids: ['sig_1', 'sig_2'],
    ...over,
  };
}

function dbReturning(
  rows: unknown[] | null,
  error: { message: string } | null = null
) {
  const rpc = vi.fn(async () => ({ data: rows, error }));
  return { db: { rpc } as unknown as SupabaseClient, rpc };
}

function request(query: string) {
  return new Request(`https://x.test/api/v1/signals/deals${query}`);
}

describe('parseDealsQuery', () => {
  it('requires since, as a time', () => {
    expect(() => parseDealsQuery(request(''))).toThrow(DealsQueryError);
    expect(() => parseDealsQuery(request('?since=yesterday'))).toThrow(
      DealsQueryError
    );
    expect(parseDealsQuery(request('?since=2027-01-31T00:00:00Z'))).toEqual({
      since: '2027-01-31T00:00:00Z',
      limit: DEALS_DEFAULT_LIMIT,
      cursor: null,
    });
  });

  it('clamps the limit and ignores a cursor it did not issue', () => {
    const query = parseDealsQuery(
      request('?since=2027-01-31T00:00:00Z&limit=9999&cursor=not-a-cursor')
    );

    expect(query.limit).toBe(DEALS_MAX_LIMIT);
    expect(query.cursor).toBeNull();
    expect(
      parseDealsQuery(request('?since=2027-01-31T00:00:00Z&limit=-3')).limit
    ).toBe(DEALS_DEFAULT_LIMIT);
  });
});

describe('dealsUpdatedSince', () => {
  it('asks for one account, from since, one row more than the page', async () => {
    const { db, rpc } = dbReturning([row(1)]);

    await dealsUpdatedSince(db, accountId, {
      since: '2027-01-31T00:00:00Z',
      limit: 50,
      cursor: null,
    });

    expect(rpc).toHaveBeenCalledWith('signals_deals_updated_since', {
      p_account_id: accountId,
      p_since: '2027-01-31T00:00:00Z',
      p_cursor_at: null,
      p_cursor_id: null,
      p_limit: 51,
    });
  });

  it('returns the wire shape, with the amount as a number', async () => {
    const { db } = dbReturning([row(1)]);

    const page = await dealsUpdatedSince(db, accountId, {
      since: '2027-01-31T00:00:00Z',
      limit: 50,
      cursor: null,
    });

    expect(page).toEqual({
      deals: [
        {
          id: '5e2d9c14-7a3b-4f60-8c1e-2b4a6d8f0c01',
          stage: 'Proposal',
          status: 'won',
          amount: 12000,
          currency: 'INR',
          closed_at: '2027-02-03T10:00:00+00:00',
          updated_at: '2027-02-03T10:00:00.412901+00:00',
          deleted: false,
          source_signal_id: 'sig_1',
          signal_ids: ['sig_1', 'sig_2'],
        },
      ],
      nextCursor: null,
    });
  });

  it('reports a deleted deal with nothing but its signals', async () => {
    const { db } = dbReturning([
      row(2, {
        stage: null,
        status: null,
        amount: null,
        currency: null,
        closed_at: null,
        deleted: true,
      }),
    ]);

    const { deals } = await dealsUpdatedSince(db, accountId, {
      since: '2027-01-31T00:00:00Z',
      limit: 50,
      cursor: null,
    });

    expect(deals[0]).toMatchObject({
      deleted: true,
      stage: null,
      status: null,
      amount: null,
      currency: null,
      closed_at: null,
      source_signal_id: 'sig_1',
    });
  });

  it('hands back a cursor that resumes after the last row, to the microsecond', async () => {
    const { db, rpc } = dbReturning([row(1), row(2), row(3)]);

    const first = await dealsUpdatedSince(db, accountId, {
      since: '2027-01-31T00:00:00Z',
      limit: 2,
      cursor: null,
    });

    expect(first.deals.map((deal) => deal.id)).toEqual([row(1).id, row(2).id]);
    const cursor = decodeCursor(first.nextCursor);
    expect(cursor).toEqual({ createdAt: row(2).updated_at, id: row(2).id });

    await dealsUpdatedSince(db, accountId, {
      since: '2027-01-31T00:00:00Z',
      limit: 2,
      cursor,
    });
    expect(rpc).toHaveBeenLastCalledWith(
      'signals_deals_updated_since',
      expect.objectContaining({
        p_cursor_at: '2027-02-03T10:00:00.412902+00:00',
        p_cursor_id: row(2).id,
      })
    );
  });

  it('has no next page when the rows fit', async () => {
    const { db } = dbReturning([row(1), row(2)]);

    const page = await dealsUpdatedSince(db, accountId, {
      since: '2027-01-31T00:00:00Z',
      limit: 2,
      cursor: null,
    });

    expect(page.nextCursor).toBeNull();
    expect(
      (
        await dealsUpdatedSince(dbReturning(null).db, accountId, {
          since: '2027-01-31T00:00:00Z',
          limit: 2,
          cursor: null,
        })
      ).deals
    ).toEqual([]);
  });

  it('fails without leaking the database error', async () => {
    const { db } = dbReturning(null, {
      message: 'relation "deals" is on fire',
    });

    await expect(
      dealsUpdatedSince(db, accountId, {
        since: '2027-01-31T00:00:00Z',
        limit: 2,
        cursor: null,
      })
    ).rejects.toThrow('Failed to list deals');
  });
});
