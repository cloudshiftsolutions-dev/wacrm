// ============================================================
// The token a member carries when they open Closer Signals — pure.
//
// Closer signs a short-lived JWT with the account's private key. The
// signals service holds the matching public key and only verifies. An
// asymmetric key is the point: a shared secret would let anyone who
// can verify a token also forge one.
//
// Claims: `iss` names this account, `aud` is always `closer-signals`,
// `sub` is the Closer user id, `role` is `admin` or `member`, plus
// `iat`, `exp`, and `email` / `name` when known.
//
// Signed with node:crypto directly — a JWT is three base64url parts
// and one signature, which does not need a dependency.
// ============================================================

import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  type KeyObject,
} from 'node:crypto';

import type { AccountRole } from '@/lib/auth/roles';

export const TOKEN_AUDIENCE = 'closer-signals';
export const TOKEN_TTL_SECONDS = 5 * 60;

export type TokenAlgorithm = 'EdDSA' | 'ES256' | 'RS256';
export type TokenRole = 'admin' | 'member';

export interface TokenUser {
  id: string;
  email?: string | null;
  name?: string | null;
}

export interface IssuedToken {
  token: string;
  /** ISO time the token stops being accepted. */
  expiresAt: string;
}

/** The `iss` of every token signed for `accountId`. */
export function issuerOf(accountId: string): string {
  return `urn:closer:account:${accountId}`;
}

/** Owners and admins administer Signals; everyone else is a member. */
export function tokenRoleOf(role: AccountRole): TokenRole {
  return role === 'owner' || role === 'admin' ? 'admin' : 'member';
}

/** A fresh Ed25519 pair, as PKCS#8 and SPKI PEM. */
export function generateSigningKeyPair(): {
  privateKey: string;
  publicKey: string;
} {
  const pair = generateKeyPairSync('ed25519');
  return {
    privateKey: pair.privateKey
      .export({ type: 'pkcs8', format: 'pem' })
      .toString(),
    publicKey: pair.publicKey
      .export({ type: 'spki', format: 'pem' })
      .toString(),
  };
}

/** The JWT `alg` a key signs with, or null when it is not supported. */
export function algorithmOf(key: KeyObject): TokenAlgorithm | null {
  if (key.asymmetricKeyType === 'ed25519') return 'EdDSA';
  if (key.asymmetricKeyType === 'rsa') return 'RS256';
  if (
    key.asymmetricKeyType === 'ec' &&
    key.asymmetricKeyDetails?.namedCurve === 'prime256v1'
  ) {
    return 'ES256';
  }
  return null;
}

/** The public half of a PEM private key, as SPKI PEM. */
export function publicKeyOf(privateKeyPem: string): string {
  return createPublicKey(createPrivateKey(privateKeyPem))
    .export({ type: 'spki', format: 'pem' })
    .toString();
}

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function signatureOf(
  algorithm: TokenAlgorithm,
  key: KeyObject,
  payload: string
): Buffer {
  const data = Buffer.from(payload);
  if (algorithm === 'EdDSA') return sign(null, data, key);
  if (algorithm === 'RS256') return sign('sha256', data, key);
  // JWT wants the raw r||s form, not the DER node emits by default.
  return sign('sha256', data, { key, dsaEncoding: 'ieee-p1363' });
}

/**
 * Sign a token for `user` in `accountId`. `nowMs` is passed in so the
 * value is testable and the caller owns the clock. Throws when the key
 * is not one of the three supported kinds — the caller treats that as
 * "not configured".
 */
export function signSignalsToken(input: {
  privateKeyPem: string;
  accountId: string;
  user: TokenUser;
  role: AccountRole;
  nowMs: number;
}): IssuedToken {
  const key = createPrivateKey(input.privateKeyPem);
  const algorithm = algorithmOf(key);
  if (!algorithm) {
    throw new Error('Signals signing key must be Ed25519, P-256 or RSA');
  }

  const issuedAt = Math.floor(input.nowMs / 1000);
  const expiresAt = issuedAt + TOKEN_TTL_SECONDS;
  const claims: Record<string, string | number> = {
    iss: issuerOf(input.accountId),
    aud: TOKEN_AUDIENCE,
    sub: input.user.id,
    role: tokenRoleOf(input.role),
    iat: issuedAt,
    exp: expiresAt,
  };
  if (input.user.email) claims.email = input.user.email;
  if (input.user.name) claims.name = input.user.name;

  const payload = `${encode({ alg: algorithm, typ: 'JWT' })}.${encode(claims)}`;
  const signature = signatureOf(algorithm, key, payload).toString('base64url');

  return {
    token: `${payload}.${signature}`,
    expiresAt: new Date(expiresAt * 1000).toISOString(),
  };
}
