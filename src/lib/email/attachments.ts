import type { SupabaseClient } from '@supabase/supabase-js'

import { isUuid, keyBelongsToAccount } from '@/lib/documents/model'
import { readObjectBytes } from '@/lib/documents/s3'
import { MAX_ATTACHMENTS, MAX_ATTACHMENTS_BYTES } from './types'
import type { Result } from './validate'

// Attachments are documents. The composer uploads a file into the
// documents library first; the send route is given document ids and
// reads the bytes from storage here. Nothing is accepted by path or
// URL, so a caller can only attach a file their account already holds.

export { MAX_ATTACHMENTS, MAX_ATTACHMENTS_BYTES }

export interface AttachmentMeta {
  documentId: string
  name: string
  mimeType: string
  size: number
  storageKey: string
}

export interface LoadedAttachment extends AttachmentMeta {
  content: Buffer
}

/** `document_ids` from the request body: unique UUIDs, at most ten. */
export function parseDocumentIds(input: unknown): Result<string[]> {
  if (input == null) return { ok: true, value: [] }
  if (!Array.isArray(input)) return { ok: false, error: 'attachmentsInvalid' }
  const ids: string[] = []
  for (const value of input) {
    if (!isUuid(value)) return { ok: false, error: 'attachmentsInvalid' }
    if (!ids.includes(value)) ids.push(value)
  }
  if (ids.length > MAX_ATTACHMENTS) return { ok: false, error: 'attachmentsTooMany' }
  return { ok: true, value: ids }
}

/**
 * Look the documents up through the caller's own client, so RLS decides
 * which files they can see. Every id must be a finished upload in the
 * caller's account, and together they must fit the size limit.
 */
export async function resolveAttachments(
  db: SupabaseClient,
  accountId: string,
  ids: string[],
): Promise<Result<AttachmentMeta[]>> {
  if (ids.length === 0) return { ok: true, value: [] }

  const { data, error } = await db
    .from('documents')
    .select('id, account_id, name, mime_type, size_bytes, status, storage_key')
    .in('id', ids)
  if (error) throw error

  const byId = new Map((data ?? []).map((row) => [row.id as string, row]))
  const out: AttachmentMeta[] = []
  let total = 0
  for (const id of ids) {
    const row = byId.get(id)
    if (
      !row ||
      row.account_id !== accountId ||
      row.status !== 'ready' ||
      !keyBelongsToAccount(row.storage_key as string, accountId)
    ) {
      return { ok: false, error: 'attachmentNotFound' }
    }
    total += Number(row.size_bytes)
    out.push({
      documentId: id,
      name: row.name as string,
      mimeType: (row.mime_type as string) || 'application/octet-stream',
      size: Number(row.size_bytes),
      storageKey: row.storage_key as string,
    })
  }
  if (total > MAX_ATTACHMENTS_BYTES) return { ok: false, error: 'attachmentsTooLarge' }
  return { ok: true, value: out }
}

/** Read every attachment from storage. The limit is enforced again on
 *  the real bytes, in case a stored size was wrong. */
export async function loadAttachments(
  metas: AttachmentMeta[],
): Promise<Result<LoadedAttachment[]>> {
  const out: LoadedAttachment[] = []
  let remaining = MAX_ATTACHMENTS_BYTES
  for (const meta of metas) {
    const bytes = await readObjectBytes(meta.storageKey, remaining)
    if (bytes === null) return { ok: false, error: 'attachmentNotFound' }
    if (bytes === 'too_large') return { ok: false, error: 'attachmentsTooLarge' }
    remaining -= bytes.byteLength
    out.push({ ...meta, size: bytes.byteLength, content: Buffer.from(bytes) })
  }
  return { ok: true, value: out }
}
