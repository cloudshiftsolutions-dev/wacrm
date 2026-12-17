import { NextResponse } from 'next/server'

import { getCurrentAccount } from '@/lib/auth/account'
import {
  DOCUMENT_URL_TTL_SECONDS,
  contentDisposition,
  inlineContentType,
  keyBelongsToAccount,
} from '@/lib/documents/model'
import { documentErrorResponse, requireId } from '@/lib/documents/respond'
import { presignDownload } from '@/lib/documents/s3'
import { DocumentError, getStorageRef } from '@/lib/documents/store'

/**
 * GET /api/documents/:id/download
 *   default        302 to a signed URL that downloads the file
 *   ?inline=1      same, but shown in the browser when the type is safe
 *   ?format=json   { url, expires_in } instead of a redirect (copy link)
 *
 * The signed URL works for 15 minutes and for this one object only.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await getCurrentAccount()
    const id = requireId((await params).id)
    const ref = await getStorageRef(ctx.supabase, id)
    if (ref.status !== 'ready' || !keyBelongsToAccount(ref.storage_key, ctx.accountId)) {
      throw new DocumentError('notFound')
    }

    const p = new URL(request.url).searchParams
    const inlineType = p.get('inline') === '1' ? inlineContentType(ref.name, ref.mime_type) : null
    const inline = inlineType !== null
    const url = await presignDownload(ref.storage_key, {
      expiresIn: DOCUMENT_URL_TTL_SECONDS,
      contentDisposition: contentDisposition(ref.name, inline),
      // Anything not previewed is served as opaque bytes, whatever was uploaded.
      contentType: inlineType ?? 'application/octet-stream',
    })

    if (p.get('format') === 'json') {
      return NextResponse.json(
        { url, expires_in: DOCUMENT_URL_TTL_SECONDS },
        { headers: { 'Cache-Control': 'no-store' } },
      )
    }
    const response = NextResponse.redirect(url, 302)
    response.headers.set('Cache-Control', 'no-store')
    response.headers.set('Referrer-Policy', 'no-referrer')
    return response
  } catch (err) {
    return documentErrorResponse(err)
  }
}
