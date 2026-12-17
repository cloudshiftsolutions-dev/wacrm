// Shapes shared by the email API routes and the components that call
// them. Kept free of server imports so client code can use it.

export const MAX_ATTACHMENTS = 10
/** Total size of one email's attachments. Most mail servers refuse an
 *  email over 25 MB, and base64 adds a third, so stay well under. */
export const MAX_ATTACHMENTS_BYTES = 15 * 1024 * 1024

export interface EmailContactRef {
  id: string
  name: string | null
  phone: string | null
  email: string | null
}

export interface EmailAttachmentRef {
  id: string
  /** Null once the document has been deleted from the library. */
  document_id: string | null
  name: string
  mime_type: string
  size_bytes: number
}

export interface EmailRecord {
  id: string
  contact_id: string | null
  direction: 'outbound' | 'inbound'
  status: 'sent' | 'failed'
  from_email: string
  from_name: string | null
  to_email: string
  cc: string[]
  subject: string
  body_text: string
  error_message: string | null
  sent_by: string | null
  sent_by_name: string | null
  sent_at: string | null
  created_at: string
  attachment_count: number
  attachments: EmailAttachmentRef[]
  contact: EmailContactRef | null
}

export const EMAIL_SELECT =
  'id, contact_id, direction, status, from_email, from_name, to_email, cc, subject, body_text, error_message, sent_by, sent_by_name, sent_at, created_at, attachment_count, attachments:email_attachments(id, document_id, name, mime_type, size_bytes, position), contact:contacts(id, name, phone, email)'

/** The same row without anything migration 075 added. Used when the
 *  database is one migration behind, so history keeps working. Spelled
 *  out, not built from parts: the Supabase client reads the literal. */
export const EMAIL_SELECT_NO_ATTACHMENTS =
  'id, contact_id, direction, status, from_email, from_name, to_email, cc, subject, body_text, error_message, sent_by, sent_by_name, sent_at, created_at, contact:contacts(id, name, phone, email)'

/**
 * True when a query failed because the attachment column or table is
 * not in the database yet (migration 075 not applied): PostgREST's
 * unknown-relationship, unknown-column and unknown-table codes, and the
 * Postgres ones behind them.
 */
export function isMissingAttachmentSchema(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false
  const code = error.code ?? ''
  if (!['PGRST200', 'PGRST204', 'PGRST205', '42703', '42P01'].includes(code)) return false
  return /attachment/i.test(error.message ?? '')
}

export interface EmailConfigStatus {
  configured: boolean
  smtp_host?: string
  smtp_port?: number
  smtp_username?: string
  from_email?: string
  from_name?: string | null
  reply_to?: string | null
}

export interface SendEmailInput {
  contact_id?: string
  to?: string
  cc?: string
  subject: string
  body: string
  /** Documents to attach, already uploaded to the library. */
  document_ids?: string[]
}
