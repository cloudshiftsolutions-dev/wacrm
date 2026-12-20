import { describe, expect, it } from 'vitest';

import { signalsOpenUrl } from './open';

describe('signalsOpenUrl', () => {
  it('puts the token in the fragment, never the query', () => {
    const url = new URL(
      signalsOpenUrl('https://signals.example.test', 'a.b.c')
    );

    expect(url.pathname).toBe('/open');
    expect(url.search).toBe('');
    expect(url.hash).toBe('#token=a.b.c');
  });

  it('does not double the slash when the base ends with one', () => {
    expect(signalsOpenUrl('https://signals.example.test/app/', 't')).toBe(
      'https://signals.example.test/app/open#token=t'
    );
  });
});
