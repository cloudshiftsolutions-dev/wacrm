// ============================================================
// What Closer Signals asks of us: file a qualified lead, record a
// rescore, erase a lead, and attach a signal to an existing deal.
//
// Each is one call to a SQL function (migrations 076 and 077), because
// each has to be one transaction, serialised per signal. The rules
// themselves live in those migrations.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { resolveAuditUserId } from '@/lib/api/v1/contacts';
import {
  referralOf,
  type LeadErased,
  type LeadQualified,
  type LeadUpdated,
} from './events';

export class SignalsInboundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SignalsInboundError';
  }
}

/** The signal was erased. Filing it again would undo the erasure. */
export class SignalErasedError extends Error {
  constructor() {
    super('This signal was erased');
    this.name = 'SignalErasedError';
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
    p_outcome: lead.outcome,
    p_score: lead.score,
  });

  const outcome = data as {
    erased?: unknown;
    contact_id?: unknown;
    kind?: unknown;
    created?: unknown;
    replayed?: unknown;
  } | null;

  if (!error && outcome?.erased === true) throw new SignalErasedError();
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

export interface UpdateOutcome {
  /** The contact the signal filed, or null for a signal never filed. */
  contactId: string | null;
  /** False when this was not newer than the rescore already stored. */
  applied: boolean;
}

export async function updateLead(
  db: SupabaseClient,
  accountId: string,
  update: LeadUpdated
): Promise<UpdateOutcome> {
  const { data, error } = await db.rpc('signals_update_lead', {
    p_account_id: accountId,
    p_signal_id: update.signalId,
    p_outcome: update.outcome,
    p_score: update.score,
    p_rescored_at: update.rescoredAt,
  });
  const outcome = data as { contact_id?: unknown; applied?: unknown } | null;
  if (error || !outcome) {
    console.error('[signals] rescore could not be stored:', error?.message);
    throw new SignalsInboundError('The update could not be stored');
  }
  return {
    contactId:
      typeof outcome.contact_id === 'string' ? outcome.contact_id : null,
    applied: outcome.applied === true,
  };
}

export const ERASE_ACTIONS = ['deleted', 'redacted', 'kept', 'unknown'] as const;
export type EraseAction = (typeof ERASE_ACTIONS)[number];

export interface EraseOutcome {
  contactId: string | null;
  action: EraseAction;
}

export async function eraseLead(
  db: SupabaseClient,
  accountId: string,
  erased: LeadErased
): Promise<EraseOutcome> {
  const { data, error } = await db.rpc('signals_erase_lead', {
    p_account_id: accountId,
    p_signal_id: erased.signalId,
  });
  const outcome = data as { contact_id?: unknown; action?: unknown } | null;
  const action = ERASE_ACTIONS.find((a) => a === outcome?.action);
  if (error || !outcome || !action) {
    console.error('[signals] lead could not be erased:', error?.message);
    throw new SignalsInboundError('The lead could not be erased');
  }
  return {
    contactId:
      typeof outcome.contact_id === 'string' ? outcome.contact_id : null,
    action,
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
