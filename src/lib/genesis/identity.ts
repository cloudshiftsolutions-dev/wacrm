import { getCurrentAccount } from '@/lib/auth/account';
import type { AccountRole } from '@/lib/auth/roles';
import { isWaAkgPhoneNumberId, waAkgSessionId } from '@/lib/whatsapp/wa-akg-id';

/**
 * What Closer tells Genesis about the person signing in, besides their
 * email. Genesis uses it to create a staff account for an owner or admin
 * of the business that shares its WhatsApp number.
 *
 * Every Closer user owns an account of their own from sign-up, so the
 * role alone proves nothing. `wa_session` is what ties a Closer account
 * to one Genesis shop: both are linked to the same WhatsApp gateway
 * session, and Closer does not let two accounts hold the same one.
 */
export type CrmIdentity = {
  name?: string;
  crm_role?: AccountRole;
  crm_account?: string;
  /** Gateway session of the account's WhatsApp connection; absent on the Cloud API or with none. */
  wa_session?: string;
};

/**
 * The signed-in user's identity claims. Empty when anything cannot be
 * read: Genesis then treats the person as it always has, by email only.
 */
export async function crmIdentity(): Promise<CrmIdentity> {
  try {
    const ctx = await getCurrentAccount();
    const [profile, whatsapp] = await Promise.all([
      ctx.supabase.from('profiles').select('full_name').eq('user_id', ctx.userId).maybeSingle(),
      ctx.supabase
        .from('whatsapp_config')
        .select('phone_number_id')
        .eq('account_id', ctx.accountId)
        .maybeSingle(),
    ]);
    const name = typeof profile.data?.full_name === 'string' ? profile.data.full_name.trim() : '';
    const phoneNumberId: unknown = whatsapp.data?.phone_number_id;
    return {
      ...(name ? { name: name.slice(0, 120) } : {}),
      crm_role: ctx.role,
      crm_account: ctx.accountId,
      ...(typeof phoneNumberId === 'string' && isWaAkgPhoneNumberId(phoneNumberId)
        ? { wa_session: waAkgSessionId(phoneNumberId) }
        : {}),
    };
  } catch {
    return {};
  }
}
