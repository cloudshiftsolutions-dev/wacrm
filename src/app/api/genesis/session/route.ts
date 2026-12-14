import { NextResponse } from 'next/server';
import {
  callGenesis,
  clearToken,
  genesisContext,
  genesisError,
  readToken,
  saveToken,
} from '@/lib/genesis/server';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';

const unreachable = () =>
  genesisError('unreachable', 'Genesis did not answer. Try again in a moment.', 502);

/** Who is signed in to Genesis. */
export async function GET() {
  const ctx = await genesisContext();
  if (!ctx.ok) return ctx.response;
  const token = await readToken(ctx.userId);
  if (!token) return genesisError('genesis_session', 'Sign in to Genesis.', 401);

  const res = await callGenesis(ctx.baseUrl, '/oms/auth/me', { token });
  if (!res) return unreachable();
  if (res.status === 401) {
    await clearToken();
    return genesisError('genesis_session', 'Your Genesis session has ended.', 401);
  }
  if (!res.ok) return unreachable();
  return NextResponse.json(await res.json());
}

/** Sign in with a Genesis staff account. */
export async function POST(request: Request) {
  const ctx = await genesisContext();
  if (!ctx.ok) return ctx.response;
  const limit = checkRateLimit(`genesis-login:${ctx.userId}`, RATE_LIMITS.genesisLogin);
  if (!limit.success) return rateLimitResponse(limit);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const { email, password, business } = body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    return NextResponse.json({ detail: 'Enter your email and password.' }, { status: 400 });
  }

  const res = await callGenesis(ctx.baseUrl, '/oms/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email,
      password,
      ...(typeof business === 'string' && business ? { business } : {}),
    }),
  });
  if (!res) return unreachable();
  const data = await res.json().catch(() => null);
  // 401 wrong password, 409 same login in two businesses, 429 locked: as Genesis says it.
  if (!res.ok) return NextResponse.json(data ?? {}, { status: res.status });
  if (typeof data?.access_token !== 'string') return unreachable();

  await saveToken(ctx.userId, data.access_token, String(data.expires_at ?? ''));
  return NextResponse.json({ ok: true });
}

export async function DELETE() {
  await clearToken();
  return NextResponse.json({ ok: true });
}
