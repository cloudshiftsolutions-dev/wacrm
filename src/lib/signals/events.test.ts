import { describe, expect, it } from 'vitest';

import {
  eventName,
  parseAttachSignal,
  parseLeadQualified,
  referralOf,
} from './events';

const lead = {
  event: 'lead.qualified',
  id: ' sig_1 ',
  author: '  Priya Raman ',
  source: 'linkedin',
  url: 'https://example.test/post',
  snippet: 'We are replacing our CRM.',
  score: 0.9,
  extracted: {
    company: ' Northwind ',
    email: ' Priya@Northwind.example ',
    phone: '+91 98765 43210',
    region: 'IN',
  },
};

describe('parseLeadQualified', () => {
  it('reads the fields this app uses and ignores the rest', () => {
    expect(parseLeadQualified(lead)).toEqual({
      ok: true,
      value: {
        signalId: 'sig_1',
        author: 'Priya Raman',
        email: 'Priya@Northwind.example',
        phone: '+91 98765 43210',
        company: 'Northwind',
        url: 'https://example.test/post',
        platform: 'linkedin',
        snippet: 'We are replacing our CRM.',
      },
    });
  });

  it('accepts a lead with nothing extracted', () => {
    const parsed = parseLeadQualified({ id: 'sig_2', author: 'A B' });

    expect(parsed.ok && parsed.value).toMatchObject({
      signalId: 'sig_2',
      email: null,
      phone: null,
      company: null,
      url: null,
    });
  });

  it('treats blank or non-text optional fields as absent', () => {
    const parsed = parseLeadQualified({
      id: 'sig_3',
      author: 'A B',
      extracted: { company: '   ', email: 42, phone: null },
    });

    expect(parsed.ok && parsed.value).toMatchObject({
      email: null,
      phone: null,
      company: null,
    });
  });

  it('refuses a lead with no signal id or no author, naming the field', () => {
    expect(parseLeadQualified({ author: 'A B' })).toEqual({
      ok: false,
      message: "'id' is required (the signal id)",
    });
    expect(parseLeadQualified({ id: 'sig_4', author: '  ' })).toEqual({
      ok: false,
      message: "'author' is required",
    });
    expect(parseLeadQualified({ id: 'x'.repeat(201), author: 'A' }).ok).toBe(
      false
    );
    expect(parseLeadQualified(null).ok).toBe(false);
    expect(parseLeadQualified([lead]).ok).toBe(false);
  });
});

describe('parseAttachSignal', () => {
  it('reads the signal id', () => {
    expect(
      parseAttachSignal({ signal_id: ' sig_9 ', kind: 'influenced' })
    ).toEqual({
      ok: true,
      value: { signalId: 'sig_9' },
    });
  });

  it('refuses any kind but influenced: a source is never declared from outside', () => {
    expect(parseAttachSignal({ signal_id: 'sig_9', kind: 'sourced' }).ok).toBe(
      false
    );
    expect(parseAttachSignal({ signal_id: 'sig_9' }).ok).toBe(false);
  });

  it('refuses a missing signal id', () => {
    expect(parseAttachSignal({ kind: 'influenced' }).ok).toBe(false);
    expect(parseAttachSignal('sig_9').ok).toBe(false);
  });
});

describe('eventName', () => {
  it('reads the event, or null when there is none', () => {
    expect(eventName(lead)).toBe('lead.qualified');
    expect(eventName({ event: 7 })).toBeNull();
    expect(eventName('lead.qualified')).toBeNull();
  });
});

describe('referralOf', () => {
  it('keeps where the lead came from and drops what is unknown', () => {
    const parsed = parseLeadQualified(lead);
    const bare = parseLeadQualified({ id: 'sig_5', author: 'A B' });
    if (!parsed.ok || !bare.ok) throw new Error('fixtures must parse');

    expect(referralOf(parsed.value)).toEqual({
      source: 'closer_signals',
      signal_id: 'sig_1',
      platform: 'linkedin',
      url: 'https://example.test/post',
      snippet: 'We are replacing our CRM.',
    });
    expect(referralOf(bare.value)).toEqual({
      source: 'closer_signals',
      signal_id: 'sig_5',
    });
  });
});
