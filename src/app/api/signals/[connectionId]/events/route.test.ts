import { beforeEach, describe, expect, it, vi } from 'vitest';

import leadFixture from '../../../../../../docs/signals-contract/lead-qualified.request.json';
import { signBody } from '@/lib/signals/signature';

const secret = 'c'.repeat(64);
const connectionId = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const contactId = '0b7f6a52-3c1d-4e8a-9f20-5d6c7b8a9e01';

const mocks = vi.hoisted(() => ({
  findConnectionById: vi.fn(),
  receiveLead: vi.fn(),
}));

vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: () => ({}) }));
vi.mock('@/lib/signals/store', () => ({
  findConnectionById: mocks.findConnectionById,
}));
vi.mock('@/lib/signals/inbound', () => ({ receiveLead: mocks.receiveLead }));

import { POST } from './route';

const body = JSON.stringify(leadFixture);

function send(
  raw: string,
  options: { signature?: string | null; connection?: string } = {}
) {
  const headers = new Headers({ 'content-type': 'application/json' });
  const signature =
    options.signature === undefined ? signBody(secret, raw) : options.signature;
  if (signature !== null) headers.set('x-signature', signature);
  const id = options.connection ?? connectionId;
  return POST(
    new Request(`https://x.test/api/signals/${id}/events`, {
      method: 'POST',
      headers,
      body: raw,
    }),
    { params: Promise.resolve({ connectionId: id }) }
  );
}

beforeEach(() => {
  mocks.findConnectionById.mockResolvedValue({
    id: connectionId,
    accountId: 'account-1',
    webhookSecret: secret,
  });
  mocks.receiveLead.mockResolvedValue({
    contactId,
    kind: 'sourced',
    created: true,
    replayed: false,
  });
});

describe('POST /api/signals/{connectionId}/events — signature', () => {
  it('files a correctly signed lead and answers with the two ids', async () => {
    const res = await send(body);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      contact_id: contactId,
      company_id: null,
    });
    expect(mocks.receiveLead).toHaveBeenCalledWith(
      {},
      'account-1',
      expect.objectContaining({
        signalId: leadFixture.id,
        author: 'Priya Raman',
        email: 'priya.raman@northwind.example',
      })
    );
  });

  it('accepts the sha256= prefix', async () => {
    const res = await send(body, {
      signature: `sha256=${signBody(secret, body)}`,
    });

    expect(res.status).toBe(200);
  });

  it('refuses a request with no signature, and files nothing', async () => {
    const res = await send(body, { signature: null });

    expect(res.status).toBe(401);
    expect(mocks.receiveLead).not.toHaveBeenCalled();
  });

  it('refuses a signature made with another secret', async () => {
    const res = await send(body, { signature: signBody('d'.repeat(64), body) });

    expect(res.status).toBe(401);
    expect(mocks.receiveLead).not.toHaveBeenCalled();
  });

  it('refuses a body that was changed after it was signed', async () => {
    const res = await send(body.replace('Priya', 'Mallory'), {
      signature: signBody(secret, body),
    });

    expect(res.status).toBe(401);
    expect(mocks.receiveLead).not.toHaveBeenCalled();
  });
});

describe('POST /api/signals/{connectionId}/events — Signals not turned on', () => {
  it('answers 401 for an unknown connection, the same as a bad signature', async () => {
    mocks.findConnectionById.mockResolvedValue(null);

    const res = await send(body);

    expect(res.status).toBe(401);
    expect(mocks.receiveLead).not.toHaveBeenCalled();
  });

  it('does not look up a connection id that is not an id', async () => {
    const res = await send(body, { connection: 'events' });

    expect(res.status).toBe(401);
    expect(mocks.findConnectionById).not.toHaveBeenCalled();
  });
});

describe('POST /api/signals/{connectionId}/events — idempotency and bodies', () => {
  it('answers a repeat of the same signal with the same ids', async () => {
    const first = await send(body);
    mocks.receiveLead.mockResolvedValue({
      contactId,
      kind: 'sourced',
      created: false,
      replayed: true,
    });
    const second = await send(body);

    expect(second.status).toBe(200);
    expect(await second.json()).toEqual(await first.json());
  });

  it('answers an existing contact the same way: the ids, nothing about the kind', async () => {
    mocks.receiveLead.mockResolvedValue({
      contactId,
      kind: 'influenced',
      created: false,
      replayed: false,
    });

    const res = await send(body);

    expect(await res.json()).toEqual({
      contact_id: contactId,
      company_id: null,
    });
  });

  it('acknowledges an event it does not handle and files nothing', async () => {
    const other = JSON.stringify({ event: 'lead.erased', id: 'sig_1' });

    const res = await send(other);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ignored: true, event: 'lead.erased' });
    expect(mocks.receiveLead).not.toHaveBeenCalled();
  });

  it('refuses a signed body that is not JSON, has no event, or has no signal id', async () => {
    const noId = JSON.stringify({ event: 'lead.qualified', author: 'A B' });

    expect((await send('nope')).status).toBe(400);
    expect((await send('{}')).status).toBe(400);
    expect((await send(noId)).status).toBe(400);
    expect(mocks.receiveLead).not.toHaveBeenCalled();
  });

  it('answers 500 without detail when filing fails, so the sender retries', async () => {
    mocks.receiveLead.mockRejectedValue(new Error('relation is on fire'));

    const res = await send(body);

    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('fire');
  });
});
