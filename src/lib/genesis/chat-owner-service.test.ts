import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chatOwnerToken, genesisHasChat } from './chat-owner-service';

const SECRET = 's'.repeat(40);
const fetchMock = vi.fn();

function answer(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

beforeEach(() => {
  vi.stubEnv('GENESIS_API_URL', 'https://genesis.example.com/');
  vi.stubEnv('GENESIS_SSO_SECRET', SECRET);
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  fetchMock.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('chatOwnerToken', () => {
  it('is a one-minute HS256 token for the chat-owner route', () => {
    const now = Date.UTC(2026, 0, 1);
    const [header, payload, signature] = chatOwnerToken(SECRET, now).split('.');
    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({
      alg: 'HS256',
      typ: 'JWT',
    });
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    expect(claims).toEqual({
      iss: 'wacrm',
      aud: 'genesis-chat-owner',
      iat: now / 1000,
      exp: now / 1000 + 60,
    });
    expect(signature).toBe(
      createHmac('sha256', SECRET).update(`${header}.${payload}`).digest('base64url')
    );
  });
});

describe('genesisHasChat', () => {
  it('is true only when routing is on and Genesis owns the chat', async () => {
    fetchMock.mockResolvedValueOnce(answer({ owner: 'genesis', routing_enabled: true }));
    expect(await genesisHasChat({ phone: '919800002222' })).toBe(true);

    fetchMock.mockResolvedValueOnce(answer({ owner: 'crm', routing_enabled: true }));
    expect(await genesisHasChat({ phone: '919800002222' })).toBe(false);

    fetchMock.mockResolvedValueOnce(answer({ owner: 'genesis', routing_enabled: false }));
    expect(await genesisHasChat({ phone: '919800002222' })).toBe(false);
  });

  it('asks Genesis to wait for its own turn on this message, with a signed token', async () => {
    fetchMock.mockResolvedValueOnce(answer({ owner: 'crm', routing_enabled: true }));
    await genesisHasChat({ phone: ' +919800002222 ', messageId: 'ABC123' });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const asked = new URL(url);
    expect(asked.origin + asked.pathname).toBe('https://genesis.example.com/crm/chat-owner');
    expect(asked.searchParams.get('phone')).toBe('+919800002222');
    expect(asked.searchParams.get('message_id')).toBe('ABC123');
    expect(asked.searchParams.get('wait')).toBe('1');
    expect((init.headers as Record<string, string>).Authorization).toMatch(/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
  });

  it('lets the CRM reply when Genesis fails, is missing the route, or answers oddly', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    expect(await genesisHasChat({ phone: '919800002222' })).toBe(false);

    fetchMock.mockResolvedValueOnce(answer({ detail: 'Not Found' }, 404));
    expect(await genesisHasChat({ phone: '919800002222' })).toBe(false);

    fetchMock.mockResolvedValueOnce(answer({ detail: 'boom' }, 500));
    expect(await genesisHasChat({ phone: '919800002222' })).toBe(false);

    fetchMock.mockResolvedValueOnce(new Response('not json', { status: 200 }));
    expect(await genesisHasChat({ phone: '919800002222' })).toBe(false);
  });

  it('does not call Genesis when it is not set up, or there is no phone', async () => {
    expect(await genesisHasChat({ phone: '  ' })).toBe(false);

    vi.stubEnv('GENESIS_SSO_SECRET', 'too-short');
    expect(await genesisHasChat({ phone: '919800002222' })).toBe(false);

    vi.stubEnv('GENESIS_SSO_SECRET', SECRET);
    vi.stubEnv('GENESIS_API_URL', '');
    expect(await genesisHasChat({ phone: '919800002222' })).toBe(false);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
