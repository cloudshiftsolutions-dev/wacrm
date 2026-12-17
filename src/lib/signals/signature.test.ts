import { describe, expect, it } from 'vitest';

import { isValidSignature, signBody } from './signature';

const secret = 'a'.repeat(64);
const body = '{"event":"lead.qualified","id":"sig_1"}';

describe('the Closer Signals signature', () => {
  it('accepts the hex HMAC-SHA256 of the raw body, with or without a prefix', () => {
    const signature = signBody(secret, body);

    expect(isValidSignature(secret, body, signature)).toBe(true);
    expect(isValidSignature(secret, body, `sha256=${signature}`)).toBe(true);
    expect(isValidSignature(secret, body, ` ${signature.toUpperCase()} `)).toBe(
      true
    );
  });

  it('refuses a missing or malformed signature', () => {
    const signature = signBody(secret, body);

    expect(isValidSignature(secret, body, null)).toBe(false);
    expect(isValidSignature(secret, body, undefined)).toBe(false);
    expect(isValidSignature(secret, body, '')).toBe(false);
    expect(isValidSignature(secret, body, 'not-hex')).toBe(false);
    expect(isValidSignature(secret, body, signature.slice(2))).toBe(false);
    expect(isValidSignature(secret, body, `${signature}00`)).toBe(false);
  });

  it('refuses a signature made with another secret', () => {
    expect(isValidSignature(secret, body, signBody('b'.repeat(64), body))).toBe(
      false
    );
  });

  it('refuses a body that changed after it was signed, even by whitespace', () => {
    const signature = signBody(secret, body);

    expect(
      isValidSignature(secret, body.replace('sig_1', 'sig_2'), signature)
    ).toBe(false);
    expect(isValidSignature(secret, `${body}\n`, signature)).toBe(false);
    expect(
      isValidSignature(
        secret,
        JSON.stringify(JSON.parse(body), null, 2),
        signature
      )
    ).toBe(false);
  });
});
