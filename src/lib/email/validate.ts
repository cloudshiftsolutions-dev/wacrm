import { isIP } from 'node:net'

// Input rules for the email feature, shared by the config and send
// routes. Every function returns either a clean value or the key of a
// message under `Api.email`, so the routes stay thin and the rules are
// testable without a request.

/** Submission ports only: implicit TLS (465) or STARTTLS (587, 2525). */
export const ALLOWED_SMTP_PORTS = [465, 587, 2525] as const
export type SmtpPort = (typeof ALLOWED_SMTP_PORTS)[number]

export const MAX_SUBJECT_LENGTH = 255
export const MAX_BODY_LENGTH = 100_000
export const MAX_CC = 10
const MAX_EMAIL_LENGTH = 320
const MAX_FROM_NAME_LENGTH = 120

// Deliberately simple: one @, no spaces or control characters, a dot in
// the domain. The SMTP server is the real judge of deliverability.
const EMAIL_RE = /^[^\s@<>(),;:"\\[\]\u0000-\u001f\u007f]+@[^\s@<>(),;:"\\[\]\u0000-\u001f\u007f]+\.[^\s@.<>(),;:"\\[\]\u0000-\u001f\u007f]{2,}$/

const HOSTNAME_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/

export function isValidEmail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_EMAIL_LENGTH && EMAIL_RE.test(value)
}

/** CR or LF in a header value would let a caller inject extra headers. */
export function hasLineBreak(value: string): boolean {
  return /[\r\n\u2028\u2029]/.test(value)
}

function trimmed(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

/**
 * CC as an array or a comma/semicolon separated string. Addresses are
 * lower-cased and de-duplicated; `exclude` drops the main recipient.
 */
export function parseCcList(input: unknown, exclude?: string): Result<string[]> {
  const parts = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(/[,;]/)
      : input == null
        ? []
        : null
  if (parts === null) return { ok: false, error: 'ccInvalid' }

  const skip = exclude?.toLowerCase()
  const seen = new Set<string>()
  for (const part of parts) {
    const address = trimmed(part).toLowerCase()
    if (!address) continue
    if (!isValidEmail(address)) return { ok: false, error: 'ccInvalid' }
    if (address !== skip) seen.add(address)
  }
  if (seen.size > MAX_CC) return { ok: false, error: 'ccTooMany' }
  return { ok: true, value: [...seen] }
}

export function normalizeSmtpHost(value: unknown): string | null {
  const host = trimmed(value).toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!host) return null
  if (isIP(host)) return host
  return HOSTNAME_RE.test(host) ? host : null
}

export interface SmtpSettingsInput {
  host: string
  port: SmtpPort
  username: string
  /** Empty when the form did not send a new password. */
  password: string
  fromEmail: string
  fromName: string | null
  replyTo: string | null
}

export function validateSmtpSettings(body: Record<string, unknown>): Result<SmtpSettingsInput> {
  const host = normalizeSmtpHost(body.smtp_host)
  if (!host) return { ok: false, error: 'hostInvalid' }

  const port = Number(body.smtp_port)
  if (!(ALLOWED_SMTP_PORTS as readonly number[]).includes(port)) {
    return { ok: false, error: 'portInvalid' }
  }

  const username = trimmed(body.smtp_username)
  if (!username || username.length > MAX_EMAIL_LENGTH || hasLineBreak(username)) {
    return { ok: false, error: 'usernameRequired' }
  }

  // Not trimmed: a password may legitimately start or end with a space.
  const password = typeof body.smtp_password === 'string' ? body.smtp_password : ''
  if (password.length > 1024) return { ok: false, error: 'passwordInvalid' }

  const fromEmail = trimmed(body.from_email).toLowerCase()
  if (!isValidEmail(fromEmail)) return { ok: false, error: 'fromEmailInvalid' }

  const fromName = trimmed(body.from_name)
  if (fromName.length > MAX_FROM_NAME_LENGTH || hasLineBreak(fromName)) {
    return { ok: false, error: 'fromNameInvalid' }
  }

  const replyTo = trimmed(body.reply_to).toLowerCase()
  if (replyTo && !isValidEmail(replyTo)) return { ok: false, error: 'replyToInvalid' }

  return {
    ok: true,
    value: {
      host,
      port: port as SmtpPort,
      username,
      password,
      fromEmail,
      fromName: fromName || null,
      replyTo: replyTo || null,
    },
  }
}

export interface OutgoingContent {
  subject: string
  body: string
}

export function validateOutgoingContent(body: Record<string, unknown>): Result<OutgoingContent> {
  const subject = trimmed(body.subject)
  if (!subject) return { ok: false, error: 'subjectRequired' }
  if (subject.length > MAX_SUBJECT_LENGTH || hasLineBreak(subject)) {
    return { ok: false, error: 'subjectInvalid' }
  }

  const text = typeof body.body === 'string' ? body.body.replace(/\r\n?/g, '\n') : ''
  if (!text.trim()) return { ok: false, error: 'bodyRequired' }
  if (text.length > MAX_BODY_LENGTH) return { ok: false, error: 'bodyTooLong' }

  return { ok: true, value: { subject, body: text } }
}

/** Strip everything PostgREST's `or=` syntax treats as structure. */
export function sanitizeEmailSearch(raw: string): string {
  return raw
    .replace(/[^\p{L}\p{M}\p{N} +@.\-']/gu, '')
    .trim()
    .slice(0, 100)
}
