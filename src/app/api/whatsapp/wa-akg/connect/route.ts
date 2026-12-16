import { randomBytes } from 'node:crypto'
import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { encrypt } from '@/lib/whatsapp/encryption'
import { supabaseAdmin } from '@/lib/whatsapp/inbound-pipeline'
import { waAkgPhoneNumberId, waAkgSettings } from '@/lib/whatsapp/wa-akg'

const SESSION_ID = /^[A-Za-z0-9_-]{1,64}$/

/**
 * POST /api/whatsapp/wa-akg/connect  { session_id }
 *
 * Switch this account's WhatsApp onto a WA-AKG gateway session. Replaces
 * any Meta Cloud API setting the account had. The gateway's address and
 * API key stay in the server environment; only the session id is stored.
 * Admins only.
 */
export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin')

    if (!waAkgSettings()) {
      return NextResponse.json(
        { error: 'Set WA_AKG_BASE_URL and WA_AKG_API_KEY on the server first.' },
        { status: 503 },
      )
    }

    const body = (await request.json().catch(() => ({}))) as { session_id?: unknown }
    const sessionId = typeof body.session_id === 'string' ? body.session_id.trim() : ''
    if (!SESSION_ID.test(sessionId)) {
      return NextResponse.json(
        { error: 'session_id must be the WA-AKG session id (letters, numbers, - and _).' },
        { status: 400 },
      )
    }

    const phoneNumberId = waAkgPhoneNumberId(sessionId)
    const admin = supabaseAdmin()

    const { data: claimed } = await admin
      .from('whatsapp_config')
      .select('account_id')
      .eq('phone_number_id', phoneNumberId)
      .neq('account_id', accountId)
      .limit(1)
    if (claimed && claimed.length > 0) {
      return NextResponse.json(
        { error: 'Another account already uses this WA-AKG session.' },
        { status: 409 },
      )
    }

    const now = new Date().toISOString()
    const row = {
      phone_number_id: phoneNumberId,
      waba_id: null,
      // Not a Meta token: the column is required and encrypted, the
      // gateway key itself lives in WA_AKG_API_KEY.
      access_token: encrypt('wa-akg-gateway'),
      verify_token: encrypt(randomBytes(24).toString('hex')),
      status: 'connected',
      connected_at: now,
      registered_at: now,
      subscribed_apps_at: null,
      last_registration_error: null,
      updated_at: now,
    }

    const { data: existing } = await admin
      .from('whatsapp_config')
      .select('id')
      .eq('account_id', accountId)
      .maybeSingle()

    const { error } = existing
      ? await admin.from('whatsapp_config').update(row).eq('account_id', accountId)
      : await admin.from('whatsapp_config').insert({ ...row, account_id: accountId, user_id: userId })
    if (error) {
      console.error('[wa-akg connect] save failed:', error)
      return NextResponse.json({ error: 'Could not save the WhatsApp setting.' }, { status: 500 })
    }

    return NextResponse.json({ connected: true, phone_number_id: phoneNumberId })
  } catch (err) {
    return toErrorResponse(err)
  }
}
