import { describe, expect, it } from 'vitest';

import {
  eventName,
  parseAttachSignal,
  parseLeadErased,
  parseLeadQualified,
  parseLeadUpdated,
  referralOf,
} from './events';

const lead = {
  event: 'lead.qualified',
  id: ' sig_1 ',
  author: '  Priya Raman ',
  source: 'linkedin',
  url: 'https://example.test/post',
  author_url: 'https://www.linkedin.com/in/priya-raman/',
  title: ' Replacing our CRM ',
  published_at: '2026-12-17T16:28:32Z',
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
        authorUrl: 'https://www.linkedin.com/in/priya-raman/',
        title: 'Replacing our CRM',
        postedAt: '2026-12-17T16:28:32.000Z',
        platform: 'linkedin',
        snippet: 'We are replacing our CRM.',
        outcome: null,
        score: 0.9,
      },
    });
  });

  it('drops a profile link that is not a web address and a time it cannot read', () => {
    const parsed = parseLeadQualified({
      ...lead,
      author_url: 'javascript:alert(1)',
      published_at: 'yesterday',
    });

    expect(parsed.ok && parsed.value).toMatchObject({ authorUrl: null, postedAt: null });
  });

  it('keeps a score only when it is between 0 and 1', () => {
    const out = parseLeadQualified({ ...lead, score: 7, outcome: ' hot ' });
    const bad = parseLeadQualified({ ...lead, score: '0.5' });

    expect(out.ok && out.value).toMatchObject({ score: null, outcome: 'hot' });
    expect(bad.ok && bad.value.score).toBeNull();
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

describe('parseLeadUpdated', () => {
  const update = {
    event: 'lead.updated',
    id: 'sig_1',
    outcome: 'warm',
    score: 0.5,
    updated_at: '2027-01-19T09:15:00+05:30',
  };

  it('reads the new outcome, score and the rescore time in UTC', () => {
    expect(parseLeadUpdated(update)).toEqual({
      ok: true,
      value: {
        signalId: 'sig_1',
        outcome: 'warm',
        score: 0.5,
        rescoredAt: '2027-01-19T03:45:00.000Z',
      },
    });
  });

  it('refuses an update with no signal id or no usable time', () => {
    expect(parseLeadUpdated({ ...update, id: '' }).ok).toBe(false);
    expect(parseLeadUpdated({ ...update, updated_at: 'soon' }).ok).toBe(false);
    expect(parseLeadUpdated({ ...update, updated_at: undefined }).ok).toBe(false);
    expect(parseLeadUpdated([]).ok).toBe(false);
  });
});

describe('parseLeadErased', () => {
  it('needs only the signal id', () => {
    expect(parseLeadErased({ event: 'lead.erased', id: ' sig_9 ' })).toEqual({
      ok: true,
      value: { signalId: 'sig_9' },
    });
    expect(parseLeadErased({ event: 'lead.erased' }).ok).toBe(false);
    expect(parseLeadErased('sig_9').ok).toBe(false);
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
      author_url: 'https://www.linkedin.com/in/priya-raman/',
      title: 'Replacing our CRM',
      posted_at: '2026-12-17T16:28:32.000Z',
      snippet: 'We are replacing our CRM.',
    });
    expect(referralOf(bare.value)).toEqual({
      source: 'closer_signals',
      signal_id: 'sig_5',
    });
  });
});
