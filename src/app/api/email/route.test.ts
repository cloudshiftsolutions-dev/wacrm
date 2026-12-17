import { beforeEach, describe, expect, it, vi } from 'vitest'

// ------------------------------------------------------------
// Doubles. The route's collaborators are replaced whole: the account
// context, the service-role client, the stored mailbox and the SMTP
// send. What is under test is the route's own decisions — who may
// send, which address is used, and what gets recorded.
// ------------------------------------------------------------

const state = vi.hoisted(() => ({
  role: 'agent' as 'owner' | 'admin' | 'agent' | 'viewer',
  contact: null as { id: string; email: string | null } | null,
  matches: [] as { id: string }[],
  configRow: null as Record<string, unknown> | null,
  sendError: null as unknown,
  inserted: [] as Record<string, unknown>[],
  insertError: null as { message: string } | null,
  sendCalls: [] as unknown[][],
  listFilters: [] as [string, ...unknown[]][],
  listRows: [] as Record<string, unknown>[],
}))

const CONTACT_ID = '11111111-1111-4111-8111-111111111111'

vi.mock('@/lib/auth/account', async () => {
  const { NextResponse } = await import('next/server')
  class ForbiddenError extends Error {}
  const rank = { viewer: 0, agent: 1, admin: 2, owner: 3 }

  function userClient() {
    return {
      from(table: string) {
        const b: Record<string, unknown> = {}
        const chain =
          (name: string) =>
          (...args: unknown[]) => {
            if (table === 'emails') state.listFilters.push([name, ...args])
            return b
          }
        for (const m of ['select', 'eq', 'ilike', 'order', 'limit', 'or', 'lt']) b[m] = chain(m)
        b.maybeSingle = async () => {
          if (table === 'contacts') return { data: state.contact, error: null }
          if (table === 'profiles') return { data: { full_name: 'Asha Rao' }, error: null }
          return { data: null, error: null }
        }
        // Awaiting the builder itself is how list queries resolve.
        b.then = (resolve: (value: unknown) => unknown) =>
          resolve({
            data: table === 'contacts' ? state.matches : state.listRows,
            error: null,
          })
        return b
      },
    }
  }

  const ctx = () => ({
    supabase: userClient(),
    userId: 'user-1',
    accountId: 'acct-1',
    role: state.role,
    account: { id: 'acct-1', name: 'Acme' },
  })

  return {
    ForbiddenError,
    getCurrentAccount: async () => ctx(),
    requireRole: async (min: keyof typeof rank) => {
      if (rank[state.role] < rank[min]) throw new ForbiddenError('forbidden')
      return ctx()
    },
    toErrorResponse: (err: unknown) =>
      NextResponse.json(
        { error: err instanceof Error ? err.message : 'error' },
        { status: err instanceof ForbiddenError ? 403 : 500 },
      ),
  }
})

vi.mock('@/lib/automations/admin-client', () => ({
  supabaseAdmin: () => ({
    from: () => ({
      insert: (row: Record<string, unknown>) => {
        state.inserted.push(row)
        return {
          select: () => ({
            single: async () =>
              state.insertError
                ? { data: null, error: state.insertError }
                : { data: { id: 'email-1', ...row }, error: null },
          }),
        }
      },
    }),
  }),
}))

vi.mock('@/lib/email/config', () => ({
  loadEmailConfigRow: async () => state.configRow,
  toSmtpConfig: (row: Record<string, unknown>) => ({
    host: 'smtp.example.com',
    port: 465,
    username: 'me@example.com',
    password: 'secret',
    fromEmail: row.from_email,
    fromName: 'Sales',
    replyTo: null,
  }),
}))

vi.mock('@/lib/email/smtp', async () => {
  class SmtpError extends Error {
    code: string
    detail: string | null
    constructor(code: string, detail: string | null = null) {
      super(code)
      this.code = code
      this.detail = detail
    }
  }
  return {
    SmtpError,
    SMTP_PRIVATE_HOST_ALLOWLIST_ENV: 'EMAIL_SMTP_ALLOWED_PRIVATE_HOSTS',
    sendSmtpMail: async (...args: unknown[]) => {
      state.sendCalls.push(args)
      if (state.sendError) throw state.sendError
      return { messageId: '<m1@example.com>' }
    },
  }
})

import { __resetRateLimitForTests } from '@/lib/rate-limit'
import { SmtpError } from '@/lib/email/smtp'
import { GET, POST } from './route'

function post(body: unknown) {
  return POST(
    new Request('http://localhost/api/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )
}

beforeEach(() => {
  __resetRateLimitForTests()
  state.role = 'agent'
  state.contact = { id: CONTACT_ID, email: 'Bob@Example.com ' }
  state.matches = []
  state.configRow = { from_email: 'sales@example.com' }
  state.sendError = null
  state.inserted = []
  state.insertError = null
  state.sendCalls = []
  state.listFilters = []
  state.listRows = []
})

describe('POST /api/email', () => {
  it('refuses a viewer before reading anything', async () => {
    state.role = 'viewer'
    const res = await post({ contact_id: CONTACT_ID, subject: 'Hi', body: 'Hello' })
    expect(res.status).toBe(403)
    expect(state.sendCalls).toHaveLength(0)
    expect(state.inserted).toHaveLength(0)
  })

  it("sends to the contact's saved address and records it", async () => {
    const res = await post({
      contact_id: CONTACT_ID,
      // A client-supplied address must not override the contact's own.
      to: 'attacker@evil.test',
      cc: 'boss@example.com; bob@example.com',
      subject: ' Quote ',
      body: 'Hello\r\nBob',
    })
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json).toMatchObject({ success: true, logged: true })

    expect(state.sendCalls[0][1]).toEqual({
      to: 'bob@example.com',
      cc: ['boss@example.com'],
      subject: 'Quote',
      text: 'Hello\nBob',
    })
    expect(state.inserted[0]).toMatchObject({
      account_id: 'acct-1',
      contact_id: CONTACT_ID,
      direction: 'outbound',
      status: 'sent',
      from_email: 'sales@example.com',
      to_email: 'bob@example.com',
      cc: ['boss@example.com'],
      subject: 'Quote',
      body_text: 'Hello\nBob',
      smtp_message_id: '<m1@example.com>',
      error_message: null,
      sent_by: 'user-1',
      sent_by_name: 'Asha Rao',
    })
    expect(state.inserted[0].sent_at).toEqual(expect.any(String))
  })

  it('links a typed address to the contact that has it', async () => {
    state.matches = [{ id: CONTACT_ID }]
    const res = await post({ to: 'New@Example.com', subject: 'Hi', body: 'Hello' })
    expect(res.status).toBe(200)
    expect(state.inserted[0]).toMatchObject({
      to_email: 'new@example.com',
      contact_id: CONTACT_ID,
    })
  })

  it('sends to a typed address that is on no contact', async () => {
    const res = await post({ to: 'stranger@example.com', subject: 'Hi', body: 'Hello' })
    expect(res.status).toBe(200)
    expect(state.inserted[0]).toMatchObject({ contact_id: null })
  })

  it.each([
    ['a missing contact', () => (state.contact = null), { contact_id: CONTACT_ID }],
    [
      'a contact without an email',
      () => (state.contact = { id: CONTACT_ID, email: null }),
      { contact_id: CONTACT_ID },
    ],
    ['a malformed contact id', () => {}, { contact_id: 'not-a-uuid' }],
    ['an invalid typed address', () => {}, { to: 'nope' }],
    ['a header-injecting subject', () => {}, { to: 'a@b.com', subject: 'x\nBcc: e@e.com' }],
    ['an empty body', () => {}, { to: 'a@b.com', body: '  ' }],
    ['an invalid CC', () => {}, { to: 'a@b.com', cc: 'nope' }],
  ])('rejects %s without sending', async (_label, arrange, patch) => {
    arrange()
    const res = await post({ subject: 'Hi', body: 'Hello', ...patch })
    expect(res.status).toBe(400)
    expect(state.sendCalls).toHaveLength(0)
    expect(state.inserted).toHaveLength(0)
  })

  it('rejects a body that is not a JSON object', async () => {
    expect((await post('not json')).status).toBe(400)
    expect((await post([1, 2])).status).toBe(400)
  })

  it('says so when no mailbox is connected', async () => {
    state.configRow = null
    const res = await post({ contact_id: CONTACT_ID, subject: 'Hi', body: 'Hello' })
    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('not_configured')
    expect(state.sendCalls).toHaveLength(0)
  })

  it('records a failed send with the reason and returns 502', async () => {
    state.sendError = new SmtpError('auth', '535 Bad credentials')
    const res = await post({ contact_id: CONTACT_ID, subject: 'Hi', body: 'Hello' })
    expect(res.status).toBe(502)
    const json = await res.json()
    expect(json.code).toBe('auth')
    expect(json.error).toContain('535 Bad credentials')
    expect(json.email).toMatchObject({ status: 'failed' })
    expect(state.inserted[0]).toMatchObject({
      status: 'failed',
      sent_at: null,
      smtp_message_id: null,
    })
    expect(state.inserted[0].error_message).toContain('535 Bad credentials')
  })

  it('still reports success when only the history row could not be saved', async () => {
    state.insertError = { message: 'boom' }
    const res = await post({ contact_id: CONTACT_ID, subject: 'Hi', body: 'Hello' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, email: null, logged: false })
  })
})

describe('GET /api/email', () => {
  const get = (query = '') => GET(new Request(`http://localhost/api/email${query}`))

  it('filters by contact and strips filter syntax from the search', async () => {
    state.listRows = [{ id: 'e1', created_at: '2026-01-01T00:00:00Z' }]
    const res = await get(`?contact_id=${CONTACT_ID}&q=${encodeURIComponent('quote,id.eq.1)')}`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ emails: state.listRows, next_before: null })
    expect(state.listFilters).toContainEqual(['eq', 'contact_id', CONTACT_ID])
    expect(state.listFilters).toContainEqual([
      'or',
      'subject.ilike.*quoteid.eq.1*,to_email.ilike.*quoteid.eq.1*',
    ])
  })

  it('returns a cursor when there is another page', async () => {
    state.listRows = Array.from({ length: 51 }, (_, i) => ({
      id: `e${i}`,
      created_at: `2026-01-01T00:00:${String(59 - i).padStart(2, '0')}Z`,
    }))
    const json = await (await get()).json()
    expect(json.emails).toHaveLength(50)
    expect(json.next_before).toBe(state.listRows[49].created_at)
  })

  it.each(['?contact_id=nope', '?before=yesterday-ish'])('rejects %s', async (query) => {
    expect((await get(query)).status).toBe(400)
  })
})
