import { NextResponse } from 'next/server';
import {
  callGenesis,
  clearToken,
  genesisContext,
  genesisError,
  crmSignIn,
  omsPath,
  readSession,
} from '@/lib/genesis/server';

/** Pass a signed-in staff member's request to Genesis, which checks their role. */
async function handle(
  request: Request,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const ctx = await genesisContext();
  if (!ctx.ok) return ctx.response;

  const path = omsPath((await params).path, new URL(request.url).search);
  if (!path) return NextResponse.json({ detail: 'Not found' }, { status: 404 });

  const session = await readSession(ctx.userId);
  const crmToken = session ? null : await crmSignIn(ctx);
  const token = session?.token ?? (typeof crmToken === 'string' ? crmToken : null);
  if (!token) return genesisError('genesis_session', 'Sign in to Genesis.', 401);

  const body = request.method === 'GET' ? '' : await request.text();
  const send = (bearer: string) =>
    callGenesis(ctx.baseUrl, path, { method: request.method, token: bearer, body: body || undefined });
  let res = await send(token);
  // A CRM sign-in token that expired is renewed once. Genesis refused the
  // request with 401, so nothing was changed and sending it again is safe.
  if (res?.status === 401 && (session?.via ?? 'crm') === 'crm') {
    const renewed = await crmSignIn(ctx);
    if (typeof renewed === 'string') res = await send(renewed);
  }
  if (!res || (res.status >= 300 && res.status < 400)) {
    return genesisError(
      'unreachable',
      request.method === 'GET'
        ? 'Genesis did not answer. Try again in a moment.'
        : 'Genesis did not answer. Check whether the change was saved before trying again.',
      502
    );
  }
  if (res.status === 401) {
    await clearToken();
    return genesisError('genesis_session', 'Your Genesis session has ended.', 401);
  }

  const headers = new Headers();
  for (const name of ['content-type', 'content-disposition']) {
    const value = res.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new NextResponse(res.body, { status: res.status, headers });
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH };
