import { describe, expect, it } from 'vitest';
import { parseDealBody } from './deals';
import { ContactError } from './contacts';

describe('parseDealBody', () => {
  it('needs a phone number', () => {
    expect(() => parseDealBody({})).toThrow(ContactError);
  });

  it('accepts a lead from the landing page and trims text', () => {
    const input = parseDealBody({ phone: ' +919876543210 ', name: ' Meena ', company: '  ', notes: 'Wants bulk' });
    expect(input).toMatchObject({ phone: '+919876543210', name: 'Meena', notes: 'Wants bulk' });
    expect(input.company).toBeUndefined();
  });

  it('rejects a value outside 0 to 10 million', () => {
    expect(() => parseDealBody({ phone: '+919876543210', value: -1 })).toThrow(/value/);
    expect(() => parseDealBody({ phone: '+919876543210', value: 10_000_001 })).toThrow(/value/);
  });

  it('requires pipeline and stage ids to be ids', () => {
    expect(() => parseDealBody({ phone: '+919876543210', stage_id: 'abc' })).toThrow(/must be an id/);
    const ok = parseDealBody({ phone: '+919876543210', stage_id: '11111111-2222-3333-4444-555555555555' });
    expect(ok.stageId).toBe('11111111-2222-3333-4444-555555555555');
  });
});
