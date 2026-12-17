import { describe, it, expect } from 'vitest'
import { dealPayload, newDealRow } from './deal-row'

const values = {
  title: '  Asha - 40 chairs ',
  value: '12500',
  contactId: 'contact-1',
  pipelineId: 'pipe-1',
  stageId: 'stage-1',
  assignedTo: '',
  notes: ' wants delivery by Friday ',
  expectedCloseDate: '',
}

describe('deal form row', () => {
  it('builds an open deal for the chosen contact, owned by the saver', () => {
    const row = newDealRow(dealPayload(values), { userId: 'user-1', accountId: 'acct-1' })
    expect(row).toEqual({
      title: 'Asha - 40 chairs',
      value: 12500,
      currency: 'INR',
      contact_id: 'contact-1',
      pipeline_id: 'pipe-1',
      stage_id: 'stage-1',
      assigned_to: null,
      notes: 'wants delivery by Friday',
      expected_close_date: null,
      user_id: 'user-1',
      account_id: 'acct-1',
      status: 'open',
    })
  })

  it('reads an empty or non-numeric amount as 0', () => {
    expect(dealPayload({ ...values, value: '' }).value).toBe(0)
    expect(dealPayload({ ...values, value: 'abc' }).value).toBe(0)
  })
})
