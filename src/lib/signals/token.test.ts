import {
  createPublicKey,
  generateKeyPairSync,
  verify,
  type KeyObject,
} from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  generateSigningKeyPair,
  issuerOf,
  publicKeyOf,
  signSignalsToken,
  TOKEN_TTL_SECONDS,
  tokenRoleOf,
} from './token';

const accountId = '0b7f6a52-3c1d-4e8a-9f20-5d6c7b8a9e01';
const nowMs = Date.parse('2027-01-12T08:30:00.000Z');

function decode(token: string) {
  const [header, claims, signature] = token.split('.');
  return {
    header: JSON.parse(Buffer.from(header, 'base64url').toString()),
    claims: JSON.parse(Buffer.from(claims, 'base64url').toString()),
    signed: Buffer.from(`${header}.${claims}`),
    signature: Buffer.from(signature, 'base64url'),
  };
}

function pem(key: KeyObject): string {
  return key.export({ type: 'pkcs8', format: 'pem' }).toString();
}

describe('signSignalsToken', () => {
  it('signs the claims Closer Signals verifies, with the account key', () => {
    const keys = generateSigningKeyPair();

    const issued = signSignalsToken({
      privateKeyPem: keys.privateKey,
      accountId,
      user: { id: 'user-1', email: 'ada@example.test', name: 'Ada Admin' },
      role: 'owner',
      nowMs,
    });
    const { header, claims, signed, signature } = decode(issued.token);
    const iat = nowMs / 1000;

    expect(header).toEqual({ alg: 'EdDSA', typ: 'JWT' });
    expect(claims).toEqual({
      iss: `urn:closer:account:${accountId}`,
      aud: 'closer-signals',
      sub: 'user-1',
      role: 'admin',
      iat,
      exp: iat + TOKEN_TTL_SECONDS,
      email: 'ada@example.test',
      name: 'Ada Admin',
    });
    expect(issued.expiresAt).toBe('2027-01-12T08:35:00.000Z');
    expect(
      verify(null, signed, createPublicKey(keys.publicKey), signature)
    ).toBe(true);
    expect(publicKeyOf(keys.privateKey)).toBe(keys.publicKey);
  });

  it('leaves out email and name when they are not known', () => {
    const issued = signSignalsToken({
      privateKeyPem: generateSigningKeyPair().privateKey,
      accountId,
      user: { id: 'user-2', email: null },
      role: 'agent',
      nowMs,
    });

    const { claims } = decode(issued.token);
    expect(claims.role).toBe('member');
    expect('email' in claims).toBe(false);
    expect('name' in claims).toBe(false);
  });

  it("is not verified by another account's key", () => {
    const issued = signSignalsToken({
      privateKeyPem: generateSigningKeyPair().privateKey,
      accountId,
      user: { id: 'user-1' },
      role: 'admin',
      nowMs,
    });
    const { signed, signature } = decode(issued.token);
    const other = createPublicKey(generateSigningKeyPair().publicKey);

    expect(verify(null, signed, other, signature)).toBe(false);
  });

  it('signs ES256 and RS256 for a key of that kind', () => {
    const ec = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });

    const es = decode(
      signSignalsToken({
        privateKeyPem: pem(ec.privateKey),
        accountId,
        user: { id: 'u' },
        role: 'viewer',
        nowMs,
      }).token
    );
    const rs = decode(
      signSignalsToken({
        privateKeyPem: pem(rsa.privateKey),
        accountId,
        user: { id: 'u' },
        role: 'viewer',
        nowMs,
      }).token
    );

    expect(es.header.alg).toBe('ES256');
    expect(
      verify(
        'sha256',
        es.signed,
        { key: ec.publicKey, dsaEncoding: 'ieee-p1363' },
        es.signature
      )
    ).toBe(true);
    expect(rs.header.alg).toBe('RS256');
    expect(verify('sha256', rs.signed, rsa.publicKey, rs.signature)).toBe(true);
  });

  it('refuses a key it cannot name an algorithm for', () => {
    const p384 = generateKeyPairSync('ec', { namedCurve: 'secp384r1' });

    expect(() =>
      signSignalsToken({
        privateKeyPem: pem(p384.privateKey),
        accountId,
        user: { id: 'u' },
        role: 'admin',
        nowMs,
      })
    ).toThrow('Ed25519, P-256 or RSA');
    expect(() =>
      signSignalsToken({
        privateKeyPem: 'not a key',
        accountId,
        user: { id: 'u' },
        role: 'admin',
        nowMs,
      })
    ).toThrow();
  });
});

describe('tokenRoleOf', () => {
  it('makes owners and admins admins, and everyone else a member', () => {
    expect(tokenRoleOf('owner')).toBe('admin');
    expect(tokenRoleOf('admin')).toBe('admin');
    expect(tokenRoleOf('agent')).toBe('member');
    expect(tokenRoleOf('viewer')).toBe('member');
  });
});

describe('issuerOf', () => {
  it('names one account', () => {
    expect(issuerOf(accountId)).toBe(`urn:closer:account:${accountId}`);
    expect(issuerOf('a')).not.toBe(issuerOf('b'));
  });
});
