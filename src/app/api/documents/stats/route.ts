import { NextResponse } from 'next/server'

import { getCurrentAccount } from '@/lib/auth/account'
import { documentErrorResponse } from '@/lib/documents/respond'
import { libraryStats } from '@/lib/documents/store'

/** GET — totals for the Documents page side panel (see migration 072). */
export async function GET() {
  try {
    const ctx = await getCurrentAccount()
    return NextResponse.json({ stats: await libraryStats(ctx.supabase) })
  } catch (err) {
    return documentErrorResponse(err)
  }
}
