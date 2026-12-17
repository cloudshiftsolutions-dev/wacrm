import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
  writes: [] as Array<{ op: string; values?: Record<string, unknown> }>,
  failRead: false,
}));

vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    from: () => {
      const builder = {
        select: () => builder,
        eq: () => builder,
        maybeSingle: async () =>
          state.failRead
            ? { data: null, error: { message: 'down' } }
            : { data: state.row, error: null },
        single: async () => ({ data: state.row, error: null }),
        insert: (values: Record<string, unknown>) => {
          state.writes.push({ op: 'insert', values });
          state.row = {
            id: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
            created_at: '2027-01-01T00:00:00+00:00',
            rotated_at: null,
            ...values,
          };
          return builder;
        },
        update: (values: Record<string, unknown>) => {
          state.writes.push({ op: 'update', values });
          state.row = { ...state.row, ...values };
          return builder;
        },
        delete: () => {
          state.writes.push({ op: 'delete' });
          state.row = null;
          return { eq: async () => ({ error: null }) };
        },
      };
      return builder;
    },
  }),
}));

import { decrypt } from '@/lib/whatsapp/encryption';
import {
  disableSignals,
  enableSignals,
  findConnectionByAccount,
  findConnectionById,
  getSignalsStatus,
  getSigningKey,
} from './store';
import { publicKeyOf } from './token';

const accountId = '0b7f6a52-3c1d-4e8a-9f20-5d6c7b8a9e01';
const connectionId = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

beforeEach(() => {
  state.row = null;
  state.writes = [];
  state.failRead = false;
});

describe('an account that has not turned Signals on', () => {
  it('has no connection, no key and a disabled status, and nothing throws', async () => {
    expect(await findConnectionByAccount(accountId)).toBeNull();
    expect(await findConnectionById(connectionId)).toBeNull();
    expect(await getSigningKey(accountId)).toBeNull();
    expect(await getSignalsStatus(accountId)).toEqual({
      enabled: false,
      connectionId: null,
      webhookPath: null,
      issuer: null,
      publicKey: null,
      createdAt: null,
      rotatedAt: null,
    });
  });
});

describe('enableSignals', () => {
  it('creates a secret and a key pair, and stores both secrets encrypted', async () => {
    const { status, webhookSecret } = await enableSignals(accountId, 'user-1');
    const stored = state.writes[0].values as Record<string, string>;

    expect(webhookSecret).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.webhook_secret).not.toContain(webhookSecret);
    expect(decrypt(stored.webhook_secret)).toBe(webhookSecret);
    expect(stored.private_key).not.toContain('PRIVATE KEY');
    expect(publicKeyOf(decrypt(stored.private_key))).toBe(stored.public_key);
    expect(stored.created_by).toBe('user-1');
    expect(status).toMatchObject({
      enabled: true,
      connectionId,
      webhookPath: `/api/signals/${connectionId}/events`,
      issuer: `urn:closer:account:${accountId}`,
      publicKey: stored.public_key,
    });
    expect(JSON.stringify(status)).not.toContain(webhookSecret);
  });

  it('gives the inbound routes the plaintext secret and the token route the key', async () => {
    const { webhookSecret } = await enableSignals(accountId, 'user-1');

    expect(await findConnectionByAccount(accountId)).toEqual({
      id: connectionId,
      accountId,
      webhookSecret,
    });
    expect(await getSigningKey(accountId)).toContain('BEGIN PRIVATE KEY');
  });

  it('rotates only the secret the second time, keeping the id and the key', async () => {
    const first = await enableSignals(accountId, 'user-1');
    const keyBefore = await getSigningKey(accountId);

    const second = await enableSignals(accountId, 'user-2');

    expect(state.writes.map((write) => write.op)).toEqual(['insert', 'update']);
    expect(Object.keys(state.writes[1].values ?? {}).sort()).toEqual([
      'rotated_at',
      'webhook_secret',
    ]);
    expect(second.webhookSecret).not.toBe(first.webhookSecret);
    expect(second.status.connectionId).toBe(first.status.connectionId);
    expect(second.status.publicKey).toBe(first.status.publicKey);
    expect(second.status.rotatedAt).not.toBeNull();
    expect(await getSigningKey(accountId)).toBe(keyBefore);
    expect((await findConnectionByAccount(accountId))?.webhookSecret).toBe(
      second.webhookSecret
    );
  });
});

describe('a connection that is broken or gone', () => {
  it('is treated as absent when its secrets no longer decrypt', async () => {
    await enableSignals(accountId, 'user-1');
    state.row = {
      ...state.row,
      webhook_secret: 'garbage',
      private_key: 'garbage',
    };

    expect(await findConnectionByAccount(accountId)).toBeNull();
    expect(await getSigningKey(accountId)).toBeNull();
  });

  it('is absent after it is turned off', async () => {
    await enableSignals(accountId, 'user-1');
    await disableSignals(accountId);

    expect(await findConnectionByAccount(accountId)).toBeNull();
    expect((await getSignalsStatus(accountId)).enabled).toBe(false);
  });

  it('surfaces a database failure instead of reading it as "not enabled"', async () => {
    state.failRead = true;

    await expect(getSignalsStatus(accountId)).rejects.toThrow(
      'Signals configuration could not be read'
    );
  });
});
