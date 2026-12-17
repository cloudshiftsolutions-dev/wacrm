// Shapes shared by the email API routes and the components that call
// them. Kept free of server imports so client code can use it.

export interface EmailContactRef {
  id: string
  name: string | null
  phone: string | null
  email: string | null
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
  contact: EmailContactRef | null
}

export const EMAIL_SELECT =
  'id, contact_id, direction, status, from_email, from_name, to_email, cc, subject, body_text, error_message, sent_by, sent_by_name, sent_at, created_at, contact:contacts(id, name, phone, email)'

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
}
