// ============================================================
// The two things Closer Signals asks of us: file a qualified lead,
// and attach a signal to an existing deal.
//
// Both are one call to a SQL function from migration 076, because
// each has to be one transaction: find-or-create the contact, record
// the signal, and link the open deals, all or nothing, serialised per
// signal. The attribution rules themselves live in that migration.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { resolveAuditUserId } from '@/lib/api/v1/contacts';
import { referralOf, type LeadQualified } from './events';

export class SignalsInboundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SignalsInboundError';
  }
}

export interface LeadOutcome {
  contactId: string;
  /** `sourced` for a contact this signal created, else `influenced`. */
  kind: 'sourced' | 'influenced';
  created: boolean;
  /** True when this signal id had already been filed. */
  replayed: boolean;
}

export async function receiveLead(
  db: SupabaseClient,
  accountId: string,
  lead: LeadQualified
): Promise<LeadOutcome> {
  // A request from Signals has no logged-in user, so the new contact
  // is attributed the way every other machine-made contact is.
  const auditUserId = await resolveAuditUserId(db, accountId);

  const { data, error } = await db.rpc('signals_receive_lead', {
    p_account_id: accountId,
    p_user_id: auditUserId,
    p_signal_id: lead.signalId,
    p_name: lead.author,
    p_email: lead.email,
    p_phone: lead.phone,
    p_company: lead.company,
    p_referral: referralOf(lead),
  });

  const outcome = data as {
    contact_id?: unknown;
    kind?: unknown;
    created?: unknown;
    replayed?: unknown;
  } | null;

  if (error || !outcome || typeof outcome.contact_id !== 'string') {
    console.error('[signals] lead could not be filed:', error?.message);
    throw new SignalsInboundError('The lead could not be filed');
  }

  return {
    contactId: outcome.contact_id,
    kind: outcome.kind === 'sourced' ? 'sourced' : 'influenced',
    created: outcome.created === true,
    replayed: outcome.replayed === true,
  };
}

/**
 * Link a signal to a deal as influenced. Returns the kind the link now
 * has (`sourced` when that signal is already the deal's source), or
 * null when the deal is not in this account.
 */
export async function attachSignalToDeal(
  db: SupabaseClient,
  accountId: string,
  dealId: string,
  signalId: string
): Promise<'sourced' | 'influenced' | null> {
  const { data, error } = await db.rpc('signals_attach_deal', {
    p_account_id: accountId,
    p_deal_id: dealId,
    p_signal_id: signalId,
  });
  if (error) {
    console.error('[signals] attach failed:', error.message);
    throw new SignalsInboundError('The signal could not be attached');
  }
  if (data === 'sourced' || data === 'influenced') return data;
  return null;
}
