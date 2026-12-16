import { NextResponse } from 'next/server'

import { toErrorResponse } from '@/lib/auth/account'
import { getT } from '@/lib/i18n/translate'
import { isUuid } from './model'
import { DocumentStorageConfigError } from './s3'
import { DocumentError } from './store'

const t = getT('Api')

/** One catch-all for document routes: typed errors keep their status and code. */
export function documentErrorResponse(err: unknown): NextResponse {
  if (err instanceof DocumentError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
  }
  if (err instanceof DocumentStorageConfigError) {
    console.error('[documents]', err.message)
    return NextResponse.json(
      { error: t('documents.storageNotConfigured'), code: 'storage_not_configured' },
      { status: 503 },
    )
  }
  // AWS SDK errors carry $metadata; anything from the bucket is a 502.
  if (err && typeof err === 'object' && '$metadata' in err) {
    console.error('[documents] storage error:', err)
    return NextResponse.json(
      { error: t('documents.storageFailed'), code: 'storageFailed' },
      { status: 502 },
    )
  }
  return toErrorResponse(err)
}

/** Route `[id]` segments are user input; a malformed id is just "not found". */
export function requireId(id: string, code: 'notFound' | 'folderNotFound' = 'notFound'): string {
  if (!isUuid(id)) throw new DocumentError(code)
  return id.toLowerCase()
}

export async function readJson(request: Request): Promise<unknown> {
  return request.json().catch(() => null)
}
