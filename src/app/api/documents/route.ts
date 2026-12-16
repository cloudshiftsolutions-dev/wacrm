import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'

import { getCurrentAccount, requireRole } from '@/lib/auth/account'
import {
  DOCUMENT_SOURCES,
  UPLOAD_URL_TTL_SECONDS,
  isUuid,
  parseUploadRequest,
  storageKeyFor,
  type DocumentSource,
} from '@/lib/documents/model'
import { documentErrorResponse, readJson } from '@/lib/documents/respond'
import { presignUpload } from '@/lib/documents/s3'
import {
  DocumentError,
  addLinks,
  deleteDocumentRow,
  getDocument,
  insertDocument,
  listDocuments,
} from '@/lib/documents/store'

const MAX_LIMIT = 100

/**
 * GET /api/documents
 *   ?contact_id= | ?deal_id=   files linked to that record
 *   ?folder_id=<uuid|none>     ?source=library|contact|deal|inbox
 *   ?unlinked=1 | ?linked_to=contact|deal    ?q=<name contains>
 *   ?limit= (default 50, max 100)  ?offset=
 */
export async function GET(request: Request) {
  try {
    const ctx = await getCurrentAccount()
    const p = new URL(request.url).searchParams
    const uuidParam = (key: string): string | undefined => {
      const v = p.get(key)
      if (!v) return undefined
      if (!isUuid(v)) throw new DocumentError('invalidRequest')
      return v
    }
    const folder = p.get('folder_id')
    const source = p.get('source')
    if (source && !(DOCUMENT_SOURCES as readonly string[]).includes(source)) {
      throw new DocumentError('invalidRequest')
    }
    const linkedTo = p.get('linked_to')
    if (linkedTo && linkedTo !== 'contact' && linkedTo !== 'deal') {
      throw new DocumentError('invalidRequest')
    }
    const limit = Math.min(MAX_LIMIT, Math.max(1, Number(p.get('limit')) || 50))
    const offset = Math.max(0, Number(p.get('offset')) || 0)

    const result = await listDocuments(ctx.supabase, {
      contactId: uuidParam('contact_id'),
      dealId: uuidParam('deal_id'),
      folderId: folder === 'none' ? 'none' : uuidParam('folder_id'),
      source: (source as DocumentSource | null) ?? undefined,
      linkedTo: (linkedTo as 'contact' | 'deal' | null) ?? undefined,
      unlinked: p.get('unlinked') === '1',
      q: p.get('q')?.trim().slice(0, 100) || undefined,
      limit,
      offset,
    })
    return NextResponse.json({ ...result, limit, offset })
  } catch (err) {
    return documentErrorResponse(err)
  }
}

/**
 * POST /api/documents — start an upload.
 * Body: { name, size, mime_type?, folder_id?, contact_ids?, deal_ids? }
 *
 * Creates a pending document and returns a presigned URL. The browser
 * PUTs the file straight to the bucket with the returned headers, then
 * calls POST /api/documents/:id/complete.
 */
export async function POST(request: Request) {
  try {
    const ctx = await requireRole('agent')
    const parsed = parseUploadRequest(await readJson(request))
    if (!parsed.ok) throw new DocumentError(parsed.code)
    const input = parsed.value

    const id = randomUUID()
    const storageKey = storageKeyFor(ctx.accountId, id, input.name)
    // Sign first: a storage misconfiguration should fail before any row exists.
    const url = await presignUpload(storageKey, {
      contentType: input.mimeType,
      contentLength: input.size,
      expiresIn: UPLOAD_URL_TTL_SECONDS,
    })

    await insertDocument(ctx.supabase, {
      id,
      accountId: ctx.accountId,
      userId: ctx.userId,
      name: input.name,
      mimeType: input.mimeType,
      size: input.size,
      kind: input.kind,
      storageKey,
      folderId: input.folderId,
      source: input.source,
      status: 'pending',
    })
    try {
      await addLinks(ctx.supabase, {
        documentId: id,
        accountId: ctx.accountId,
        userId: ctx.userId,
        contactIds: input.contactIds,
        dealIds: input.dealIds,
      })
    } catch (err) {
      await deleteDocumentRow(ctx.supabase, id).catch(() => {})
      throw err
    }

    return NextResponse.json(
      {
        document: await getDocument(ctx.supabase, id),
        upload: {
          method: 'PUT',
          url,
          headers: { 'Content-Type': input.mimeType },
          expires_in: UPLOAD_URL_TTL_SECONDS,
        },
      },
      { status: 201 },
    )
  } catch (err) {
    return documentErrorResponse(err)
  }
}
