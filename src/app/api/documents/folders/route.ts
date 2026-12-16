import { NextResponse } from 'next/server'

import { getCurrentAccount, requireRole } from '@/lib/auth/account'
import { documentErrorResponse, readJson } from '@/lib/documents/respond'
import { cleanFolderName, createFolder, listFolders } from '@/lib/documents/store'

export async function GET() {
  try {
    const ctx = await getCurrentAccount()
    return NextResponse.json({ folders: await listFolders(ctx.supabase) })
  } catch (err) {
    return documentErrorResponse(err)
  }
}

/** POST — body { name } */
export async function POST(request: Request) {
  try {
    const ctx = await requireRole('agent')
    const body = (await readJson(request)) as { name?: unknown } | null
    const folder = await createFolder(ctx.supabase, {
      accountId: ctx.accountId,
      userId: ctx.userId,
      name: cleanFolderName(body?.name),
    })
    return NextResponse.json({ folder }, { status: 201 })
  } catch (err) {
    return documentErrorResponse(err)
  }
}
