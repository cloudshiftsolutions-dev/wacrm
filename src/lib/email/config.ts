import { supabaseAdmin } from '@/lib/automations/admin-client'
import { decrypt } from '@/lib/whatsapp/encryption'
import type { SmtpConfig } from './smtp'
import type { SmtpPort } from './validate'

// `email_config` is server-only (RLS on, no policies), so every read
// goes through the service-role client and is scoped by account here.

export interface EmailConfigRow {
  id: string
  account_id: string
  smtp_host: string
  smtp_port: number
  smtp_username: string
  smtp_password: string
  from_email: string
  from_name: string | null
  reply_to: string | null
}

export const EMAIL_CONFIG_COLUMNS =
  'id, account_id, smtp_host, smtp_port, smtp_username, smtp_password, from_email, from_name, reply_to'

/** What the browser may see: everything except the password. */
export interface PublicEmailConfig {
  smtp_host: string
  smtp_port: number
  smtp_username: string
  from_email: string
  from_name: string | null
  reply_to: string | null
}

export function toPublicEmailConfig(row: EmailConfigRow): PublicEmailConfig {
  return {
    smtp_host: row.smtp_host,
    smtp_port: row.smtp_port,
    smtp_username: row.smtp_username,
    from_email: row.from_email,
    from_name: row.from_name,
    reply_to: row.reply_to,
  }
}

export async function loadEmailConfigRow(accountId: string): Promise<EmailConfigRow | null> {
  const { data, error } = await supabaseAdmin()
    .from('email_config')
    .select(EMAIL_CONFIG_COLUMNS)
    .eq('account_id', accountId)
    .maybeSingle()
  if (error) throw new Error(`email_config load failed: ${error.message}`)
  return (data as EmailConfigRow | null) ?? null
}

/** Decrypts the stored password. Throws if the key cannot read it. */
export function toSmtpConfig(row: EmailConfigRow): SmtpConfig {
  return {
    host: row.smtp_host,
    port: row.smtp_port as SmtpPort,
    username: row.smtp_username,
    password: decrypt(row.smtp_password),
    fromEmail: row.from_email,
    fromName: row.from_name,
    replyTo: row.reply_to,
  }
}
