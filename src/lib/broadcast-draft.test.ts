import { describe, expect, it } from 'vitest';

import { draftColumns, draftFromRow, type DraftState } from './broadcast-draft';

const state: DraftState = {
  name: '  Diwali offer ',
  templateName: 'diwali_offer_2026',
  templateLanguage: 'en',
  audience: {
    type: 'tags',
    tagIds: ['t1', 't2'],
    excludeTagIds: ['t9'],
    countryCode: '91',
    csvContacts: [{ phone: '+919840012345', name: 'Priya' }],
  },
  variables: {
    '1': { type: 'field', value: 'name' },
    '2': { type: 'static', value: '20% off' },
  },
  headerMediaUrl: ' https://example.com/banner.jpg ',
};

describe('broadcast drafts', () => {
  it('round-trips the wizard state through the row', () => {
    const restored = draftFromRow(draftColumns(state));
    expect(restored).toEqual({
      name: 'Diwali offer',
      templateName: 'diwali_offer_2026',
      templateLanguage: 'en',
      audience: {
        type: 'tags',
        tagIds: ['t1', 't2'],
        customField: undefined,
        excludeTagIds: ['t9'],
        countryCode: '91',
      },
      variables: state.variables,
      headerMediaUrl: 'https://example.com/banner.jpg',
    });
  });

  it('never stores uploaded CSV rows', () => {
    const columns = draftColumns({ ...state, audience: { ...state.audience, type: 'csv' } });
    expect(JSON.stringify(columns)).not.toContain('9840012345');
    // The choice of "CSV" survives; the wizard asks for the file again.
    expect(draftFromRow(columns).audience).toMatchObject({ type: 'csv' });
    expect(draftFromRow(columns).audience.csvContacts).toBeUndefined();
  });

  it('leaves the header-media key out when there is no URL', () => {
    const columns = draftColumns({ ...state, headerMediaUrl: '  ' });
    expect(columns.audience_filter).not.toHaveProperty('draftHeaderMediaUrl');
  });

  it('falls back to safe defaults for rows it does not understand', () => {
    expect(
      draftFromRow({
        name: 42,
        template_name: 'x',
        template_variables: { '1': { type: 'evil', value: 'a' }, '2': 'nope', '3': null },
        audience_filter: { type: 'everyone', tagIds: 'all', excludeTagIds: [1, ''] },
      }),
    ).toEqual({
      name: '',
      templateName: 'x',
      templateLanguage: 'en_US',
      audience: {
        type: 'all',
        tagIds: undefined,
        customField: undefined,
        excludeTagIds: undefined,
        countryCode: undefined,
      },
      variables: {},
      headerMediaUrl: '',
    });
    expect(draftFromRow({}).audience.type).toBe('all');
  });

  it('reads the older draft shape saved before resume existed', () => {
    const restored = draftFromRow({
      name: 'Old draft',
      template_name: 'hello',
      template_language: 'en_US',
      template_variables: {},
      audience_filter: { type: 'tags', tagIds: ['t1'], countryCode: '91' },
    });
    expect(restored.audience).toMatchObject({ type: 'tags', tagIds: ['t1'], countryCode: '91' });
  });
});
