import { beforeEach, describe, expect, it, vi } from 'vitest'

const readObjectBytesMock = vi.fn()
vi.mock('@/lib/documents/s3', () => ({
  readObjectBytes: (...args: unknown[]) => readObjectBytesMock(...args),
}))

import type { SupabaseClient } from '@supabase/supabase-js'

import {
  loadAttachments,
  MAX_ATTACHMENTS_BYTES,
  parseDocumentIds,
  resolveAttachments,
  type AttachmentMeta,
} from './attachments'

const ACCOUNT = '11111111-1111-4111-8111-111111111111'
const OTHER = '99999999-9999-4999-8999-999999999999'
const DOC_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const DOC_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function doc(id: string, patch: Record<string, unknown> = {}) {
  return {
    id,
    account_id: ACCOUNT,
    name: `${id.slice(0, 1)}.pdf`,
    mime_type: 'application/pdf',
    size_bytes: 1000,
    status: 'ready',
    storage_key: `accounts/${ACCOUNT}/${id}/file.pdf`,
    ...patch,
  }
}

function dbWith(rows: Record<string, unknown>[]) {
  const seen: unknown[] = []
  const db = {
    from: () => ({
      select: () => ({
        in: async (_column: string, ids: unknown) => {
          seen.push(ids)
          return { data: rows, error: null }
        },
      }),
    }),
  } as unknown as SupabaseClient
  return { db, seen }
}

beforeEach(() => {
  readObjectBytesMock.mockReset()
})

describe('parseDocumentIds', () => {
  it('treats a missing field as no attachments', () => {
    expect(parseDocumentIds(undefined)).toEqual({ ok: true, value: [] })
    expect(parseDocumentIds(null)).toEqual({ ok: true, value: [] })
  })

  it('keeps unique ids in order', () => {
    expect(parseDocumentIds([DOC_B, DOC_A, DOC_B])).toEqual({ ok: true, value: [DOC_B, DOC_A] })
  })

  it.each([['a string', DOC_A], ['a path', ['/etc/passwd']], ['a number', [7]], ['an object', {}]])(
    'rejects %s',
    (_label, input) => {
      expect(parseDocumentIds(input)).toEqual({ ok: false, error: 'attachmentsInvalid' })
    },
  )

  it('allows ten and rejects eleven', () => {
    const ids = Array.from(
      { length: 11 },
      (_, i) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, '0')}`,
    )
    expect(parseDocumentIds(ids.slice(0, 10)).ok).toBe(true)
    expect(parseDocumentIds(ids)).toEqual({ ok: false, error: 'attachmentsTooMany' })
  })
})

describe('resolveAttachments', () => {
  it('does not query when there is nothing to attach', async () => {
    const { db, seen } = dbWith([])
    await expect(resolveAttachments(db, ACCOUNT, [])).resolves.toEqual({ ok: true, value: [] })
    expect(seen).toHaveLength(0)
  })

  it('returns the files in the order they were attached', async () => {
    const { db } = dbWith([doc(DOC_A), doc(DOC_B, { mime_type: '' })])
    const result = await resolveAttachments(db, ACCOUNT, [DOC_B, DOC_A])
    expect(result).toEqual({
      ok: true,
      value: [
        {
          documentId: DOC_B,
          name: 'b.pdf',
          mimeType: 'application/octet-stream',
          size: 1000,
          storageKey: `accounts/${ACCOUNT}/${DOC_B}/file.pdf`,
        },
        {
          documentId: DOC_A,
          name: 'a.pdf',
          mimeType: 'application/pdf',
          size: 1000,
          storageKey: `accounts/${ACCOUNT}/${DOC_A}/file.pdf`,
        },
      ],
    })
  })

  it.each([
    ['a document that is not visible', []],
    ['a document in another account', [doc(DOC_A, { account_id: OTHER })]],
    ['an upload that never finished', [doc(DOC_A, { status: 'pending' })]],
    [
      "a key outside the account's folder",
      [doc(DOC_A, { storage_key: `accounts/${OTHER}/${DOC_A}/file.pdf` })],
    ],
  ])('refuses %s', async (_label, rows) => {
    const { db } = dbWith(rows)
    await expect(resolveAttachments(db, ACCOUNT, [DOC_A])).resolves.toEqual({
      ok: false,
      error: 'attachmentNotFound',
    })
  })

  it('refuses files that together exceed the limit', async () => {
    const half = MAX_ATTACHMENTS_BYTES / 2
    const { db } = dbWith([doc(DOC_A, { size_bytes: half }), doc(DOC_B, { size_bytes: half + 1 })])
    await expect(resolveAttachments(db, ACCOUNT, [DOC_A, DOC_B])).resolves.toEqual({
      ok: false,
      error: 'attachmentsTooLarge',
    })
  })
})

describe('loadAttachments', () => {
  const meta = (id: string): AttachmentMeta => ({
    documentId: id,
    name: 'file.pdf',
    mimeType: 'application/pdf',
    size: 3,
    storageKey: `accounts/${ACCOUNT}/${id}/file.pdf`,
  })

  it('reads each file and shrinks the budget as it goes', async () => {
    readObjectBytesMock
      .mockResolvedValueOnce(new Uint8Array([1, 2, 3]))
      .mockResolvedValueOnce(new Uint8Array([4, 5]))
    const result = await loadAttachments([meta(DOC_A), meta(DOC_B)])
    expect(result.ok && result.value.map((a) => [...a.content])).toEqual([
      [1, 2, 3],
      [4, 5],
    ])
    // The size recorded is what was actually read.
    expect(result.ok && result.value[1].size).toBe(2)
    expect(readObjectBytesMock.mock.calls[0][1]).toBe(MAX_ATTACHMENTS_BYTES)
    expect(readObjectBytesMock.mock.calls[1][1]).toBe(MAX_ATTACHMENTS_BYTES - 3)
  })

  it('fails when a file is gone from storage', async () => {
    readObjectBytesMock.mockResolvedValue(null)
    await expect(loadAttachments([meta(DOC_A)])).resolves.toEqual({
      ok: false,
      error: 'attachmentNotFound',
    })
  })

  it('fails when the real bytes are over the limit', async () => {
    readObjectBytesMock.mockResolvedValue('too_large')
    await expect(loadAttachments([meta(DOC_A)])).resolves.toEqual({
      ok: false,
      error: 'attachmentsTooLarge',
    })
  })
})
