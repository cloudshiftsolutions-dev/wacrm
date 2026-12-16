import { createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  isWaAkgPhoneNumberId,
  metaBodyToWaAkg,
  normalizeWaAkgBaseUrl,
  parseWaAkgWebhook,
  sendViaWaAkg,
  toJid,
  verifyWaAkgSignature,
  waAkgPhoneNumberId,
  waAkgSessionId,
  WaAkgError,
} from './wa-akg'

describe('phone number id marker', () => {
  it('round-trips a session id', () => {
    const id = waAkgPhoneNumberId('shop')
    expect(id).toBe('wa-akg:shop')
    expect(isWaAkgPhoneNumberId(id)).toBe(true)
    expect(waAkgSessionId(id)).toBe('shop')
    expect(isWaAkgPhoneNumberId('1234567890')).toBe(false)
    expect(isWaAkgPhoneNumberId(null)).toBe(false)
  })

  it('normalizes the base url', () => {
    expect(normalizeWaAkgBaseUrl('https://gw.example/api/')).toBe('https://gw.example')
    expect(normalizeWaAkgBaseUrl(' https://gw.example ')).toBe('https://gw.example')
  })
})

describe('toJid', () => {
  it('maps phone numbers, linked identities and explicit jids', () => {
    expect(toJid('+91 98765 43210')).toBe('919876543210@s.whatsapp.net')
    expect(toJid('123456789012345')).toBe('123456789012345@lid')
    expect(toJid('123456789012345@lid')).toBe('123456789012345@lid')
    expect(toJid('919876543210:3@s.whatsapp.net')).toBe('919876543210@s.whatsapp.net')
  })
})

describe('metaBodyToWaAkg', () => {
  const env = (type: string, payload: unknown) => ({ messaging_product: 'whatsapp', to: '91', type, [type]: payload })

  it('converts text and media', () => {
    expect(metaBodyToWaAkg(env('text', { body: 'hi' }))).toEqual({ text: 'hi' })
    expect(metaBodyToWaAkg(env('image', { link: 'https://x/a.jpg', caption: 'c' }))).toEqual({
      image: { url: 'https://x/a.jpg' },
      caption: 'c',
    })
    expect(metaBodyToWaAkg(env('document', { link: 'https://x/a.pdf', filename: 'Invoice.pdf' }))).toMatchObject({
      document: { url: 'https://x/a.pdf' },
      fileName: 'Invoice.pdf',
    })
    expect(metaBodyToWaAkg(env('audio', { link: 'https://x/a.ogg' }))).toMatchObject({
      audio: { url: 'https://x/a.ogg' },
      ptt: true,
    })
  })

  it('renders interactive buttons and lists as numbered text', () => {
    const buttons = metaBodyToWaAkg(
      env('interactive', {
        type: 'button',
        header: { type: 'text', text: 'Menu' },
        body: { text: 'Pick one' },
        footer: { text: 'Reply with a number' },
        action: { buttons: [{ type: 'reply', reply: { id: 'a', title: 'Mango' } }, { type: 'reply', reply: { id: 'b', title: 'Lime' } }] },
      }),
    )
    expect(buttons).toEqual({ text: '*Menu*\nPick one\n\n1. Mango\n2. Lime\n\n_Reply with a number_' })
    const list = metaBodyToWaAkg(
      env('interactive', {
        type: 'list',
        body: { text: 'Sizes' },
        action: { button: 'View', sections: [{ title: 'S', rows: [{ id: '1', title: '250g', description: 'Rs 180' }] }] },
      }),
    )
    expect(list).toEqual({ text: 'Sizes\n\n1. 250g - Rs 180' })
  })

  it('skips the typing indicator and refuses templates', () => {
    expect(metaBodyToWaAkg({ status: 'read', message_id: 'x', typing_indicator: { type: 'text' } })).toBeNull()
    expect(() => metaBodyToWaAkg(env('template', { name: 'hello' }))).toThrow(WaAkgError)
  })
})

describe('sendViaWaAkg', () => {
  beforeEach(() => {
    vi.stubEnv('WA_AKG_BASE_URL', 'https://gw.example/api')
    vi.stubEnv('WA_AKG_API_KEY', 'test-key')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('posts to the session send endpoint and returns a Meta-shaped id', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ success: true, data: { key: { id: 'ABC123' } } }), { status: 200 }),
    )
    const res = await sendViaWaAkg(
      'wa-akg:shop',
      { messaging_product: 'whatsapp', recipient_type: 'individual', to: '919876543210', type: 'text', text: { body: 'hello' } },
      fetchImpl as unknown as typeof fetch,
    )
    expect(await res.json()).toEqual({ messages: [{ id: 'ABC123' }] })
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://gw.example/api/messages/shop/919876543210@s.whatsapp.net/send')
    expect((init.headers as Record<string, string>)['X-API-Key']).toBe('test-key')
    expect(JSON.parse(init.body as string)).toEqual({ message: { text: 'hello' } })
  })

  it('throws with the gateway status on failure', async () => {
    const fetchImpl = vi.fn(async () => new Response('session not found', { status: 404 }))
    await expect(
      sendViaWaAkg('wa-akg:shop', { to: '91', type: 'text', text: { body: 'x' } }, fetchImpl as unknown as typeof fetch),
    ).rejects.toMatchObject({ name: 'WaAkgError', httpStatus: 404, details: 'session not found' })
  })

  it('needs the server settings', async () => {
    vi.stubEnv('WA_AKG_API_KEY', '')
    await expect(sendViaWaAkg('wa-akg:shop', { to: '91', type: 'text', text: { body: 'x' } })).rejects.toMatchObject({
      httpStatus: 503,
    })
  })
})

describe('verifyWaAkgSignature', () => {
  it('accepts the right HMAC and rejects anything else', () => {
    const body = '{"event":"message.received"}'
    const sig = createHmac('sha256', 's3cret').update(body).digest('hex')
    expect(verifyWaAkgSignature(body, `sha256=${sig}`, 's3cret')).toBe(true)
    expect(verifyWaAkgSignature(body, sig, 's3cret')).toBe(true)
    expect(verifyWaAkgSignature(body, `sha256=${sig}`, 'other')).toBe(false)
    expect(verifyWaAkgSignature(body, null, 's3cret')).toBe(false)
    expect(verifyWaAkgSignature(body, `sha256=${sig}`, '')).toBe(false)
  })
})

describe('parseWaAkgWebhook', () => {
  const received = (data: Record<string, unknown>) => ({
    event: 'message.received',
    sessionId: 'shop',
    timestamp: '2026-12-16T10:00:00Z',
    data,
  })

  it('reads a text message, preferring the real phone number', () => {
    const parsed = parseWaAkgWebhook(
      received({
        key: { id: 'M1', remoteJid: '123456789012345@lid', remoteJidAlt: '919876543210@s.whatsapp.net', fromMe: false },
        pushName: 'Asha',
        type: 'TEXT',
        content: 'Do you have mango pickle?',
        timestamp: 1797400000,
      }),
    )
    expect(parsed).toEqual({
      direction: 'in',
      sessionId: 'shop',
      message: { id: 'M1', from: '919876543210', timestamp: '1797400000', type: 'text', text: { body: 'Do you have mango pickle?' } },
      contact: { profile: { name: 'Asha' }, wa_id: '919876543210' },
    })
  })

  it('prefers the phone in from over a LID in sender', () => {
    const parsed = parseWaAkgWebhook(
      received({
        key: { id: 'M4', remoteJid: '919876543210@s.whatsapp.net' },
        from: '919876543210@s.whatsapp.net',
        sender: '123456789012345@lid',
        type: 'TEXT',
        content: 'hi',
      }),
    )
    expect('message' in parsed && parsed.message.from).toBe('919876543210')
  })

  it.each([
    ['key.senderPn', { senderPn: '919876543210@s.whatsapp.net' }, {}],
    ['key.participantPn', { participantPn: '919876543210@s.whatsapp.net' }, {}],
    ['data.senderPn', {}, { senderPn: '919876543210@s.whatsapp.net' }],
  ])('uses the real phone from %s when the chat is a LID', (_label, keyExtra, dataExtra) => {
    const parsed = parseWaAkgWebhook(
      received({ key: { id: 'M3', remoteJid: '123456789012345@lid', ...keyExtra }, type: 'TEXT', content: 'hi', ...dataExtra }),
    )
    expect('message' in parsed && parsed.message.from).toBe('919876543210')
  })

  it('keeps a linked identity when there is no phone number', () => {
    const parsed = parseWaAkgWebhook(received({ key: { id: 'M2', remoteJid: '123456789012345@lid' }, type: 'TEXT', content: 'hi' }))
    expect('message' in parsed && parsed.message.from).toBe('123456789012345@lid')
  })

  it('labels media with its caption', () => {
    const parsed = parseWaAkgWebhook(
      received({ key: { id: 'M3', remoteJid: '919876543210@s.whatsapp.net' }, type: 'IMAGE', caption: 'payment done' }),
    )
    expect('message' in parsed && parsed.message.text.body).toBe('[Photo] payment done')
  })

  it('reads a message the linked number sent', () => {
    expect(
      parseWaAkgWebhook({
        event: 'message.sent',
        sessionId: 'shop',
        data: {
          key: { id: 'S1', remoteJid: '123456789012345@lid', remoteJidAlt: '919876543210@s.whatsapp.net', fromMe: true },
          type: 'TEXT',
          content: 'Yes, 250g is Rs 180',
          timestamp: 1797400100,
        },
      }),
    ).toEqual({ direction: 'out', sessionId: 'shop', id: 'S1', to: '919876543210', text: 'Yes, 250g is Rs 180', timestamp: '1797400100' })
    const fromMe = parseWaAkgWebhook(received({ key: { id: 'F', remoteJid: '919876543210@s.whatsapp.net', fromMe: true }, content: 'x' }))
    expect('direction' in fromMe && fromMe.direction).toBe('out')
  })

  it('ignores groups and other events', () => {
    expect(parseWaAkgWebhook(received({ key: { id: 'G', remoteJid: '1203@g.us' }, content: 'x' }))).toEqual({ ignore: 'group' })
    expect(parseWaAkgWebhook({ event: 'connection.update', sessionId: 'shop', data: {} })).toEqual({
      ignore: 'event:connection.update',
    })
  })
})
