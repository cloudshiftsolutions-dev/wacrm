import type { SupabaseClient } from '@supabase/supabase-js'

import { isWaAkgPhoneNumberId } from './wa-akg-id'

/**
 * Template ids for templates kept only in the CRM, for accounts on the
 * WA-AKG gateway. They never go to Meta, so they need no review.
 */
export const GATEWAY_TEMPLATE_ID_PREFIX = 'wa-akg-'

export function isGatewayTemplateId(metaTemplateId: string | null | undefined): boolean {
  return typeof metaTemplateId === 'string' && metaTemplateId.startsWith(GATEWAY_TEMPLATE_ID_PREFIX)
}

/** True when the account sends WhatsApp through the WA-AKG gateway. */
export async function accountUsesWaAkg(
  supabase: SupabaseClient,
  accountId: string,
): Promise<boolean> {
  const { data } = await supabase
    .from('whatsapp_config')
    .select('phone_number_id')
    .eq('account_id', accountId)
    .maybeSingle()
  return isWaAkgPhoneNumberId(data?.phone_number_id)
}
