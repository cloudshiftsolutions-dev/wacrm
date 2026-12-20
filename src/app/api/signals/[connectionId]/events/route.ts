// ============================================================
// POST /api/signals/{connectionId}/events
//
// Where Closer Signals sends its events for one account. The
// connection id in the path names the account's `signals_config` row;
// the `X-Signature` header (hex HMAC-SHA256 of the raw body, keyed by
// that row's webhook secret) proves the request is from Signals.
//
// `lead.qualified` files the lead: it creates the contact, or links
// the one that already has that phone number or email, and answers
// `200 { "contact_id", "company_id" }`. The answer is the same for a
// repeat of the same signal, and a repeat writes nothing.
//
// `company_id` is always null. A company is a text field on the
// contact here, not a record; the key is kept so the signals service
// has one response shape. A signal that was erased is refused with
// 410, so it is not filed again.
//
// `lead.updated` stores a rescore and answers
// `200 { "contact_id", "updated" }`. `lead.erased` removes what this
// account holds because of the signal and answers
// `200 { "contact_id", "action" }` (rules in migration 077).
//
// Any other event is acknowledged and ignored, so the sender does not
// retry something this version does not handle.
//
// An unknown connection and a bad signature both answer 401: a caller
// without the secret learns nothing about which connections exist.
// ============================================================

import { NextResponse } from 'next/server';

import { supabaseAdmin } from '@/lib/flows/admin-client';
import { isUuid } from '@/lib/api/v1/pagination';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import {
  eventName,
  LEAD_ERASED,
  LEAD_QUALIFIED,
  LEAD_UPDATED,
  parseLeadErased,
  parseLeadQualified,
  parseLeadUpdated,
} from '@/lib/signals/events';
import {
  eraseLead,
  receiveLead,
  SignalErasedError,
  updateLead,
} from '@/lib/signals/inbound';
import { isValidSignature, SIGNATURE_HEADER } from '@/lib/signals/signature';
import { findConnectionById } from '@/lib/signals/store';

function refuse(status: number, error: string) {
  return NextResponse.json({ error }, { status });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ connectionId: string }> }
) {
  try {
    const { connectionId } = await params;
    // Read the body before anything else: the signature is over these
    // exact bytes.
    const rawBody = await request.text();

    const connection = isUuid(connectionId)
      ? await findConnectionById(connectionId)
      : null;
    if (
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

    const event = eventName(body);
    if (!event) return refuse(400, "'event' is required");

    if (event === LEAD_UPDATED) {
      const update = parseLeadUpdated(body);
      if (!update.ok) return refuse(400, update.message);
      const outcome = await updateLead(
        supabaseAdmin(),
        connection.accountId,
        update.value
      );
      return NextResponse.json({
        contact_id: outcome.contactId,
        updated: outcome.applied,
      });
    }

    if (event === LEAD_ERASED) {
      const erased = parseLeadErased(body);
      if (!erased.ok) return refuse(400, erased.message);
      const outcome = await eraseLead(
        supabaseAdmin(),
        connection.accountId,
        erased.value
      );
      return NextResponse.json({
        contact_id: outcome.contactId,
        action: outcome.action,
      });
    }

    if (event !== LEAD_QUALIFIED) {
      return NextResponse.json({ ignored: true, event });
    }

    const lead = parseLeadQualified(body);
    if (!lead.ok) return refuse(400, lead.message);

    let outcome;
    try {
      outcome = await receiveLead(
        supabaseAdmin(),
        connection.accountId,
        lead.value
      );
    } catch (err) {
      if (err instanceof SignalErasedError) return refuse(410, err.message);
      throw err;
    }

    return NextResponse.json({
      contact_id: outcome.contactId,
      company_id: null,
    });
  } catch (err) {
    console.error('[POST /api/signals/events] failed:', err);
    return refuse(500, 'The event could not be processed');
  }
}
