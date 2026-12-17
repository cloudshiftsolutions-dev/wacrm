import { APP_CURRENCY } from '@/lib/currency'

/** The deal form's fields, as typed. */
export interface DealFormValues {
  title: string
  value: string
  contactId: string
  pipelineId: string
  stageId: string
  assignedTo: string
  notes: string
  expectedCloseDate: string
}

/** The columns the deal form writes, for a new deal or an edit. */
export function dealPayload(v: DealFormValues) {
  return {
    title: v.title.trim(),
    value: parseFloat(v.value) || 0,
    // Always rupees: this deployment trades in one currency.
    currency: APP_CURRENCY,
    contact_id: v.contactId,
    pipeline_id: v.pipelineId,
    stage_id: v.stageId,
    assigned_to: v.assignedTo || null,
    notes: v.notes.trim() || null,
    expected_close_date: v.expectedCloseDate || null,
  }
}

/**
 * The row for a new deal. A person saving the deal form is the only thing
 * that makes one: the inbox handshake button opens that form for the
 * chat's contact, and receiving a message never does.
 */
export function newDealRow(
  payload: ReturnType<typeof dealPayload>,
  owner: { userId: string; accountId: string },
) {
  return { ...payload, user_id: owner.userId, account_id: owner.accountId, status: 'open' as const }
}
