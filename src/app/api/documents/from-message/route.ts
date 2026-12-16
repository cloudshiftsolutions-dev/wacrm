import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'

import { requireRole } from '@/lib/auth/account'
import {
  DOCUMENT_MAX_BYTES,
  documentKind,
  extensionOf,
  isUuid,
  nameFromMediaPath,
  normalizeMime,
  storageKeyFor,
} from '@/lib/documents/model'
import { documentErrorResponse, readJson } from '@/lib/documents/respond'
import { deleteObject, putObject } from '@/lib/documents/s3'
import { DocumentError, addLinks, getDocument, insertDocument } from '@/lib/documents/store'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { accountOwnsMedia } from '@/lib/storage/media-access'
import { parseMediaUrl } from '@/lib/storage/media-ref'

/**
 * POST /api/documents/from-message — "Save to documents" on a chat
 * attachment. Body: { message_id, folder_id? }
 *
 * Copies the attachment from chat media into the documents bucket and
 * links it to the conversation's contact. Saving the same message
 * twice returns the existing document.
 */
export async function POST(request: Request) {
  try {
    const ctx = await requireRole('agent')
    const body = (await readJson(request)) as Record<string, unknown> | null
    const messageId = body?.message_id
    if (!isUuid(messageId)) throw new DocumentError('invalidRequest')
    const folderId = body?.folder_id
    if (folderId !== undefined && folderId !== null && !isUuid(folderId)) {
      throw new DocumentError('invalidTarget')
    }

    // RLS on messages / conversations is what proves the caller may see this.
    const { data: message, error: messageErr } = await ctx.supabase
      .from('messages')
      .select('id, conversation_id, content_type, media_url')
      .eq('id', messageId)
      .maybeSingle()
    if (messageErr) throw messageErr
    if (!message) throw new DocumentError('notFound')

    const { data: existing, error: existingErr } = await ctx.supabase
      .from('documents')
      .select('id')
      .eq('source_message_id', messageId)
      .maybeSingle()
    if (existingErr) throw existingErr
    if (existing) {
      return NextResponse.json({ document: await getDocument(ctx.supabase, existing.id) })
    }

    const ref = parseMediaUrl(message.media_url as string | null)
    if (!ref || !(await accountOwnsMedia(ref.owner, ctx.accountId))) {
      throw new DocumentError('messageHasNoMedia')
    }
    const { data: conversation, error: conversationErr } = await ctx.supabase
      .from('conversations')
      .select('contact_id')
      .eq('id', message.conversation_id)
      .maybeSingle()
    if (conversationErr) throw conversationErr
    if (!conversation) throw new DocumentError('notFound')

    const { data: blob, error: downloadErr } = await supabaseAdmin()
      .storage.from(ref.bucket)
      .download(ref.path)
    if (downloadErr || !blob) throw new DocumentError('messageHasNoMedia')
    if (blob.size === 0) throw new DocumentError('emptyFile')
    if (blob.size > DOCUMENT_MAX_BYTES) throw new DocumentError('tooLarge')

    const name = nameFromMediaPath(ref.path, extensionOf(ref.path))
    const mimeType = normalizeMime(blob.type)
    const id = randomUUID()
    const storageKey = storageKeyFor(ctx.accountId, id, name)
    await putObject(storageKey, new Uint8Array(await blob.arrayBuffer()), mimeType)

    try {
      await insertDocument(ctx.supabase, {
        id,
        accountId: ctx.accountId,
        userId: ctx.userId,
        name,
        mimeType,
        size: blob.size,
        kind: documentKind(name, mimeType),
        storageKey,
        folderId: (folderId as string | null | undefined) ?? null,
        source: 'inbox',
        status: 'ready',
        sourceMessageId: messageId,
      })
    } catch (err) {
      await deleteObject(storageKey).catch(() => {})
      // Lost a race with another save of the same message: return that one.
      if ((err as { code?: string })?.code === '23505') {
        const { data: winner } = await ctx.supabase
          .from('documents')
          .select('id')
          .eq('source_message_id', messageId)
          .maybeSingle()
        if (winner) {
          return NextResponse.json({ document: await getDocument(ctx.supabase, winner.id) })
        }
      }
      throw err
    }

    await addLinks(ctx.supabase, {
      documentId: id,
      accountId: ctx.accountId,
      userId: ctx.userId,
      contactIds: [conversation.contact_id as string],
      dealIds: [],
    })
    return NextResponse.json({ document: await getDocument(ctx.supabase, id) }, { status: 201 })
  } catch (err) {
    return documentErrorResponse(err)
  }
}
