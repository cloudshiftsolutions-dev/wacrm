import { NextResponse } from 'next/server'

import { getCurrentAccount, requireRole } from '@/lib/auth/account'
import { cleanFileName, isUuid, keyBelongsToAccount } from '@/lib/documents/model'
import { documentErrorResponse, readJson, requireId } from '@/lib/documents/respond'
import { deleteObject } from '@/lib/documents/s3'
import {
  DocumentError,
  deleteDocumentRow,
  getDocument,
  getStorageRef,
  updateDocument,
} from '@/lib/documents/store'

type Params = { params: Promise<{ id: string }> }

export async function GET(_request: Request, { params }: Params) {
  try {
    const ctx = await getCurrentAccount()
    const id = requireId((await params).id)
    const [document, ref] = await Promise.all([
      getDocument(ctx.supabase, id),
      getStorageRef(ctx.supabase, id),
    ])
    return NextResponse.json({ document: { ...document, storage_key: ref.storage_key } })
  } catch (err) {
    return documentErrorResponse(err)
  }
}

/** PATCH — rename and/or move. Body: { name?, folder_id? (uuid or null) } */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const ctx = await requireRole('agent')
    const id = requireId((await params).id)
    const body = (await readJson(request)) as Record<string, unknown> | null
    if (!body || typeof body !== 'object') throw new DocumentError('invalidRequest')

    const patch: { name?: string; folder_id?: string | null } = {}
    if ('name' in body) {
      const name = cleanFileName(body.name)
      if (!name) throw new DocumentError('invalidName')
      patch.name = name
    }
    if ('folder_id' in body) {
      if (body.folder_id !== null && !isUuid(body.folder_id)) {
        throw new DocumentError('invalidTarget')
      }
      patch.folder_id = body.folder_id as string | null
    }
    if (!Object.keys(patch).length) throw new DocumentError('invalidRequest')

    await updateDocument(ctx.supabase, id, patch)
    return NextResponse.json({ document: await getDocument(ctx.supabase, id) })
  } catch (err) {
    return documentErrorResponse(err)
  }
}

/** DELETE — removes the file everywhere it is linked. Not reversible. */
export async function DELETE(_request: Request, { params }: Params) {
  try {
    const ctx = await requireRole('agent')
    const id = requireId((await params).id)
    const storageKey = await deleteDocumentRow(ctx.supabase, id)
    if (keyBelongsToAccount(storageKey, ctx.accountId)) {
      // The row is gone, so the file is already unreachable. A failed
      // object delete only leaves unused bytes behind; log and move on.
      await deleteObject(storageKey).catch((err) =>
        console.error('[documents] object delete failed, orphan left:', storageKey, err),
      )
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    return documentErrorResponse(err)
  }
}
