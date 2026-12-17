// ============================================================
// /api/account/signals — this account's Closer Signals connection
//
//   GET    — the connection's status: whether it is on, the webhook
//            path, and the issuer and public key to register in
//            Signals. Never the webhook secret. Admin+.
//   POST   — turn the connection on, or rotate the webhook secret of
//            one that is already on. Admin+.
//   DELETE — turn it off. Admin+.
//
// Dashboard endpoints: cookie session, then `requireRole('admin')`.
// The table itself is server-only (no RLS policy, no grant), so the
// role check here is the authorisation and the service-role client
// does the write.
//
// IMPORTANT: the webhook secret is returned exactly ONCE, in the POST
// response. It is stored encrypted and never shown again; if it is
// lost, POST again to rotate it. Rotating keeps the connection id and
// the signing key, so only the secret has to be updated in Signals.
//
// Turning the connection off stops new events. Contacts and deals keep
// the signal they came from.
// ============================================================

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { signalsUrl } from '@/lib/signals/env';
import {
  disableSignals,
  enableSignals,
  getSignalsStatus,
} from '@/lib/signals/store';

export async function GET() {
  try {
    const ctx = await requireRole('admin');
    const status = await getSignalsStatus(ctx.accountId);
    return NextResponse.json({ ...status, signalsUrl: signalsUrl() });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST() {
  try {
    const ctx = await requireRole('admin');

    const limit = checkRateLimit(
      `admin:signals:${ctx.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);

    const { status, webhookSecret } = await enableSignals(
      ctx.accountId,
      ctx.userId
    );
    return NextResponse.json({
      ...status,
      signalsUrl: signalsUrl(),
      webhookSecret,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE() {
  try {
    const ctx = await requireRole('admin');

    const limit = checkRateLimit(
      `admin:signals:${ctx.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);

    await disableSignals(ctx.accountId);
    return NextResponse.json({ enabled: false });
  } catch (err) {
    return toErrorResponse(err);
  }
}
