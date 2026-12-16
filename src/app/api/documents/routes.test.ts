import { beforeEach, describe, expect, it, vi } from 'vitest'

const ACCOUNT = '7f3a1c2e-0000-4000-8000-0000000000aa'
const OTHER = '99999999-0000-4000-8000-000000000000'
const DOC = '11111111-2222-4333-8444-555555555555'

const store = vi.hoisted(() => ({
  insertDocument: vi.fn(),
  addLinks: vi.fn(),
  deleteDocumentRow: vi.fn(),
  getDocument: vi.fn(),
  getStorageRef: vi.fn(),
  listDocuments: vi.fn(),
}))
const auth = vi.hoisted(() => ({ role: 'agent' as string }))

vi.mock('@/lib/auth/account', () => {
  class ForbiddenError extends Error {}
  const ctx = () => ({ supabase: {}, userId: 'user-1', accountId: ACCOUNT, role: auth.role })
  return {
    getCurrentAccount: async () => ctx(),
    requireRole: async (min: string) => {
      if (auth.role === 'viewer' && min !== 'viewer') throw new ForbiddenError('forbidden')
      return ctx()
    },
    toErrorResponse: (err: unknown) =>
      Response.json({ error: 'x' }, { status: err instanceof ForbiddenError ? 403 : 500 }),
  }
})
vi.mock('@/lib/documents/store', async (original) => ({
  ...(await original<typeof import('@/lib/documents/store')>()),
  ...store,
}))

import { __resetDocumentStorage } from '@/lib/documents/s3'
import { DocumentError } from '@/lib/documents/store'
import { GET as download } from './[id]/download/route'
import { GET as list, POST as startUpload } from './route'

const post = (body: unknown) =>
  startUpload(new Request('http://x/api/documents', { method: 'POST', body: JSON.stringify(body) }))
const get = (id: string, qs = '') =>
  download(new Request(`http://x/api/documents/${id}/download${qs}`), {
    params: Promise.resolve({ id }),
  })
const ready = (accountId: string) => ({
  id: DOC,
  account_id: ACCOUNT,
  storage_key: `accounts/${accountId}/${DOC}/quote.pdf`,
  name: 'Quote "final".pdf',
  mime_type: 'application/pdf',
  kind: 'pdf',
  size_bytes: 10,
  status: 'ready',
})

beforeEach(() => {
  vi.clearAllMocks()
  auth.role = 'agent'
  process.env.S3_ENDPOINT = 'https://s3.test.invalid'
  process.env.S3_ACCESS_KEY_ID = 'test-key'
  process.env.S3_SECRET_ACCESS_KEY = 'test-secret'
  process.env.S3_DOCUMENTS_BUCKET = 'docs'
  __resetDocumentStorage()
  store.getDocument.mockResolvedValue({ id: DOC })
  store.deleteDocumentRow.mockResolvedValue('unused')
})

describe('POST /api/documents', () => {
  it('creates a pending row and returns a signed PUT under the account prefix', async () => {
    const res = await post({ name: 'Quote.pdf', size: 2048, mime_type: 'application/pdf' })
    expect(res.status).toBe(201)
    const { upload } = await res.json()
    const row = store.insertDocument.mock.calls[0][1]
    expect(row).toMatchObject({ accountId: ACCOUNT, status: 'pending', size: 2048, kind: 'pdf' })
    expect(row.storageKey).toBe(`accounts/${ACCOUNT}/${row.id}/quote.pdf`)

    const url = new URL(upload.url)
    expect(url.pathname).toBe(`/docs/${row.storageKey}`)
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host')
    expect(url.searchParams.has('x-amz-checksum-crc32')).toBe(false)
    expect(upload.headers).toEqual({ 'Content-Type': 'application/pdf' })
  })

  it('rejects oversize files before touching the database', async () => {
    const res = await post({ name: 'big.zip', size: 100 * 1024 * 1024 + 1 })
    expect(res.status).toBe(413)
    expect((await res.json()).code).toBe('tooLarge')
    expect(store.insertDocument).not.toHaveBeenCalled()
  })

  it('removes the row again when a link target is invalid', async () => {
    store.addLinks.mockRejectedValue(new DocumentError('invalidTarget'))
    const res = await post({ name: 'a.pdf', size: 1, deal_ids: [DOC] })
    expect(res.status).toBe(422)
    expect(store.deleteDocumentRow).toHaveBeenCalledWith({}, store.insertDocument.mock.calls[0][1].id)
  })

  it('refuses viewers', async () => {
    auth.role = 'viewer'
    expect((await post({ name: 'a.pdf', size: 1 })).status).toBe(403)
  })

  it('answers 503 when storage is not configured', async () => {
    delete process.env.S3_SECRET_ACCESS_KEY
    __resetDocumentStorage()
    const res = await post({ name: 'a.pdf', size: 1 })
    expect(res.status).toBe(503)
    expect(store.insertDocument).not.toHaveBeenCalled()
  })
})

describe('GET /api/documents', () => {
  it('passes validated filters through and clamps the page size', async () => {
    store.listDocuments.mockResolvedValue({ documents: [], total: 0 })
    const res = await list(
      new Request(`http://x/api/documents?contact_id=${DOC}&folder_id=none&unlinked=1&limit=999`),
    )
    expect(res.status).toBe(200)
    expect(store.listDocuments.mock.calls[0][1]).toMatchObject({
      contactId: DOC,
      folderId: 'none',
      unlinked: true,
      limit: 100,
      offset: 0,
    })
  })
  it('rejects malformed ids', async () => {
    const res = await list(new Request('http://x/api/documents?deal_id=1%20or%201'))
    expect(res.status).toBe(400)
  })
})

describe('GET /api/documents/:id/download', () => {
  it('redirects to a 15-minute signed URL that forces a download', async () => {
    store.getStorageRef.mockResolvedValue(ready(ACCOUNT))
    const res = await get(DOC)
    expect(res.status).toBe(302)
    const url = new URL(res.headers.get('location')!)
    expect(url.searchParams.get('X-Amz-Expires')).toBe('900')
    expect(url.searchParams.get('response-content-disposition')).toContain('attachment;')
    expect(url.searchParams.get('response-content-type')).toBe('application/octet-stream')
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('previews safe types inline when asked', async () => {
    store.getStorageRef.mockResolvedValue(ready(ACCOUNT))
    const res = await get(DOC, '?inline=1&format=json')
    const { url, expires_in } = await res.json()
    expect(expires_in).toBe(900)
    expect(new URL(url).searchParams.get('response-content-disposition')).toContain('inline;')
  })

  it('never signs a key outside the caller account', async () => {
    store.getStorageRef.mockResolvedValue(ready(OTHER))
    expect((await get(DOC)).status).toBe(404)
  })

  it('hides files whose upload was never confirmed', async () => {
    store.getStorageRef.mockResolvedValue({ ...ready(ACCOUNT), status: 'pending' })
    expect((await get(DOC)).status).toBe(404)
  })

  it('treats a malformed id as not found', async () => {
    expect((await get('nope')).status).toBe(404)
    expect(store.getStorageRef).not.toHaveBeenCalled()
  })
})
