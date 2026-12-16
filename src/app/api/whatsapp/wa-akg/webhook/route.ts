import { NextResponse, after } from 'next/server'
import { readCappedBody } from '@/lib/whatsapp/webhook-body'
import {
  processMessage,
  recordOutgoingMessage,
  supabaseAdmin,
} from '@/lib/whatsapp/inbound-pipeline'
import {
  parseWaAkgWebhook,
  verifyWaAkgSignature,
  waAkgPhoneNumberId,
  waAkgSettings,
} from '@/lib/whatsapp/wa-akg'

export const maxDuration = 60

/**
 * How long to wait before storing a message the linked number sent. When
 * this CRM sends, the gateway can echo the message back before the CRM has
 * saved its own row; waiting lets that row land first, so the echo is
 * recognised as a duplicate instead of colliding with the CRM's insert.
 */
const OUTGOING_SETTLE_MS = 8_000

/**
 * Inbound messages from the WA-AKG gateway. Point the gateway session's
 * webhook here with the same secret as WA_AKG_WEBHOOK_SECRET. A message
 * is stored for the account whose WhatsApp setting is `wa-akg:<session>`
 * and then runs through the same pipeline as a Meta message (contact,
 * conversation, automations, flows, AI reply). Messages the linked number
 * sent elsewhere (the Genesis agent, staff on the phone) are stored too,
 * so the thread shows both sides.
 */
export async function POST(request: Request) {
  const settings = waAkgSettings()
  if (!settings?.webhookSecret) {
    return NextResponse.json({ error: 'WA-AKG webhook is not configured' }, { status: 503 })
  }
  const rawBody = await readCappedBody(request)
  if (rawBody === null) {
    return NextResponse.json({ error: 'Payload too large' }, { status: 413 })
  }
  if (!verifyWaAkgSignature(rawBody, request.headers.get('x-webhook-signature'), settings.webhookSecret)) {
    console.warn('[wa-akg webhook] rejected request with invalid signature')
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  let payload: unknown
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const parsed = parseWaAkgWebhook(payload)
  if ('ignore' in parsed) {
    return NextResponse.json({ status: 'ignored', reason: parsed.ignore })
  }

  // Ack fast (the gateway retries slow deliveries) but keep the function
  // alive until the message is stored — see the Meta route for why.
  after(async () => {
    try {
      const { data: rows, error } = await supabaseAdmin()
        .from('whatsapp_config')
        .select('account_id, user_id, mirror_inbound_media')
        .eq('phone_number_id', waAkgPhoneNumberId(parsed.sessionId))
      if (error) {
        console.error('[wa-akg webhook] config lookup failed:', error)
        return
      }
      if (!rows || rows.length !== 1) {
        console.error(
          `[wa-akg webhook] session ${parsed.sessionId} matched ${rows?.length ?? 0} accounts; message dropped`,
        )
        return
      }
      const config = rows[0] as { account_id: string; user_id: string }
      if (parsed.direction === 'out') {
        await new Promise((resolve) => setTimeout(resolve, OUTGOING_SETTLE_MS))
        await recordOutgoingMessage({
          accountId: config.account_id,
          configOwnerUserId: config.user_id,
          to: parsed.to,
          messageId: parsed.id,
          text: parsed.text,
          timestamp: parsed.timestamp,
        })
        return
      }
      await processMessage(
        parsed.message,
        parsed.contact,
        config.account_id,
        config.user_id,
        // No Meta token: gateway messages carry no Meta media ids to fetch.
        '',
        false,
      )
    } catch (err) {
      console.error('[wa-akg webhook] processing failed:', err)
    }
  })

  return NextResponse.json({ status: 'received' })
}
