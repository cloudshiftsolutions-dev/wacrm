import { NextResponse } from 'next/server'

import { getCurrentAccount } from '@/lib/auth/account'
import {
  TEXT_PREVIEW_MAX_BYTES,
  keyBelongsToAccount,
  previewMode,
} from '@/lib/documents/model'
import { documentErrorResponse, requireId } from '@/lib/documents/respond'
import { readObjectText } from '@/lib/documents/s3'
import { DocumentError, getStorageRef } from '@/lib/documents/store'

/**
 * GET /api/documents/:id/text — the start of a plain-text file for the
 * in-app viewer: { text, truncated }. Returned as JSON and rendered as
 * text by the client, so file content is never interpreted as markup.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await getCurrentAccount()
    const id = requireId((await params).id)
    const ref = await getStorageRef(ctx.supabase, id)
    if (ref.status !== 'ready' || !keyBelongsToAccount(ref.storage_key, ctx.accountId)) {
      throw new DocumentError('notFound')
    }
    if (previewMode(ref.name, ref.mime_type) !== 'text') {
      throw new DocumentError('noPreview')
    }
    const preview = await readObjectText(ref.storage_key, TEXT_PREVIEW_MAX_BYTES)
    if (!preview) throw new DocumentError('notFound')
    return NextResponse.json(preview, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    return documentErrorResponse(err)
  }
}
