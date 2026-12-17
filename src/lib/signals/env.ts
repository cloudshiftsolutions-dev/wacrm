/**
 * The one Closer Signals setting that belongs to the deployment rather
 * than to an account: where the signals service lives. Everything else
 * (the webhook secret, the signing key) is per account, in
 * `signals_config`.
 */

/** Base URL of Closer Signals, or null when this deployment has none. */
export function signalsUrl(
  env: NodeJS.ProcessEnv = process.env
): string | null {
  const raw = env.SIGNALS_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.href.replace(/\/+$/, '');
  } catch {
    return null;
  }
}
