// ============================================================
// GET /api/v1/signals/deals?since=<ISO time>  (scope: signals:read)
//
// What Closer Signals pulls to learn how its signals turned out: every
// deal that carries a signal and changed at or after `since`, oldest
// change first. Each deal has its stage, status, amount, currency,
// closed date, updated time, a deleted flag, the signal that sourced
// it and every signal linked to it.
//
// A deleted deal is still returned, once, with `deleted: true` and no
// stage or amount, so the caller can remove the outcome it stored.
//
// Deals with no signal are never returned: this endpoint is the
// attribution feed, not a general deals list.
//
// Paged like every v1 list (`?limit`, `?cursor`, `meta.next_cursor`),
// except that the order is ascending by change time — a sync wants to
// resume from where it stopped. Safe to re-run from any `since`: the
// result is idempotent on (id, updated_at).
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { fail, okList, toApiErrorResponse } from '@/lib/api/v1/respond';
import {
  dealsUpdatedSince,
  DealsQueryError,
  parseDealsQuery,
} from '@/lib/signals/deals';

export async function GET(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'signals:read');
    const query = parseDealsQuery(request);
    const { deals, nextCursor } = await dealsUpdatedSince(
      ctx.supabase,
      ctx.accountId,
      query
    );
    return okList(deals, nextCursor);
  } catch (err) {
    if (err instanceof DealsQueryError) {
      return fail(
        err.status === 400 ? 'bad_request' : 'internal',
        err.message,
        err.status
      );
    }
    return toApiErrorResponse(err);
  }
}
