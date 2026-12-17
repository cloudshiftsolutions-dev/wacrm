import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  account: null as null | { userId: string; accountId: string; role: string },
  profile: null as null | { full_name: string | null },
  whatsapp: null as null | { phone_number_id: string | null },
}));

vi.mock('@/lib/auth/account', () => ({
  getCurrentAccount: async () => {
    if (!h.account) throw new Error('no session');
    const table = (row: unknown) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }),
    });
    return {
      ...h.account,
      supabase: { from: (name: string) => table(name === 'profiles' ? h.profile : h.whatsapp) },
    };
  },
}));

import { crmIdentity } from './identity';

beforeEach(() => {
  h.account = { userId: 'u1', accountId: 'acc-1', role: 'owner' };
  h.profile = { full_name: '  Asha  ' };
  h.whatsapp = { phone_number_id: 'wa-akg:shop-session' };
});

describe('crmIdentity', () => {
  it('names the role, the account and the gateway session', async () => {
    expect(await crmIdentity()).toEqual({
      name: 'Asha',
      crm_role: 'owner',
      crm_account: 'acc-1',
      wa_session: 'shop-session',
    });
  });

  it('leaves the session out for a Cloud API number or no connection', async () => {
    h.whatsapp = { phone_number_id: '123456789012345' };
    expect(await crmIdentity()).not.toHaveProperty('wa_session');
    h.whatsapp = null;
    expect(await crmIdentity()).not.toHaveProperty('wa_session');
  });

  it('leaves the name out when there is none', async () => {
    h.profile = { full_name: null };
    expect(await crmIdentity()).not.toHaveProperty('name');
  });

  it('is empty when the account cannot be read', async () => {
    h.account = null;
    expect(await crmIdentity()).toEqual({});
  });
});
