// ============================================================
// Inbound signature for Closer Signals — pure, no I/O.
//
// Closer Signals signs every request it sends us with the account's
// webhook secret: `X-Signature` is the hex HMAC-SHA256 of the raw
// request body. This is deliberately NOT the `X-Wacrm-Signature`
// scheme in `src/lib/webhooks/sign.ts` — that one is for webhooks we
// SEND, and carries a timestamp. This one is for requests we RECEIVE,
// and its format is fixed by the signals service's contract.
//
// The signature covers the exact bytes received. Always verify the raw
// body text, never a re-serialised object: `JSON.stringify(JSON.parse
// (body))` is not guaranteed to reproduce the original bytes.
//
// There is no timestamp, so a captured request can be replayed. Both
// inbound routes are idempotent on the signal id, which makes a replay
// a no-op rather than a duplicate.
// ============================================================

import { createHmac, timingSafeEqual } from 'node:crypto';

export const SIGNATURE_HEADER = 'x-signature';

/** Some senders prefix the digest; accept it either way. */
const PREFIX = 'sha256=';

/** Hex HMAC-SHA256 of `rawBody`. Exposed so tests can sign fixtures. */
export function signBody(secret: string, rawBody: string): string {
  return createHmac('sha256', secret).update(rawBody).digest('hex');
}

/**
 * True iff `header` is the signature of `rawBody` under `secret`.
 * Constant-time on the digest; a malformed header is simply false.
 */
export function isValidSignature(
  secret: string,
  rawBody: string,
  header: string | null | undefined
): boolean {
  const given = (header ?? '').trim().toLowerCase();
  const hex = given.startsWith(PREFIX) ? given.slice(PREFIX.length) : given;
  if (!/^[0-9a-f]{64}$/.test(hex)) return false;
  return timingSafeEqual(
    Buffer.from(hex, 'hex'),
    Buffer.from(signBody(secret, rawBody), 'hex')
  );
}
