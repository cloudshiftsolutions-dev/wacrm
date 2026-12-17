// ============================================================
// `signals_config` access — one account's connection to Closer Signals.
//
// Server-only. The table has RLS on, no policy, and no grant to
// `authenticated`, so every read and write here goes through the
// service-role client. Callers authorise first (a signature for the
// inbound routes, `requireRole('admin')` for the settings route).
//
// An account with no row has no connection. That is the normal state:
// every function here answers null for it and nothing throws.
// ============================================================

import { randomBytes } from 'node:crypto';

import { supabaseAdmin } from '@/lib/flows/admin-client';
import { decrypt, encrypt } from '@/lib/whatsapp/encryption';
import { generateSigningKeyPair, issuerOf } from './token';

const WEBHOOK_SECRET_BYTES = 32;

export interface SignalsConnection {
  /** The id in the inbound webhook URL. */
  id: string;
  accountId: string;
  /** Plaintext HMAC key. Never leaves the server. */
  webhookSecret: string;
}

export interface SignalsStatus {
  enabled: boolean;
  /** The id in the inbound webhook URL, or null when not enabled. */
  connectionId: string | null;
  /** Path Closer Signals posts `lead.qualified` to. */
  webhookPath: string | null;
  /** `iss` of this account's tokens — the tenant's issuer in Signals. */
  issuer: string | null;
  /** SPKI PEM to register in Signals. Not a secret. */
  publicKey: string | null;
  createdAt: string | null;
  rotatedAt: string | null;
}

interface ConfigRow {
  id: string;
  account_id: string;
  webhook_secret: string;
  private_key: string;
  public_key: string;
  created_at: string;
  rotated_at: string | null;
}

const COLUMNS =
  'id, account_id, webhook_secret, private_key, public_key, created_at, rotated_at';

const DISABLED: SignalsStatus = {
  enabled: false,
  connectionId: null,
  webhookPath: null,
  issuer: null,
  publicKey: null,
  createdAt: null,
  rotatedAt: null,
};

export function webhookPathOf(connectionId: string): string {
  return `/api/signals/${connectionId}/events`;
}

function statusOf(row: ConfigRow): SignalsStatus {
  return {
    enabled: true,
    connectionId: row.id,
    webhookPath: webhookPathOf(row.id),
    issuer: issuerOf(row.account_id),
    publicKey: row.public_key,
    createdAt: row.created_at,
    rotatedAt: row.rotated_at,
  };
}

function connectionOf(row: ConfigRow): SignalsConnection | null {
  try {
    return {
      id: row.id,
      accountId: row.account_id,
      webhookSecret: decrypt(row.webhook_secret),
    };
  } catch {
    // The stored secret no longer decrypts (ENCRYPTION_KEY changed
    // without a re-encrypt). Treat the connection as absent: the
    // caller answers "not found" and an admin can rotate the secret.
    console.error('[signals] webhook secret could not be decrypted', {
      accountId: row.account_id,
    });
    return null;
  }
}

async function rowWhere(
  column: 'id' | 'account_id',
  value: string
): Promise<ConfigRow | null> {
  const { data, error } = await supabaseAdmin()
    .from('signals_config')
    .select(COLUMNS)
    .eq(column, value)
    .maybeSingle();
  if (error) {
    console.error('[signals] config lookup failed:', error.message);
    throw new Error('Signals configuration could not be read');
  }
  return (data as ConfigRow | null) ?? null;
}

/** The connection a webhook URL names, or null when there is none. */
export async function findConnectionById(
  connectionId: string
): Promise<SignalsConnection | null> {
  const row = await rowWhere('id', connectionId);
  return row ? connectionOf(row) : null;
}

/** An account's connection, or null when Signals is not enabled for it. */
export async function findConnectionByAccount(
  accountId: string
): Promise<SignalsConnection | null> {
  const row = await rowWhere('account_id', accountId);
  return row ? connectionOf(row) : null;
}

export async function getSignalsStatus(
  accountId: string
): Promise<SignalsStatus> {
  const row = await rowWhere('account_id', accountId);
  return row ? statusOf(row) : DISABLED;
}

/** The account's private key as PEM, or null when there is none. */
export async function getSigningKey(accountId: string): Promise<string | null> {
  const row = await rowWhere('account_id', accountId);
  if (!row) return null;
  try {
    return decrypt(row.private_key);
  } catch {
    console.error('[signals] signing key could not be decrypted', {
      accountId,
    });
    return null;
  }
}

/**
 * Enable Signals for an account, or rotate the webhook secret of one
 * that already has it. The plaintext secret is returned exactly once,
 * here; only its encrypted form is stored.
 *
 * Rotating keeps the connection id and the signing key pair: the
 * webhook URL and the public key registered in Signals stay valid, and
 * only the secret has to be updated there.
 */
export async function enableSignals(
  accountId: string,
  userId: string
): Promise<{ status: SignalsStatus; webhookSecret: string }> {
  const db = supabaseAdmin();
  const webhookSecret = randomBytes(WEBHOOK_SECRET_BYTES).toString('hex');
  const existing = await rowWhere('account_id', accountId);

  if (existing) {
    const { data, error } = await db
      .from('signals_config')
      .update({
        webhook_secret: encrypt(webhookSecret),
        rotated_at: new Date().toISOString(),
      })
      .eq('account_id', accountId)
      .select(COLUMNS)
      .single();
    if (error || !data) {
      console.error('[signals] secret rotation failed:', error?.message);
      throw new Error('Signals secret could not be rotated');
    }
    return { status: statusOf(data as ConfigRow), webhookSecret };
  }

  const keys = generateSigningKeyPair();
  const { data, error } = await db
    .from('signals_config')
    .insert({
      account_id: accountId,
      webhook_secret: encrypt(webhookSecret),
      private_key: encrypt(keys.privateKey),
      public_key: keys.publicKey,
      created_by: userId,
    })
    .select(COLUMNS)
    .single();
  if (error || !data) {
    console.error('[signals] enable failed:', error?.message);
    throw new Error('Signals could not be enabled');
  }
  return { status: statusOf(data as ConfigRow), webhookSecret };
}

/** Remove an account's connection. Its contacts and deals keep their source. */
export async function disableSignals(accountId: string): Promise<void> {
  const { error } = await supabaseAdmin()
    .from('signals_config')
    .delete()
    .eq('account_id', accountId);
  if (error) {
    console.error('[signals] disable failed:', error.message);
    throw new Error('Signals could not be disabled');
  }
}
