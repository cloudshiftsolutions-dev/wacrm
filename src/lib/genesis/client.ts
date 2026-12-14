/** Browser client for the Genesis screens. Talks to this app's /api/genesis only. */

export class GenesisError extends Error {
  constructor(
    public status: number,
    public code: string | null,
    message: string,
    /** Set when one login works for several businesses and one must be chosen. */
    public businesses: { id: string; name: string }[] = []
  ) {
    super(message);
    this.name = 'GenesisError';
  }
}

/** Fired when Genesis or the CRM no longer accepts the session. */
export const SESSION_ENDED_EVENT = 'genesis:session-ended';

type ErrorBody = {
  code?: string;
  error?: string;
  detail?:
    | string
    | { msg: string; loc?: (string | number)[] }[]
    | {
        message?: string;
        problems?: { message?: string }[];
        businesses?: { id: string; name: string }[];
      };
};

/** Genesis reports errors as text, a validation list, or a message with problems. */
export function errorMessage(body: ErrorBody | null, status: number): string {
  const detail = body?.detail;
  if (typeof detail === 'string' && detail) return detail;
  if (Array.isArray(detail) && detail.length > 0) {
    return detail.map((d) => `${d.loc?.at(-1) ?? ''} ${d.msg}`.trim()).join(' · ');
  }
  if (detail && !Array.isArray(detail) && typeof detail === 'object' && detail.message) {
    return [detail.message, ...(detail.problems ?? []).map((p) => p.message)]
      .filter(Boolean)
      .join(' · ');
  }
  return body?.error || `Request failed (${status})`;
}

async function request(
  url: string,
  init: { method?: string; body?: unknown; signal?: AbortSignal }
): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method ?? 'GET',
      headers: init.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: init.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new GenesisError(0, 'offline', 'Could not connect. Check your internet and try again.');
  }
  if (res.ok) return res;
  const body = (await res.json().catch(() => null)) as ErrorBody | null;
  const code = body?.code ?? null;
  if (code === 'genesis_session' || code === 'crm_session') {
    window.dispatchEvent(new Event(SESSION_ENDED_EVENT));
  }
  const detail = body?.detail;
  const businesses =
    detail && typeof detail === 'object' && !Array.isArray(detail) ? detail.businesses : undefined;
  throw new GenesisError(res.status, code, errorMessage(body, res.status), businesses ?? []);
}

/** `path` is relative to Genesis's /oms, for example "/orders?page=2". */
export async function genesis<T>(
  path: string,
  init: { method?: string; body?: unknown; signal?: AbortSignal } = {}
): Promise<T> {
  return (await (await request(`/api/genesis/oms${path}`, init)).json()) as T;
}

export async function genesisBlob(path: string): Promise<Blob> {
  return (await request(`/api/genesis/oms${path}`, {})).blob();
}

export async function genesisSession<T>(
  method: 'GET' | 'POST' | 'DELETE',
  body?: unknown
): Promise<T> {
  return (await (await request('/api/genesis/session', { method, body })).json()) as T;
}

export const orderPath = (id: string) => `/orders/${encodeURIComponent(id)}`;
export const orderHref = (id: string) => `/genesis${orderPath(id)}`;
