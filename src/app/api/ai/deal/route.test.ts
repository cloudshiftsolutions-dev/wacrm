import { describe, it, expect, vi, beforeEach } from 'vitest'

// The inbox handshake button calls this route, then opens the deal form
// with what comes back. These tests pin the two things the button needs:
// the deal is for the chat's own contact, and the route itself saves
// nothing, with or without an AI key.

const h = vi.hoisted(() => ({
  state: {
    config: null as { provider: string; model: string } | null,
    conversation: {
      id: 'conv-1',
      contact: { id: 'contact-1', name: 'Asha' },
    } as Record<string, unknown> | null,
    pipelines: [{ id: 'pipe-1', name: 'Sales' }] as Record<string, unknown>[],
    stages: [
      { id: 'stage-1', pipeline_id: 'pipe-1', name: 'New', position: 0 },
      { id: 'stage-2', pipeline_id: 'pipe-1', name: 'Quoted', position: 1 },
      { id: 'stage-x', pipeline_id: 'pipe-2', name: 'Other', position: 0 },
    ] as Record<string, unknown>[],
    messages: [{ role: 'user', content: 'Need 40 chairs for 12500' }],
    aiText: '{"title":"Asha - 40 chairs","value":12500,"stage":2,"expected_close_date":null,"notes":"40 chairs"}',
    tables: [] as string[],
    writes: [] as { table: string; op: string }[],
  },
}))

vi.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 }),
  },
  after: () => {},
}))

function fakeSupabase() {
  const { state } = h
  return {
    from(table: string) {
      state.tables.push(table)
      const rows = () =>
        table === 'pipelines' ? state.pipelines : table === 'pipeline_stages' ? state.stages : []
      const b: Record<string, unknown> = {
        select: () => b,
        eq: () => b,
        order: () => b,
        insert: () => (state.writes.push({ table, op: 'insert' }), b),
        update: () => (state.writes.push({ table, op: 'update' }), b),
        upsert: () => (state.writes.push({ table, op: 'upsert' }), b),
        delete: () => (state.writes.push({ table, op: 'delete' }), b),
        maybeSingle: async () => ({ data: state.conversation, error: null }),
        then: (onF: (v: unknown) => unknown) =>
          Promise.resolve({ data: rows(), error: null }).then(onF),
      }
      return b
    },
  }
}

vi.mock('@/lib/auth/account', () => ({
  requireRole: async () => ({ supabase: fakeSupabase(), accountId: 'acct-1', userId: 'user-1' }),
  toErrorResponse: (err: unknown) => ({
    body: { error: err instanceof Error ? err.message : 'error' },
    status: 500,
  }),
}))
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: () => ({ success: true }),
  rateLimitResponse: () => ({ body: {}, status: 429 }),
  RATE_LIMITS: { aiDraft: {}, aiDraftAccount: {} },
}))
vi.mock('@/lib/ai/config', () => ({ loadAiConfig: async () => h.state.config }))
vi.mock('@/lib/ai/context', () => ({ buildConversationContext: vi.fn(async () => h.state.messages) }))
vi.mock('@/lib/ai/generate', () => ({
  generateReply: vi.fn(async () => ({ text: h.state.aiText, usage: {} })),
}))
vi.mock('@/lib/ai/usage', () => ({ logAiUsage: async () => {} }))
vi.mock('@/lib/ai/admin-client', () => ({ supabaseAdmin: () => ({}) }))
vi.mock('@/lib/whatsapp/encryption', () => ({ EncryptionConfigError: class extends Error {} }))

import { POST } from './route'
import { generateReply } from '@/lib/ai/generate'

type Res = { body: Record<string, unknown>; status: number }

function post(body: unknown = { conversation_id: 'conv-1' }) {
  return POST(
    new Request('http://localhost/api/ai/deal', { method: 'POST', body: JSON.stringify(body) }),
  ) as unknown as Promise<Res>
}

beforeEach(() => {
  h.state.config = null
  h.state.conversation = { id: 'conv-1', contact: { id: 'contact-1', name: 'Asha' } }
  h.state.pipelines = [{ id: 'pipe-1', name: 'Sales' }]
  h.state.tables = []
  h.state.writes = []
})

describe('POST /api/ai/deal (the handshake button)', () => {
  it('with no AI set up, still returns an empty deal for the chat contact', async () => {
    const res = await post()

    expect(res.status).toBe(200)
    expect(res.body.ai).toBe(false)
    expect(res.body.contact).toEqual({ id: 'contact-1', name: 'Asha' })
    expect(res.body.suggestion).toEqual({
      title: 'Asha',
      value: 0,
      pipeline_id: 'pipe-1',
      stage_id: 'stage-1',
      expected_close_date: null,
      notes: '',
    })
    // Only the first pipeline's stages, for the form's stage picker.
    expect((res.body.stages as { id: string }[]).map((s) => s.id)).toEqual(['stage-1', 'stage-2'])
    expect(generateReply).not.toHaveBeenCalled()
  })

  it('with AI set up, returns what the AI read, for the same contact', async () => {
    h.state.config = { provider: 'anthropic', model: 'm' }

    const res = await post()

    expect(res.status).toBe(200)
    expect(res.body.ai).toBe(true)
    expect(res.body.contact).toEqual({ id: 'contact-1', name: 'Asha' })
    expect(res.body.suggestion).toMatchObject({
      title: 'Asha - 40 chairs',
      value: 12500,
      pipeline_id: 'pipe-1',
      stage_id: 'stage-2',
    })
  })

  it('saves nothing itself: the deal is made when the agent saves the form', async () => {
    h.state.config = { provider: 'anthropic', model: 'm' }
    await post()
    h.state.config = null
    await post()

    expect(h.state.writes).toEqual([])
    expect(h.state.tables).not.toContain('deals')
  })

  it('answers 404 for a conversation the caller cannot see', async () => {
    h.state.conversation = null
    expect((await post()).status).toBe(404)
  })

  it('answers 400 when the account has no pipeline to put a deal in', async () => {
    h.state.pipelines = []
    const res = await post()
    expect(res.status).toBe(400)
    expect(res.body.code).toBe('no_pipeline')
  })
})
