import { NextResponse } from 'next/server'

import { requireRole } from '@/lib/auth/account'
import { documentErrorResponse, readJson, requireId } from '@/lib/documents/respond'
import { cleanFolderName, deleteFolder, renameFolder } from '@/lib/documents/store'

type Params = { params: Promise<{ id: string }> }

/** PATCH — body { name } */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const ctx = await requireRole('agent')
    const id = requireId((await params).id, 'folderNotFound')
    const body = (await readJson(request)) as { name?: unknown } | null
    await renameFolder(ctx.supabase, id, cleanFolderName(body?.name))
    return NextResponse.json({ ok: true })
  } catch (err) {
    return documentErrorResponse(err)
  }
}

/** DELETE — removes the folder only; its files move to "no folder". */
export async function DELETE(_request: Request, { params }: Params) {
  try {
    const ctx = await requireRole('agent')
    const id = requireId((await params).id, 'folderNotFound')
    await deleteFolder(ctx.supabase, id)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return documentErrorResponse(err)
  }
}
