/**
 * The two Genesis settings, read from the server environment. Kept apart
 * from `server.ts` so code that runs outside a request (the WhatsApp
 * webhook's AI reply) can read them without pulling in cookies.
 */

const SSO_SECRET_MIN_LENGTH = 32;

/** Base URL of the Genesis API, or null when this deployment has none. */
export function genesisBaseUrl(): string | null {
  const raw = process.env.GENESIS_API_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.href.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/** Secret shared with Genesis (its CRM_SSO_SECRET), or null when it is not set. */
export function genesisSsoSecret(): string | null {
  const secret = process.env.GENESIS_SSO_SECRET?.trim();
  return secret && secret.length >= SSO_SECRET_MIN_LENGTH ? secret : null;
}
