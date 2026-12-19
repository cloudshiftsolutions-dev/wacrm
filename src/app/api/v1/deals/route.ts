// ============================================================
// POST /api/v1/deals — create a deal for a contact (scope: deals:write)
//
// Body: { phone (required, E.164), name?, email?, company?, title?, notes?,
//         value?, pipeline_id?, stage_id? }.
// The contact is found or created by phone. Returns 201 with the new deal.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok, fail, toApiErrorResponse } from '@/lib/api/v1/respond';
import { ContactError } from '@/lib/api/v1/contacts';
import { createDeal, parseDealBody } from '@/lib/api/v1/deals';

export async function POST(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'deals:write');
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return fail('bad_request', 'Request body must be a JSON object', 400);
    }
    const input = parseDealBody(body);
    const deal = await createDeal(ctx.supabase, ctx.accountId, input);
    return ok(deal, 201);
  } catch (err) {
    if (err instanceof ContactError) {
      const code =
        err.status === 400 ? 'bad_request' : err.status === 404 ? 'not_found' : err.status === 409 ? 'conflict' : 'internal';
      return fail(code, err.message, err.status);
    }
    return toApiErrorResponse(err);
  }
}
