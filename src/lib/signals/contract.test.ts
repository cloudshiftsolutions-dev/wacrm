// The files in docs/signals-contract are what the Closer Signals
// service tests against. These tests hold this app to the same files,
// so the two sides cannot drift apart without one of them going red.
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

import attachRequest from '../../../docs/signals-contract/attach-to-deal.request.json';
import attachResponse from '../../../docs/signals-contract/attach-to-deal.response.json';
import dealsResponse from '../../../docs/signals-contract/deals-updated-since.response.json';
import leadRequest from '../../../docs/signals-contract/lead-qualified.request.json';
import leadResponse from '../../../docs/signals-contract/lead-qualified.response.json';
import erasedRequest from '../../../docs/signals-contract/lead-erased.request.json';
import erasedResponse from '../../../docs/signals-contract/lead-erased.response.json';
import updatedRequest from '../../../docs/signals-contract/lead-updated.request.json';
import updatedResponse from '../../../docs/signals-contract/lead-updated.response.json';
import { isUuid } from '@/lib/api/v1/pagination';
import { dealsUpdatedSince } from './deals';
import {
  eventName,
  LEAD_ERASED,
  LEAD_QUALIFIED,
  LEAD_UPDATED,
  parseAttachSignal,
  parseLeadErased,
  parseLeadQualified,
  parseLeadUpdated,
} from './events';
import { ERASE_ACTIONS } from './inbound';

describe('the Closer Signals contract fixtures', () => {
  it('lead.qualified request is an event this app files', () => {
    expect(eventName(leadRequest)).toBe(LEAD_QUALIFIED);
    expect(parseLeadQualified(leadRequest)).toEqual({
      ok: true,
      value: {
        signalId: 'sig_01JFIXTURE0000000000000001',
        author: 'Priya Raman',
        email: 'priya.raman@northwind.example',
        phone: '+91 98765 43210',
        company: 'Northwind Traders',
        url: 'https://www.linkedin.com/posts/priya-raman-4a1b2c_crm-activity-7300000000000000000-AbCd',
        authorUrl: 'https://www.linkedin.com/in/priya-raman-4a1b2c/',
        title: 'Replacing our CRM this quarter',
        postedAt: '2027-01-12T08:30:00.000Z',
        platform: 'linkedin',
        snippet:
          'We are replacing our CRM this quarter. Who has done this well?',
        outcome: 'hot',
        score: 0.86,
      },
    });
  });

  it('lead.updated request is a rescore this app stores', () => {
    expect(eventName(updatedRequest)).toBe(LEAD_UPDATED);
    expect(parseLeadUpdated(updatedRequest)).toEqual({
      ok: true,
      value: {
        signalId: leadRequest.id,
        outcome: 'warm',
        score: 0.64,
        rescoredAt: '2027-01-19T09:15:00.000Z',
      },
    });
    expect(Object.keys(updatedResponse).sort()).toEqual([
      'contact_id',
      'updated',
    ]);
    expect(isUuid(updatedResponse.contact_id)).toBe(true);
  });

  it('lead.erased request names the signal, and its response says what was done', () => {
    expect(eventName(erasedRequest)).toBe(LEAD_ERASED);
    expect(parseLeadErased(erasedRequest)).toEqual({
      ok: true,
      value: { signalId: leadRequest.id },
    });
    expect(Object.keys(erasedResponse).sort()).toEqual(['action', 'contact_id']);
    expect(ERASE_ACTIONS).toContain(erasedResponse.action);
  });

  it('lead.qualified response has exactly the two ids', () => {
    expect(Object.keys(leadResponse).sort()).toEqual([
      'company_id',
      'contact_id',
    ]);
    expect(isUuid(leadResponse.contact_id)).toBe(true);
    expect(leadResponse.company_id).toBeNull();
  });

  it('attach request is one this app accepts, and its response echoes it', () => {
    expect(parseAttachSignal(attachRequest)).toEqual({
      ok: true,
      value: { signalId: attachRequest.signal_id },
    });
    expect(Object.keys(attachResponse).sort()).toEqual([
      'deal_id',
      'kind',
      'signal_id',
    ]);
    expect(attachResponse.signal_id).toBe(attachRequest.signal_id);
    expect(isUuid(attachResponse.deal_id)).toBe(true);
  });

  it('deals response is exactly what the serializer writes for those rows', async () => {
    const db = {
      rpc: vi.fn(async () => ({ data: dealsResponse.data, error: null })),
    } as unknown as SupabaseClient;

    const page = await dealsUpdatedSince(db, 'account-1', {
      since: '2027-01-31T00:00:00Z',
      limit: 100,
      cursor: null,
    });

    expect({
      data: page.deals,
      meta: { next_cursor: page.nextCursor },
    }).toEqual(dealsResponse);
    expect(dealsResponse.data.some((deal) => deal.deleted)).toBe(true);
    expect(dealsResponse.data.some((deal) => deal.status === 'won')).toBe(true);
  });
});
