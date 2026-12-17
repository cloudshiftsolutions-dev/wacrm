import { NextResponse } from 'next/server';
import { relativeRedirect } from '@/lib/auth/callback';
import { getSessionUser } from '@/lib/auth/session-user';
import { genesisSsoSecret } from '@/lib/genesis/env';
import { crmIdentity } from '@/lib/genesis/identity';
import { crmSignInNote } from '@/lib/genesis/server';
import { safeReturnUrl, SSO_PATH, withFailure, withNote } from '@/lib/genesis/sso';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';

/** Never cached, and the address we send the browser to is not leaked onward. */
function away(location: string) {
  return new NextResponse(null, {
    status: 302,
    headers: {
      Location: location,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

/**
 * GET /api/genesis/sso?return=<Genesis app login page>
 *
 * "Sign in with Closer". Sends a signed-in Closer user back to the
 * Genesis app with a one-minute, single-use sign-in note; see
 * `lib/genesis/sso.ts`. Someone not signed in goes through the Closer
 * login first and comes back here.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const returnUrl = safeReturnUrl(searchParams.get('return'));
  if (!returnUrl) {
    // Never redirect to an address that is not on the list.
    return NextResponse.json(
      { error: 'This address is not a Genesis app allowed to sign in with Closer.' },
      { status: 400 }
    );
  }

  const session = await getSessionUser();
  if (!session.ok) {
    const back = `${SSO_PATH}?return=${encodeURIComponent(returnUrl)}`;
    return relativeRedirect(`/login?next=${encodeURIComponent(back)}`);
  }

  const limit = checkRateLimit(`genesis-sso:${session.user.id}`, RATE_LIMITS.genesisLogin);
  if (!limit.success) return rateLimitResponse(limit);

  const secret = genesisSsoSecret();
  if (!secret) return away(withFailure(returnUrl, 'not_configured'));

  // Only a confirmed Closer email may stand in for a Genesis password.
  const { email, email_confirmed_at: confirmed } = session.user;
  if (!email || !confirmed) return away(withFailure(returnUrl, 'email_unconfirmed'));

  return away(withNote(returnUrl, crmSignInNote(secret, email, await crmIdentity())));
}
