// ============================================================
// POST /api/signals/token — the token for opening Closer Signals
// GET  /api/signals/token — whether there is anything to open
//
// A signed-in member asks for a token and carries it to Signals. It is
// a five-minute JWT signed with this account's private key; Signals
// holds the public key and only verifies. The claims say which account
// (`iss`), which user (`sub`), and whether they administer Signals
// (`role`).
//
// Cookie session only. An API key cannot mint one: a token stands for
// a person, and a key is not a person.
//
// The integration is optional. When the deployment has no SIGNALS_URL,
// or the account has not turned Signals on, the answer is
// `200 { "configured": false }` and nothing is signed. That is a
// state, not an error: the caller hides the "Open Signals" entry.
//
// GET answers `{ "configured": boolean }` and signs nothing, so the
// sidebar can decide whether to show the entry without minting a token
// on every page load.
//
// The member opens `<url>/open#token=<token>`. The token travels in the
// fragment, which the browser never sends to a server, so it stays out
// of access logs and Referer headers.
// ============================================================

import { NextResponse } from 'next/server';

import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { signalsUrl } from '@/lib/signals/env';
import { getSignalsStatus, getSigningKey } from '@/lib/signals/store';
import { signSignalsToken } from '@/lib/signals/token';

const NOT_CONFIGURED = {
  configured: false,
  token: null,
  url: null,
  expiresAt: null,
};

export async function GET() {
  try {
    const ctx = await getCurrentAccount();
    if (!signalsUrl()) return NextResponse.json({ configured: false });
    const status = await getSignalsStatus(ctx.accountId);
    return NextResponse.json({ configured: status.enabled });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST() {
  try {
    const ctx = await getCurrentAccount();

    const limit = checkRateLimit(
      `signals-token:${ctx.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);

    const url = signalsUrl();
    if (!url) return NextResponse.json(NOT_CONFIGURED);

    const privateKeyPem = await getSigningKey(ctx.accountId);
    if (!privateKeyPem) return NextResponse.json(NOT_CONFIGURED);

    const {
      data: { user },
    } = await ctx.supabase.auth.getUser();
    const fullName = user?.user_metadata?.full_name;

    let issued;
    try {
      issued = signSignalsToken({
        privateKeyPem,
        accountId: ctx.accountId,
        user: {
          id: ctx.userId,
          email: user?.email ?? null,
          name: typeof fullName === 'string' ? fullName : null,
        },
        role: ctx.role,
        nowMs: Date.now(),
      });
    } catch (err) {
      // A stored key that cannot sign is a broken connection, which
      // the member cannot fix. Same answer as "not turned on".
      console.error('[POST /api/signals/token] signing failed:', err);
      return NextResponse.json(NOT_CONFIGURED);
    }

    return NextResponse.json(
      {
        configured: true,
        token: issued.token,
        url,
        expiresAt: issued.expiresAt,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return toErrorResponse(err);
  }
}
