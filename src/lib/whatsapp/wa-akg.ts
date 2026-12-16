/**
 * WA-AKG gateway transport.
 *
 * WA-AKG (https://github.com/mrifqidaffaaditya/WA-AKG) is a self-hosted
 * WhatsApp gateway built on a linked WhatsApp device. An account uses it
 * instead of Meta's Cloud API when its `whatsapp_config.phone_number_id`
 * is `wa-akg:<sessionId>`. Every Meta send funnels through
 * `postToMessagesEndpoint` in `meta-api.ts`, which hands such sends to
 * `sendViaWaAkg` here, so the inbox, automations, flows, AI replies and
 * broadcasts all work without knowing which transport is underneath.
 *
 * The gateway address, API key and webhook secret come from the server
 * environment (WA_AKG_BASE_URL, WA_AKG_API_KEY, WA_AKG_WEBHOOK_SECRET),
 * never from the database.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

import { waAkgSessionId } from './wa-akg-id'

export { WA_AKG_PREFIX, isWaAkgPhoneNumberId, waAkgSessionId, waAkgPhoneNumberId } from './wa-akg-id'

/** Error the gateway transport throws; the shape matches what send callers read. */
export class WaAkgError extends Error {
  readonly httpStatus: number
  readonly details: string | null
  constructor(message: string, httpStatus: number, details: string | null = null) {
    super(message)
    this.name = 'WaAkgError'
    this.httpStatus = httpStatus
    this.details = details
  }
}

export interface WaAkgSettings {
  baseUrl: string
  apiKey: string
  webhookSecret: string
}

/** Host root only: accepts `https://host` or a mistaken `https://host/api`. */
export function normalizeWaAkgBaseUrl(raw: string): string {
  let base = raw.trim().replace(/\/+$/, '')
  if (base.toLowerCase().endsWith('/api')) base = base.slice(0, -4).replace(/\/+$/, '')
  return base
}

export function waAkgSettings(env: NodeJS.ProcessEnv = process.env): WaAkgSettings | null {
  const baseUrl = normalizeWaAkgBaseUrl(env.WA_AKG_BASE_URL ?? '')
  const apiKey = (env.WA_AKG_API_KEY ?? '').trim()
  if (!baseUrl || !apiKey) return null
  return { baseUrl, apiKey, webhookSecret: (env.WA_AKG_WEBHOOK_SECRET ?? '').trim() }
}

/**
 * WhatsApp JID for a recipient. Keeps an explicit JID as is; treats long
 * digit strings (14+) as Linked Identity ids, which must go to `@lid` or
 * WhatsApp accepts the send but never delivers it.
 */
export function toJid(to: string): string {
  const raw = to.trim().replace(/^\+/, '')
  if (raw.includes('@')) {
    const [local, domain] = raw.split('@', 2)
    const digits = local.split(':', 1)[0].replace(/\D/g, '')
    return `${digits}@${(domain || 's.whatsapp.net').split('/', 1)[0]}`
  }
  const digits = raw.replace(/\D/g, '')
  return digits.length >= 14 ? `${digits}@lid` : `${digits}@s.whatsapp.net`
}

type MetaBody = Record<string, unknown>

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** Plain-text rendering of a Meta interactive message (buttons or list). */
function interactiveToText(interactive: Record<string, unknown>): string {
  const lines: string[] = []
  const header = str(asRecord(interactive.header).text)
  if (header) lines.push(`*${header}*`)
  const body = str(asRecord(interactive.body).text)
  if (body) lines.push(body)
  const action = asRecord(interactive.action)
  const options: string[] = []
  if (Array.isArray(action.buttons)) {
    for (const b of action.buttons) options.push(str(asRecord(asRecord(b).reply).title))
  }
  if (Array.isArray(action.sections)) {
    for (const section of action.sections) {
      const rows = asRecord(section).rows
      if (!Array.isArray(rows)) continue
      for (const r of rows) {
        const row = asRecord(r)
        const desc = str(row.description)
        options.push(desc ? `${str(row.title)} - ${desc}` : str(row.title))
      }
    }
  }
  const filled = options.filter(Boolean)
  if (filled.length) {
    lines.push('')
    filled.forEach((o, i) => lines.push(`${i + 1}. ${o}`))
  }
  const footer = str(asRecord(interactive.footer).text)
  if (footer) lines.push('', `_${footer}_`)
  return lines.join('\n').trim()
}

const AUDIO_MIME = 'audio/ogg; codecs=opus'

/**
 * Translate a Meta Cloud API message body into the gateway's Baileys
 * message content. Returns null for a body with nothing to send (the
 * typing indicator / read receipt). Throws for what the gateway cannot
 * send at all (approved templates, reactions).
 */
export function metaBodyToWaAkg(body: MetaBody): Record<string, unknown> | null {
  if (body.status === 'read' || body.typing_indicator) return null
  const type = str(body.type)
  const payload = asRecord(body[type])
  switch (type) {
    case 'text':
      return { text: str(payload.body) }
    case 'image':
    case 'video': {
      const content: Record<string, unknown> = { [type]: { url: str(payload.link) } }
      if (payload.caption) content.caption = str(payload.caption)
      return content
    }
    case 'document': {
      const content: Record<string, unknown> = {
        document: { url: str(payload.link) },
        fileName: str(payload.filename) || 'document',
        mimetype: 'application/octet-stream',
      }
      if (payload.caption) content.caption = str(payload.caption)
      return content
    }
    case 'audio':
      return { audio: { url: str(payload.link) }, mimetype: AUDIO_MIME, ptt: true }
    case 'interactive':
      return { text: interactiveToText(payload) }
    case 'template':
      throw new WaAkgError(
        'Message templates are a Meta feature and cannot be sent through the WA-AKG gateway. Send a normal message instead.',
        400,
      )
    case 'reaction':
      throw new WaAkgError('Reactions are not supported through the WA-AKG gateway yet.', 400)
    default:
      throw new WaAkgError(`The WA-AKG gateway cannot send "${type || 'unknown'}" messages.`, 400)
  }
}

function recipientOf(body: MetaBody): string {
  return str(body.to) || str(body.recipient)
}

/**
 * Send a Meta-shaped message through the gateway and answer with a
 * Meta-shaped response (`{ messages: [{ id }] }`), so callers that read
 * the Graph response keep working unchanged.
 */
export async function sendViaWaAkg(
  phoneNumberId: string,
  body: MetaBody,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const content = metaBodyToWaAkg(body)
  if (content === null) return Response.json({ success: true })

  const settings = waAkgSettings()
  if (!settings) {
    throw new WaAkgError(
      'The WA-AKG gateway is not configured on this server: set WA_AKG_BASE_URL and WA_AKG_API_KEY.',
      503,
    )
  }
  const sessionId = waAkgSessionId(phoneNumberId)
  const to = recipientOf(body)
  if (!sessionId || !to) throw new WaAkgError('WA-AKG send needs a session id and a recipient.', 400)

  const jid = encodeURIComponent(toJid(to)).replace(/%40/g, '@')
  const url = `${settings.baseUrl}/api/messages/${encodeURIComponent(sessionId)}/${jid}/send`
  let response: Response
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': settings.apiKey },
      body: JSON.stringify({ message: content }),
      signal: AbortSignal.timeout(20_000),
    })
  } catch (error) {
    throw new WaAkgError('Could not reach the WA-AKG gateway.', 502, String(error))
  }
  const text = await response.text()
  if (!response.ok) {
    throw new WaAkgError(
      `WA-AKG gateway error: ${response.status}`,
      response.status,
      text.slice(0, 300) || null,
    )
  }
  let id: string | null = null
  try {
    const data = asRecord(JSON.parse(text))
    id = str(asRecord(asRecord(data.data).key).id) || str(asRecord(data.key).id) || null
  } catch {
    // A 2xx with a non-JSON body still means the gateway accepted it.
  }
  return Response.json({ messages: [{ id: id ?? `wa-akg-${crypto.randomUUID()}` }] })
}

// ------------------------------------------------------------------
// Inbound
// ------------------------------------------------------------------

/** `X-Webhook-Signature: sha256=<hex>` = HMAC-SHA256(secret, raw body). */
export function verifyWaAkgSignature(
  rawBody: string,
  header: string | null,
  secret: string,
): boolean {
  if (!secret || !header) return false
  const expected = header.trim().replace(/^sha256=/, '')
  const actual = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(actual, 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

/** The Meta-shaped message the shared inbound pipeline understands. */
export interface WaAkgInboundMessage {
  id: string
  from: string
  timestamp: string
  type: 'text'
  text: { body: string }
}

export interface WaAkgInbound {
  direction: 'in'
  sessionId: string
  message: WaAkgInboundMessage
  contact: { profile: { name?: string }; wa_id: string }
}

/**
 * A message sent from the linked number by something other than this CRM:
 * the Genesis agent, or staff on the phone. Stored so the thread shows
 * both sides of the chat.
 */
export interface WaAkgOutgoing {
  direction: 'out'
  sessionId: string
  id: string
  /** Customer the message went to: phone digits or `digits@lid`. */
  to: string
  text: string
  timestamp: string
}

const TEXT_TYPES = new Set(['TEXT', 'EXTENDED_TEXT', 'BUTTON_REPLY', 'LIST_REPLY'])
const MEDIA_LABELS: Record<string, string> = {
  IMAGE: 'Photo',
  VIDEO: 'Video',
  DOCUMENT: 'Document',
  AUDIO: 'Voice message',
  PTT: 'Voice message',
  STICKER: 'Sticker',
  LOCATION: 'Location',
  CONTACT: 'Contact card',
}

function asText(value: unknown): string {
  if (value && typeof value === 'object') {
    const v = value as Record<string, unknown>
    return str(v.text) || str(v.body) || str(v.conversation)
  }
  return typeof value === 'string' ? value : ''
}

/** Digits for a phone JID; `digits@lid` kept whole for a Linked Identity. */
function jidToSender(jid: string): string {
  const [local, domain = 's.whatsapp.net'] = jid.trim().split('@', 2)
  const digits = (local ?? '').split(':', 1)[0].replace(/\D/g, '')
  if (!digits) return ''
  const d = domain.split('/', 1)[0].toLowerCase()
  if (d === 'lid' || d.endsWith('.lid') || digits.length >= 14) return `${digits}@lid`
  return digits
}

function bodyText(data: Record<string, unknown>): string {
  const msgType = (str(data.type) || 'TEXT').toUpperCase()
  const content = asText(data.content)
  const caption = asText(data.caption)
  if (TEXT_TYPES.has(msgType)) return content
  const label = MEDIA_LABELS[msgType] ?? 'Message'
  const extra = caption || (msgType === 'LOCATION' || msgType === 'CONTACT' ? content : '')
  return extra ? `[${label}] ${extra}` : `[${label}]`
}

function unixSeconds(value: unknown): string {
  const ts = Number(value)
  const seconds =
    Number.isFinite(ts) && ts > 0 ? (ts > 1e12 ? Math.floor(ts / 1000) : Math.floor(ts)) : Math.floor(Date.now() / 1000)
  return String(seconds)
}

/** First value that is a phone JID or bare phone digits, not a LID. */
function firstPhoneJid(values: unknown[]): string {
  for (const v of values) {
    const jid = str(v).trim()
    if (jid && !jid.endsWith('@lid') && jidToSender(jid) && !jidToSender(jid).endsWith('@lid')) {
      return jid
    }
  }
  return ''
}

/**
 * The customer's id from several candidate JIDs: the first real phone
 * number, else the first LID. WA-AKG resolves a LID to the phone in
 * some fields (from, key.remoteJid) but not always in others (sender),
 * so no single field can be trusted on its own.
 */
function pickParty(candidates: string[]): string {
  const ids = candidates.map(jidToSender).filter(Boolean)
  return ids.find((id) => !id.endsWith('@lid')) ?? ids[0] ?? ''
}

/**
 * Read a WA-AKG webhook: a customer's message (`direction: 'in'`) or a
 * message the linked number sent (`direction: 'out'`). Returns
 * `{ ignore }` for what this CRM does not store: other event types and
 * group chats.
 */
export function parseWaAkgWebhook(
  payload: unknown,
): WaAkgInbound | WaAkgOutgoing | { ignore: string } {
  const p = asRecord(payload)
  const event = str(p.event).trim().toLowerCase().replace(/[_\s]+/g, '.')
  if (event && event !== 'message.received' && event !== 'message.sent') return { ignore: `event:${event}` }
  const data = asRecord(p.data)
  const key = asRecord(data.key)
  const sessionId = str(p.sessionId) || str(data.sessionId)
  if (!sessionId) return { ignore: 'no_session' }

  const remote = str(key.remoteJid) || str(data.remoteJid)
  if (data.isGroup === true || str(data.chatType).toUpperCase() === 'GROUP' || remote.endsWith('@g.us')) {
    return { ignore: 'group' }
  }
  const id = str(key.id) || str(data.id) || str(data.messageId)
  if (!id) return { ignore: 'no_id' }
  const body = bodyText(data)
  if (!body.trim()) return { ignore: 'empty' }
  const timestamp = unixSeconds(data.timestamp ?? p.timestamp)
  // When WhatsApp routes a chat by LID (an anonymous linked id), the
  // phone number comes in a second field. Its name depends on the Baileys
  // version behind WA-AKG, so read every known spelling.
  const altJid = firstPhoneJid([
    key.remoteJidAlt,
    data.remoteJidAlt,
    key.senderPn,
    data.senderPn,
    key.participantPn,
    data.participantPn,
    key.participantAlt,
    data.participantAlt,
    data.senderPhone,
  ])
  if (!altJid && remote.endsWith('@lid')) {
    // Field names only (no message content), so the next LID-only
    // webhook shows where this gateway keeps the phone, if anywhere.
    console.warn('[wa-akg webhook] LID with no phone number; fields:', {
      key: Object.keys(key),
      data: Object.keys(data),
    })
  }

  if (event === 'message.sent' || data.fromMe === true || key.fromMe === true) {
    const to = pickParty([altJid, remote, str(data.to), str(data.chatId)])
    if (!to) return { ignore: 'no_recipient' }
    return { direction: 'out', sessionId, id, to, text: body, timestamp }
  }

  const from = pickParty([
    altJid,
    str(data.from),
    remote,
    str(data.remoteJid),
    str(data.sender),
    str(key.participant),
  ])
  if (!from) return { ignore: 'no_sender' }
  return {
    direction: 'in',
    sessionId,
    message: { id, from, timestamp, type: 'text', text: { body } },
    contact: { profile: { name: str(data.pushName) || str(data.pushname) || undefined }, wa_id: from },
  }
}
