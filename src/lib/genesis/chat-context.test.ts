import { describe, expect, it } from 'vitest';
import { parseChatContext } from './chat-context';

describe('parseChatContext', () => {
  it('orders what the customer said oldest first and separates the rest', () => {
    const parsed = parseChatContext(
      [
        'Customer asked for a person',
        'Latest from customer: Is it spicy? → I want to talk to someone',
        'Earlier: Hi → Do you have prawn pickle?',
        'Summary: Asked about prawn pickle and spice level.',
        'Cart: 1× Prawn Pickle 100g — subtotal ₹250',
      ].join('\n')
    );
    expect(parsed.said).toEqual([
      'Hi',
      'Do you have prawn pickle?',
      'Is it spicy?',
      'I want to talk to someone',
    ]);
    expect(parsed.notes).toEqual(['Customer asked for a person']);
    expect(parsed.summary).toBe('Asked about prawn pickle and spice level.');
  });

  it('keeps lines it does not recognise as notes', () => {
    expect(parseChatContext('Something new from Genesis')).toEqual({
      said: [],
      notes: ['Something new from Genesis'],
      summary: null,
    });
  });

  it('copes with no context', () => {
    expect(parseChatContext(null)).toEqual({ said: [], notes: [], summary: null });
    expect(parseChatContext('')).toEqual({ said: [], notes: [], summary: null });
  });
});
