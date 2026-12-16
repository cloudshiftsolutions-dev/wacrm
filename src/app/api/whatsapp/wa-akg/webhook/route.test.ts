import { createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const pending: Array<() => Promise<void>> = []
vi.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({ status: init?.status ?? 200, json: async () => body }),
  },
  after: (fn: () => Promise<void>) => {
    pending.push(fn)
  },
}))

const rows: { data: unknown[] | null; error: unknown } = { data: [], error: null }
const eq = vi.fn(async () => rows)
vi.mock('@/lib/whatsapp/inbound-pipeline', () => ({
  processMessage: vi.fn(),
  recordOutgoingMessage: vi.fn(),
  supabaseAdmin: () => ({ from: () => ({ select: () => ({ eq }) }) }),
}))

import { processMessage, recordOutgoingMessage } from '@/lib/whatsapp/inbound-pipeline'
import { POST } from './route'

const SECRET = 'hook-secret'

function request(payload: unknown, secret = SECRET) {
  const body = JSON.stringify(payload)
  const sig = createHmac('sha256', secret).update(body).digest('hex')
  return new Request('http://localhost/api/whatsapp/wa-akg/webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-webhook-signature': `sha256=${sig}` },
    body,
  })
}

const message = {
  event: 'message.received',
  sessionId: 'shop',
  data: { key: { id: 'M1', remoteJid: '919876543210@s.whatsapp.net' }, pushName: 'Asha', type: 'TEXT', content: 'hello' },
}

async function flush() {
  while (pending.length) await pending.shift()!()
}

describe('POST /api/whatsapp/wa-akg/webhook', () => {
  beforeEach(() => {
    vi.stubEnv('WA_AKG_BASE_URL', 'https://gw.example')
    vi.stubEnv('WA_AKG_API_KEY', 'k')
    vi.stubEnv('WA_AKG_WEBHOOK_SECRET', SECRET)
    vi.mocked(processMessage).mockReset()
    vi.mocked(recordOutgoingMessage).mockReset()
    eq.mockClear()
    rows.data = [{ account_id: 'acc-1', user_id: 'user-1' }]
    rows.error = null
    pending.length = 0
  })
  afterEach(() => vi.unstubAllEnvs())

  it('rejects a bad signature', async () => {
    const res = await POST(request(message, 'wrong'))
    expect(res.status).toBe(401)
    await flush()
    expect(processMessage).not.toHaveBeenCalled()
  })

  it('answers 503 when the webhook secret is not set', async () => {
    vi.stubEnv('WA_AKG_WEBHOOK_SECRET', '')
    expect((await POST(request(message))).status).toBe(503)
  })

  it('stores a customer message for the account on that session', async () => {
    const res = await POST(request(message))
    expect(res.status).toBe(200)
    await flush()
    expect(eq).toHaveBeenCalledWith('phone_number_id', 'wa-akg:shop')
    expect(processMessage).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'M1', from: '919876543210', type: 'text', text: { body: 'hello' } }),
      { profile: { name: 'Asha' }, wa_id: '919876543210' },
      'acc-1',
      'user-1',
      '',
      false,
    )
  })

  it('drops the message when no account uses the session', async () => {
    rows.data = []
    await POST(request(message))
    await flush()
    expect(processMessage).not.toHaveBeenCalled()
  })

  it('stores a message the linked number sent, after letting CRM sends settle', async () => {
    vi.useFakeTimers()
    try {
      await POST(
        request({
          event: 'message.sent',
          sessionId: 'shop',
          data: { key: { id: 'S1', remoteJid: '919876543210@s.whatsapp.net', fromMe: true }, type: 'TEXT', content: 'Sure!', timestamp: 1797400100 },
        }),
      )
      const run = flush()
      await vi.advanceTimersByTimeAsync(8_000)
      await run
    } finally {
      vi.useRealTimers()
    }
    expect(processMessage).not.toHaveBeenCalled()
    expect(recordOutgoingMessage).toHaveBeenCalledWith({
      accountId: 'acc-1',
      configOwnerUserId: 'user-1',
      to: '919876543210',
      messageId: 'S1',
      text: 'Sure!',
      timestamp: '1797400100',
    })
  })

  it('ignores events it does not store', async () => {
    const res = await POST(request({ event: 'connection.update', sessionId: 'shop', data: {} }))
    expect(await res.json()).toEqual({ status: 'ignored', reason: 'event:connection.update' })
    await flush()
    expect(processMessage).not.toHaveBeenCalled()
  })
})
