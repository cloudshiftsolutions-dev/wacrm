import { NextResponse } from 'next/server'

import { requireRole } from '@/lib/auth/account'
import { isUuid, parseLinkTargets } from '@/lib/documents/model'
import { documentErrorResponse, readJson, requireId } from '@/lib/documents/respond'
import { DocumentError, addLinks, getDocument, removeLink } from '@/lib/documents/store'

type Params = { params: Promise<{ id: string }> }

/** POST — body { contact_ids?, deal_ids? }. Linking a deal also links its contact. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await requireRole('agent')
    const id = requireId((await params).id)
    const targets = parseLinkTargets(await readJson(request))
    if (!targets) throw new DocumentError('invalidTarget')
    if (!targets.contactIds.length && !targets.dealIds.length) {
      throw new DocumentError('linkTargetRequired')
    }
    await getDocument(ctx.supabase, id)
    await addLinks(ctx.supabase, {
      documentId: id,
      accountId: ctx.accountId,
      userId: ctx.userId,
      ...targets,
    })
    return NextResponse.json({ document: await getDocument(ctx.supabase, id) })
  } catch (err) {
    return documentErrorResponse(err)
  }
}

/** DELETE ?contact_id= or ?deal_id= — unlink only; the file is kept. */
export async function DELETE(request: Request, { params }: Params) {
  try {
    const ctx = await requireRole('agent')
    const id = requireId((await params).id)
    const p = new URL(request.url).searchParams
    const contactId = p.get('contact_id') ?? undefined
    const dealId = p.get('deal_id') ?? undefined
    if ((!contactId && !dealId) || (contactId && dealId)) {
      throw new DocumentError('linkTargetRequired')
    }
    if (!isUuid(contactId ?? dealId)) throw new DocumentError('invalidTarget')
    await getDocument(ctx.supabase, id)
    await removeLink(ctx.supabase, id, { contactId, dealId })
    return NextResponse.json({ document: await getDocument(ctx.supabase, id) })
  } catch (err) {
    return documentErrorResponse(err)
  }
}
