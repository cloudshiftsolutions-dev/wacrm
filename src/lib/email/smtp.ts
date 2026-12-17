import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import nodemailer from 'nodemailer'

import { isPrivateOrReservedIp, normalizedHostSet } from '@/lib/webhooks/ssrf'
import type { SmtpPort } from './validate'

// ============================================================
// SMTP sending for the account's own mailbox.
//
// The SMTP host is typed in by an account admin and the connection is
// made from this server, so it is the same SSRF surface as an outbound
// webhook: without a guard, "smtp host" is a way to open sockets to
// internal services. Two measures, mirroring src/lib/webhooks:
//
//   1. The host must resolve only to publicly-routable addresses.
//   2. We connect to the address we just checked (not the name), with
//      the name kept as the TLS server name, so a second DNS answer
//      cannot point the connection somewhere else.
//
// Ports are limited to the submission ports in validate.ts, and TLS is
// required: implicit on 465, STARTTLS on the others.
//
// Operators who run a mail server on a private network (or Mailpit in
// development) list its exact host in EMAIL_SMTP_ALLOWED_PRIVATE_HOSTS.
// ============================================================

export const SMTP_PRIVATE_HOST_ALLOWLIST_ENV = 'EMAIL_SMTP_ALLOWED_PRIVATE_HOSTS'

export type SmtpErrorCode =
  | 'blocked_host'
  | 'unresolvable'
  | 'auth'
  | 'connection'
  | 'tls'
  | 'rejected'
  | 'unknown'

export class SmtpError extends Error {
  readonly code: SmtpErrorCode
  /** What the mail server said, trimmed; safe to show to the account. */
  readonly detail: string | null

  constructor(code: SmtpErrorCode, detail: string | null = null) {
    super(detail ? `${code}: ${detail}` : code)
    this.name = 'SmtpError'
    this.code = code
    this.detail = detail
  }
}

export interface SmtpConfig {
  host: string
  port: SmtpPort
  username: string
  password: string
  fromEmail: string
  fromName: string | null
  replyTo: string | null
}

export interface OutgoingAttachment {
  filename: string
  content: Buffer
  contentType: string
}

export interface OutgoingEmail {
  to: string
  cc: string[]
  subject: string
  text: string
  attachments?: OutgoingAttachment[]
}

interface ResolvedTarget {
  /** What the socket connects to. */
  connectHost: string
  /** TLS server name; undefined when the host is an IP literal. */
  servername: string | undefined
  /** Operator allow-listed private host: TLS is not forced. */
  trustedPrivate: boolean
}

function allowedPrivateHosts(): Set<string> {
  return normalizedHostSet((process.env[SMTP_PRIVATE_HOST_ALLOWLIST_ENV] ?? '').split(','))
}

export async function resolveSmtpTarget(host: string): Promise<ResolvedTarget> {
  const lower = host.toLowerCase().replace(/\.$/, '')

  if (allowedPrivateHosts().has(lower)) {
    return {
      connectHost: lower,
      servername: isIP(lower) ? undefined : lower,
      trustedPrivate: true,
    }
  }

  if (isIP(lower)) {
    if (isPrivateOrReservedIp(lower)) throw new SmtpError('blocked_host')
    return { connectHost: lower, servername: undefined, trustedPrivate: false }
  }

  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    throw new SmtpError('blocked_host')
  }

  let addresses: { address: string }[]
  try {
    addresses = await lookup(lower, { all: true })
  } catch {
    throw new SmtpError('unresolvable')
  }
  if (addresses.length === 0) throw new SmtpError('unresolvable')
  if (addresses.some((a) => isPrivateOrReservedIp(a.address))) {
    throw new SmtpError('blocked_host')
  }
  return { connectHost: addresses[0].address, servername: lower, trustedPrivate: false }
}

function trimDetail(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const clean = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()
  return clean ? clean.slice(0, 300) : null
}

/** Map a nodemailer failure onto the small set of codes the UI explains. */
export function toSmtpError(err: unknown): SmtpError {
  if (err instanceof SmtpError) return err
  const e = (err ?? {}) as { code?: string; response?: string; message?: string }
  const detail = trimDetail(e.response)
  switch (e.code) {
    case 'EAUTH':
      return new SmtpError('auth', detail)
    case 'ETLS':
      return new SmtpError('tls', detail)
    case 'ECONNECTION':
    case 'ETIMEDOUT':
    case 'ESOCKET':
    case 'EDNS':
    case 'ECONNREFUSED':
    case 'ECONNRESET':
      // A certificate problem surfaces as ESOCKET with a TLS message.
      return /certificate|tls|ssl/i.test(e.message ?? '')
        ? new SmtpError('tls', detail)
        : new SmtpError('connection', detail)
    case 'EENVELOPE':
    case 'EMESSAGE':
      return new SmtpError('rejected', detail)
    default:
      return new SmtpError('unknown', detail)
  }
}

async function createTransport(config: SmtpConfig) {
  const target = await resolveSmtpTarget(config.host)
  const implicitTls = config.port === 465
  return nodemailer.createTransport({
    host: target.connectHost,
    port: config.port,
    secure: implicitTls,
    requireTLS: !implicitTls && !target.trustedPrivate,
    auth: { user: config.username, pass: config.password },
    tls: target.servername ? { servername: target.servername } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    // No file or URL access from message fields: content is text only.
    disableFileAccess: true,
    disableUrlAccess: true,
  })
}

/** Connect and log in without sending anything. Throws SmtpError. */
export async function verifySmtp(config: SmtpConfig): Promise<void> {
  const transport = await createTransport(config)
  try {
    await transport.verify()
  } catch (err) {
    throw toSmtpError(err)
  } finally {
    transport.close()
  }
}

/** Send one plain-text email. Returns the Message-ID. Throws SmtpError. */
export async function sendSmtpMail(
  config: SmtpConfig,
  message: OutgoingEmail,
): Promise<{ messageId: string | null }> {
  const transport = await createTransport(config)
  try {
    const info = await transport.sendMail({
      from: config.fromName
        ? { name: config.fromName, address: config.fromEmail }
        : config.fromEmail,
      to: message.to,
      cc: message.cc.length > 0 ? message.cc : undefined,
      replyTo: config.replyTo ?? undefined,
      subject: message.subject,
      text: message.text,
      // Bytes only, read from the account's own storage: never a path or URL.
      attachments: message.attachments?.length
        ? message.attachments.map((a) => ({
            filename: a.filename,
            content: a.content,
            contentType: a.contentType,
          }))
        : undefined,
    })
    const rejected = (info.rejected ?? []).map(String)
    if (rejected.includes(message.to)) {
      throw new SmtpError('rejected', trimDetail(info.response))
    }
    return { messageId: typeof info.messageId === 'string' ? info.messageId : null }
  } catch (err) {
    throw toSmtpError(err)
  } finally {
    transport.close()
  }
}
