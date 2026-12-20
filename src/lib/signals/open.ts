/**
 * Where a member lands in Closer Signals: `<url>/open#token=<token>`.
 *
 * The token goes in the fragment. Browsers never send the fragment to
 * a server, so the token stays out of access logs, proxies and the
 * Referer header; the Signals page reads it from `location.hash`.
 */
export function signalsOpenUrl(baseUrl: string, token: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  return `${base}/open#token=${encodeURIComponent(token)}`;
}
