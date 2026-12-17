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
  attachmentResult: { ok: true, value: [] } as
    | { ok: true; value: Record<string, unknown>[] }
    | { ok: false; error: string },
  loadResult: null as null | { ok: false; error: string },
  attachmentRows: [] as Record<string, unknown>[],
  links: [] as Record<string, unknown>[],
  /** The database has no attachment column or table (075 not applied). */
  schemaMissing: false,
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
        let selected = ''
        const chain =
          (name: string) =>
          (...args: unknown[]) => {
            if (table === 'emails') state.listFilters.push([name, ...args])
            if (name === 'select') selected = String(args[0])
            return b
          }
        for (const m of ['select', 'eq', 'ilike', 'order', 'limit', 'or', 'lt', 'gt']) b[m] = chain(m)
        b.maybeSingle = async () => {
          if (table === 'contacts') return { data: state.contact, error: null }
          if (table === 'profiles') return { data: { full_name: 'Asha Rao' }, error: null }
          return { data: null, error: null }
        }
        // Awaiting the builder itself is how list queries resolve.
        b.then = (resolve: (value: unknown) => unknown) => {
          if (table === 'emails' && state.schemaMissing && selected.includes('email_attachments')) {
            return resolve({
              data: null,
              error: {
                code: 'PGRST200',
                message: "Could not find a relationship between 'emails' and 'email_attachments'",
              },
            })
          }
          return resolve({
            data: table === 'contacts' ? state.matches : state.listRows,
            error: null,
          })
        }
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

vi.mock('@/lib/email/attachments', () => ({
  parseDocumentIds: (input: unknown) =>
    Array.isArray(input) || input == null
      ? { ok: true, value: (input as string[] | null) ?? [] }
      : { ok: false, error: 'attachmentsInvalid' },
  resolveAttachments: async () => state.attachmentResult,
  loadAttachments: async (metas: Record<string, unknown>[]) =>
    state.loadResult ?? {
      ok: true,
      value: metas.map((m) => ({ ...m, content: Buffer.from('bytes') })),
    },
}))

vi.mock('@/lib/documents/store', () => ({
  addLinks: async (_db: unknown, args: Record<string, unknown>) => {
    state.links.push(args)
  },
}))

vi.mock('@/lib/documents/s3', () => ({
  DocumentStorageConfigError: class DocumentStorageConfigError extends Error {},
}))

vi.mock('@/lib/automations/admin-client', () => ({
  supabaseAdmin: () => ({
    from: (table: string) => ({
      insert: (row: Record<string, unknown> | Record<string, unknown>[]) => {
        if (table === 'email_attachments') {
          const rows = (row as Record<string, unknown>[]).map((r, i) => ({ id: `att-${i}`, ...r }))
          state.attachmentRows.push(...rows)
          return { select: async () => ({ data: rows, error: null }) }
        }
        row = row as Record<string, unknown>
        if (state.schemaMissing && 'attachment_count' in row) {
          return {
            select: () => ({
              single: async () => ({
                data: null,
                error: {
                  code: 'PGRST204',
                  message: "Could not find the 'attachment_count' column of 'emails'",
                },
              }),
            }),
          }
        }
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
  state.attachmentResult = { ok: true, value: [] }
  state.loadResult = null
  state.attachmentRows = []
  state.links = []
  state.schemaMissing = false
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
      attachments: [],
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

  describe('attachments', () => {
    const DOC = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const meta = {
      documentId: DOC,
      name: 'quote.pdf',
      mimeType: 'application/pdf',
      size: 5,
      storageKey: 'accounts/acct-1/doc/quote.pdf',
    }

    it('sends the files, records them and keeps them on the contact', async () => {
      state.attachmentResult = { ok: true, value: [meta] }
      const res = await post({
        contact_id: CONTACT_ID,
        subject: 'Quote',
        body: 'Attached.',
        document_ids: [DOC],
      })
      expect(res.status).toBe(200)
      const json = await res.json()

      const sent = state.sendCalls[0][1] as { attachments: Record<string, unknown>[] }
      expect(sent.attachments).toEqual([
        { filename: 'quote.pdf', content: Buffer.from('bytes'), contentType: 'application/pdf' },
      ])
      expect(state.inserted[0]).toMatchObject({ attachment_count: 1 })
      expect(state.attachmentRows).toEqual([
        {
          id: 'att-0',
          email_id: 'email-1',
          document_id: DOC,
          name: 'quote.pdf',
          mime_type: 'application/pdf',
          size_bytes: 5,
          position: 0,
        },
      ])
      expect(json.email.attachments).toHaveLength(1)
      expect(state.links).toEqual([
        {
          documentId: DOC,
          accountId: 'acct-1',
          userId: 'user-1',
          contactIds: [CONTACT_ID],
          dealIds: [],
        },
      ])
    })

    it('does not link files when the email went to no contact', async () => {
      state.attachmentResult = { ok: true, value: [meta] }
      await post({ to: 'stranger@example.com', subject: 'Hi', body: 'x', document_ids: [DOC] })
      expect(state.attachmentRows).toHaveLength(1)
      expect(state.links).toHaveLength(0)
    })

    it.each([
      ['a file the caller cannot use', () => (state.attachmentResult = { ok: false, error: 'attachmentNotFound' })],
      ['files over the size limit', () => (state.attachmentResult = { ok: false, error: 'attachmentsTooLarge' })],
      [
        'a file missing from storage',
        () => {
          state.attachmentResult = { ok: true, value: [meta] }
          state.loadResult = { ok: false, error: 'attachmentNotFound' }
        },
      ],
    ])('rejects %s without sending', async (_label, arrange) => {
      arrange()
      const res = await post({ contact_id: CONTACT_ID, subject: 'Hi', body: 'x', document_ids: [DOC] })
      expect(res.status).toBe(400)
      expect(state.sendCalls).toHaveLength(0)
      expect(state.inserted).toHaveLength(0)
    })

    it('rejects attachments given as anything but a list of ids', async () => {
      const res = await post({ contact_id: CONTACT_ID, subject: 'Hi', body: 'x', document_ids: '/etc/passwd' })
      expect(res.status).toBe(400)
      expect(state.sendCalls).toHaveLength(0)
    })

    it('records the files of a failed send but does not link them', async () => {
      state.attachmentResult = { ok: true, value: [meta] }
      state.sendError = new SmtpError('connection')
      const res = await post({ contact_id: CONTACT_ID, subject: 'Hi', body: 'x', document_ids: [DOC] })
      expect(res.status).toBe(502)
      expect(state.attachmentRows).toHaveLength(1)
      expect(state.links).toHaveLength(0)
    })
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
      'subject.ilike.*quoteid.eq.1*,to_email.ilike.*quoteid.eq.1*,body_text.ilike.*quoteid.eq.1*',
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

  it('filters by status and by having attachments', async () => {
    await get('?status=failed&has_attachments=1')
    expect(state.listFilters).toContainEqual(['eq', 'status', 'failed'])
    expect(state.listFilters).toContainEqual(['gt', 'attachment_count', 0])
  })

  it('ignores an unknown status', async () => {
    await get('?status=draft')
    expect(state.listFilters.some(([name, column]) => name === 'eq' && column === 'status')).toBe(false)
  })

  it.each(['?contact_id=nope', '?before=yesterday-ish'])('rejects %s', async (query) => {
    expect((await get(query)).status).toBe(400)
  })
})

describe('when the attachment migration has not been applied', () => {
  beforeEach(() => {
    state.schemaMissing = true
  })

  it('still records a sent email', async () => {
    const res = await post({ contact_id: CONTACT_ID, subject: 'Hi', body: 'Hello' })
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.logged).toBe(true)
    expect(json.email).toMatchObject({ id: 'email-1', attachment_count: 0, attachments: [] })
    expect(state.inserted).toHaveLength(1)
    expect(state.inserted[0]).not.toHaveProperty('attachment_count')
  })

  it('still lists emails, without attachments', async () => {
    state.listRows = [{ id: 'email-1', created_at: '2026-01-01T00:00:00Z' }]
    const res = await GET(new Request('http://localhost/api/email'))
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.emails).toEqual([
      { id: 'email-1', created_at: '2026-01-01T00:00:00Z', attachment_count: 0, attachments: [] },
    ])
  })

  it('shows an empty "with attachments" folder instead of an error', async () => {
    state.listRows = [{ id: 'email-1', created_at: '2026-01-01T00:00:00Z' }]
    const res = await GET(new Request('http://localhost/api/email?has_attachments=1'))
    expect(res.status).toBe(200)
    expect((await res.json()).emails).toEqual([])
  })
})
