// ============================================================
// POST /api/deals/{dealId}/signals
//
// "Attach to deal" in the Closer Signals inbox: a rep links a signal
// to a deal that already exists. Body `{ "signal_id", "kind":
// "influenced" }`, signed like every request from Signals — the
// `X-Signature` header is the hex HMAC-SHA256 of the raw body, keyed
// by the webhook secret of the account the deal belongs to.
//
// Idempotent on (deal, signal). The answer carries the kind the link
// now has: `sourced` when that signal is already the deal's source,
// which an attach never demotes.
//
// A deal that does not exist, a deal in an account with no Signals
// connection, and a bad signature all answer 401, so the route cannot
// be used to probe for deal ids.
// ============================================================

import { NextResponse } from 'next/server';

import { supabaseAdmin } from '@/lib/flows/admin-client';
import { isUuid } from '@/lib/api/v1/pagination';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { parseAttachSignal } from '@/lib/signals/events';
import { attachSignalToDeal } from '@/lib/signals/inbound';
import { isValidSignature, SIGNATURE_HEADER } from '@/lib/signals/signature';
import { findConnectionByAccount } from '@/lib/signals/store';

function refuse(status: number, error: string) {
  return NextResponse.json({ error }, { status });
}

async function accountOfDeal(dealId: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin()
    .from('deals')
    .select('account_id')
    .eq('id', dealId)
    .maybeSingle();
  if (error) throw new Error(`deal lookup failed: ${error.message}`);
  const accountId = (data as { account_id?: unknown } | null)?.account_id;
  return typeof accountId === 'string' ? accountId : null;
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ dealId: string }> }
) {
  try {
    const { dealId } = await params;
    const rawBody = await request.text();

    const accountId = isUuid(dealId) ? await accountOfDeal(dealId) : null;
    const connection = accountId
      ? await findConnectionByAccount(accountId)
      : null;
    if (
      !accountId ||
      !connection ||
      !isValidSignature(
        connection.webhookSecret,
        rawBody,
        request.headers.get(SIGNATURE_HEADER)
      )
    ) {
      return refuse(401, 'The signature does not match');
    }

    const limit = checkRateLimit(
      `signals:${connection.id}`,
      RATE_LIMITS.publicApi
    );
    if (!limit.success) return rateLimitResponse(limit);

    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return refuse(400, 'Request body must be JSON');
    }

    const input = parseAttachSignal(body);
    if (!input.ok) return refuse(400, input.message);

    const kind = await attachSignalToDeal(
      supabaseAdmin(),
      accountId,
      dealId,
      input.value.signalId
    );
    // The deal was there a moment ago and is gone now.
    if (!kind) return refuse(404, 'Deal not found');

    return NextResponse.json({
      deal_id: dealId,
      signal_id: input.value.signalId,
      kind,
    });
  } catch (err) {
    console.error('[POST /api/deals/signals] failed:', err);
    return refuse(500, 'The signal could not be attached');
  }
}
