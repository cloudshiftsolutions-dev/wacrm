import { NextResponse } from 'next/server'

import { requireRole } from '@/lib/auth/account'
import { keyBelongsToAccount } from '@/lib/documents/model'
import { documentErrorResponse, requireId } from '@/lib/documents/respond'
import { deleteObject, statObject } from '@/lib/documents/s3'
import {
  DocumentError,
  deleteDocumentRow,
  getDocument,
  getStorageRef,
  updateDocument,
} from '@/lib/documents/store'

/**
 * POST /api/documents/:id/complete — confirm the browser's direct
 * upload. The object must exist in the bucket at the declared size;
 * only then does the document become visible.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole('agent')
    const id = requireId((await params).id)
    const ref = await getStorageRef(ctx.supabase, id)
    if (!keyBelongsToAccount(ref.storage_key, ctx.accountId)) throw new DocumentError('notFound')

    if (ref.status !== 'ready') {
      const stat = await statObject(ref.storage_key)
      if (!stat) throw new DocumentError('notUploaded')
      if (stat.size !== ref.size_bytes) {
        await deleteObject(ref.storage_key).catch(() => {})
        await deleteDocumentRow(ctx.supabase, id).catch(() => {})
        throw new DocumentError('sizeMismatch')
      }
      await updateDocument(ctx.supabase, id, { status: 'ready' })
    }
    return NextResponse.json({ document: await getDocument(ctx.supabase, id) })
  } catch (err) {
    return documentErrorResponse(err)
  }
}
