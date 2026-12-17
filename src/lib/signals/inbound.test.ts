import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api/v1/contacts', () => ({
  resolveAuditUserId: vi.fn(async () => 'owner-1'),
}));

import { attachSignalToDeal, receiveLead } from './inbound';

const accountId = 'account-1';
const lead = {
  signalId: 'sig_1',
  author: 'Priya Raman',
  email: 'priya@northwind.example',
  phone: null,
  company: 'Northwind',
  url: 'https://example.test/post',
  platform: 'linkedin',
  snippet: null,
};

function dbReturning(data: unknown, error: { message: string } | null = null) {
  const rpc = vi.fn(async () => ({ data, error }));
  return { db: { rpc } as unknown as SupabaseClient, rpc };
}

describe('receiveLead', () => {
  it('files the lead in one call, attributed to the account owner', async () => {
    const { db, rpc } = dbReturning({
      contact_id: 'contact-1',
      kind: 'sourced',
      created: true,
      replayed: false,
    });

    const outcome = await receiveLead(db, accountId, lead);

    expect(rpc).toHaveBeenCalledWith('signals_receive_lead', {
      p_account_id: accountId,
      p_user_id: 'owner-1',
      p_signal_id: 'sig_1',
      p_name: 'Priya Raman',
      p_email: 'priya@northwind.example',
      p_phone: null,
      p_company: 'Northwind',
      p_referral: {
        source: 'closer_signals',
        signal_id: 'sig_1',
        platform: 'linkedin',
        url: 'https://example.test/post',
      },
    });
    expect(outcome).toEqual({
      contactId: 'contact-1',
      kind: 'sourced',
      created: true,
      replayed: false,
    });
  });

  it('reports an existing contact as influenced, and a repeat as replayed', async () => {
    const existing = await receiveLead(
      dbReturning({
        contact_id: 'c',
        kind: 'influenced',
        created: false,
        replayed: false,
      }).db,
      accountId,
      lead
    );
    const repeat = await receiveLead(
      dbReturning({
        contact_id: 'c',
        kind: 'sourced',
        created: false,
        replayed: true,
      }).db,
      accountId,
      lead
    );

    expect(existing).toMatchObject({ kind: 'influenced', created: false });
    expect(repeat).toMatchObject({ kind: 'sourced', replayed: true });
  });

  it('fails when the database does, or answers with no contact', async () => {
    await expect(
      receiveLead(dbReturning(null, { message: 'boom' }).db, accountId, lead)
    ).rejects.toThrow('The lead could not be filed');
    await expect(
      receiveLead(dbReturning({ kind: 'sourced' }).db, accountId, lead)
    ).rejects.toThrow('The lead could not be filed');
  });
});

describe('attachSignalToDeal', () => {
  it('links within one account and returns the kind the link has', async () => {
    const { db, rpc } = dbReturning('influenced');

    expect(await attachSignalToDeal(db, accountId, 'deal-1', 'sig_2')).toBe(
      'influenced'
    );
    expect(rpc).toHaveBeenCalledWith('signals_attach_deal', {
      p_account_id: accountId,
      p_deal_id: 'deal-1',
      p_signal_id: 'sig_2',
    });
    expect(
      await attachSignalToDeal(
        dbReturning('sourced').db,
        accountId,
        'deal-1',
        'sig_1'
      )
    ).toBe('sourced');
  });

  it('answers null for a deal that is not in the account', async () => {
    expect(
      await attachSignalToDeal(
        dbReturning(null).db,
        accountId,
        'deal-x',
        'sig_2'
      )
    ).toBeNull();
  });

  it('fails when the database does', async () => {
    await expect(
      attachSignalToDeal(
        dbReturning(null, { message: 'boom' }).db,
        accountId,
        'd',
        's'
      )
    ).rejects.toThrow('The signal could not be attached');
  });
});
