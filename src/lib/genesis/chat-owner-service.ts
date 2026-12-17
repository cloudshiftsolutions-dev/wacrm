import { createHmac } from 'node:crypto';
import { genesisBaseUrl, genesisSsoSecret } from './env';

/**
 * Server-to-server question to Genesis: who answers this customer's chat?
 *
 * Genesis and the CRM share one WhatsApp number. With Genesis's enquiry
 * routing on, a chat belongs either to the CRM (its AI and the team) or to
 * the Genesis sales agent. The CRM's AI asks before it replies, so the two
 * never answer the same message.
 *
 * Genesis may still be deciding about this very message when we ask (it
 * waits a few seconds for more messages, then judges whether an order has
 * started), so the request asks it to answer once that turn has finished.
 */

const TOKEN_SECONDS = 60;
/** Genesis caps its own wait at about 12 s; leave room for the round trip. */
const REQUEST_TIMEOUT_MS = 16_000;

/** A one-minute HS256 token for Genesis's GET /crm/chat-owner. */
export function chatOwnerToken(secret: string, now = Date.now()): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const iat = Math.floor(now / 1000);
  const unsigned = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({
    iss: 'wacrm',
    aud: 'genesis-chat-owner',
    iat,
    exp: iat + TOKEN_SECONDS,
  })}`;
  return `${unsigned}.${createHmac('sha256', secret).update(unsigned).digest('base64url')}`;
}

/**
 * True when Genesis has this chat and the CRM's AI must stay silent.
 *
 * False in every other case, including when Genesis is not set up for
 * this deployment, its routing is off, it cannot be reached or it answers
 * with something unexpected: a customer should get a reply from the CRM
 * rather than from nobody.
 */
export async function genesisHasChat({
  phone,
  messageId,
}: {
  phone: string;
  /** The inbound message we are about to answer, so Genesis can wait for its own turn on it. */
  messageId?: string;
}): Promise<boolean> {
  const baseUrl = genesisBaseUrl();
  const secret = genesisSsoSecret();
  if (!baseUrl || !secret || !phone.trim()) return false;

  const query = new URLSearchParams({ phone: phone.trim(), wait: '1' });
  if (messageId) query.set('message_id', messageId);

  try {
    const res = await fetch(`${baseUrl}/crm/chat-owner?${query}`, {
      headers: { Authorization: `Bearer ${chatOwnerToken(secret)}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    });
    if (!res.ok) {
      // 404 is an older Genesis without this route, or one with no secret set.
      if (res.status !== 404) {
        console.warn(`[genesis chat owner] Genesis answered ${res.status}; the CRM AI will reply.`);
      }
      return false;
    }
    const body = (await res.json()) as { owner?: unknown; routing_enabled?: unknown };
    return body.routing_enabled === true && body.owner === 'genesis';
  } catch (err) {
    console.warn('[genesis chat owner] could not ask Genesis; the CRM AI will reply:', err);
    return false;
  }
}
