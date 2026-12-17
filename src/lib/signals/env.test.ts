import { describe, expect, it } from 'vitest';

import { signalsUrl } from './env';

const env = (SIGNALS_URL?: string) =>
  ({ SIGNALS_URL }) as unknown as NodeJS.ProcessEnv;

describe('signalsUrl', () => {
  it('is null when the deployment has no Closer Signals', () => {
    expect(signalsUrl(env())).toBeNull();
    expect(signalsUrl(env('  '))).toBeNull();
  });

  it('is null for something that is not a web address, rather than throwing', () => {
    expect(signalsUrl(env('signals.example.com'))).toBeNull();
    expect(signalsUrl(env('ftp://signals.example.com'))).toBeNull();
  });

  it('drops a trailing slash', () => {
    expect(signalsUrl(env('https://signals.example.com/'))).toBe(
      'https://signals.example.com'
    );
  });
});
