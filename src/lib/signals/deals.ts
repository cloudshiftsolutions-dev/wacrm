// ============================================================
// "Deals updated since" — what Closer Signals pulls.
//
// The query itself is the SQL function `signals_deals_updated_since`
// (migration 076): live deals that carry a signal, plus the rows that
// deleted deals left behind, as one list ordered by (updated_at, id)
// ascending. This module turns its rows into the wire shape and owns
// the cursor.
//
// Timestamps stay strings end to end. Postgres keeps microseconds and
// a JS Date keeps milliseconds; a cursor that lost the last three
// digits would re-read or skip rows that share a millisecond.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { decodeCursor, encodeCursor } from '@/lib/api/v1/pagination';

export const DEALS_DEFAULT_LIMIT = 100;
export const DEALS_MAX_LIMIT = 200;

export interface SignalDeal {
  id: string;
  /** The pipeline stage's name. Null for a deleted deal. */
  stage: string | null;
  status: 'open' | 'won' | 'lost' | null;
  amount: number | null;
  currency: string | null;
  closed_at: string | null;
  updated_at: string;
  deleted: boolean;
  source_signal_id: string | null;
  signal_ids: string[];
}

export class DealsQueryError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 500
  ) {
    super(message);
    this.name = 'DealsQueryError';
  }
}

export interface DealsQuery {
  /** ISO time, inclusive. */
  since: string;
  limit: number;
  cursor: { createdAt: string; id: string } | null;
}

/** Read `?since`, `?limit` and `?cursor` off a request URL. */
export function parseDealsQuery(request: Request): DealsQuery {
  const url = new URL(request.url);

  const since = url.searchParams.get('since')?.trim() ?? '';
  if (!since || Number.isNaN(Date.parse(since))) {
    throw new DealsQueryError(
      "'since' is required and must be an ISO-8601 time, e.g. 2027-01-31T00:00:00Z",
      400
    );
  }

  const rawLimit = Number(url.searchParams.get('limit'));
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), DEALS_MAX_LIMIT)
      : DEALS_DEFAULT_LIMIT;

  // A cursor that is not one of ours is treated as absent, the same
  // tolerance every other v1 list has: the caller re-reads from
  // `since`, and the sync is idempotent on (id, updated_at).
  return { since, limit, cursor: decodeCursor(url.searchParams.get('cursor')) };
}

function status(value: unknown): SignalDeal['status'] {
  return value === 'open' || value === 'won' || value === 'lost' ? value : null;
}

function serialize(row: Record<string, unknown>): SignalDeal {
  return {
    id: String(row.id),
    stage: typeof row.stage === 'string' ? row.stage : null,
    status: status(row.status),
    amount:
      row.amount === null || row.amount === undefined
        ? null
        : Number(row.amount),
    currency: typeof row.currency === 'string' ? row.currency : null,
    closed_at: typeof row.closed_at === 'string' ? row.closed_at : null,
    updated_at: String(row.updated_at),
    deleted: row.deleted === true,
    source_signal_id:
      typeof row.source_signal_id === 'string' ? row.source_signal_id : null,
    signal_ids: Array.isArray(row.signal_ids)
      ? row.signal_ids.filter((id): id is string => typeof id === 'string')
      : [],
  };
}

/** One page of deals for `accountId`, oldest change first. */
export async function dealsUpdatedSince(
  db: SupabaseClient,
  accountId: string,
  query: DealsQuery
): Promise<{ deals: SignalDeal[]; nextCursor: string | null }> {
  const { data, error } = await db.rpc('signals_deals_updated_since', {
    p_account_id: accountId,
    p_since: query.since,
    p_cursor_at: query.cursor?.createdAt ?? null,
    p_cursor_id: query.cursor?.id ?? null,
    // One more than asked for, to know whether another page exists.
    p_limit: query.limit + 1,
  });
  if (error) {
    console.error('[signals] deals query failed:', error.message);
    throw new DealsQueryError('Failed to list deals', 500);
  }

  const rows = ((data ?? []) as Array<Record<string, unknown>>).map(serialize);
  if (rows.length <= query.limit) {
    return { deals: rows, nextCursor: null };
  }
  const deals = rows.slice(0, query.limit);
  const last = deals[deals.length - 1];
  return {
    deals,
    nextCursor: encodeCursor({ created_at: last.updated_at, id: last.id }),
  };
}
