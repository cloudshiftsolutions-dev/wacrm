import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { DecryptionError, EncryptionConfigError } from '@/lib/whatsapp/encryption'
import { loadEmailConfigRow, toSmtpConfig } from '@/lib/email/config'
import { smtpErrorMessage } from '@/lib/email/errors'
import { sendSmtpMail, SmtpError, type SmtpConfig } from '@/lib/email/smtp'
import { EMAIL_SELECT } from '@/lib/email/types'
import {
  isValidEmail,
  parseCcList,
  sanitizeEmailSearch,
  validateOutgoingContent,
} from '@/lib/email/validate'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PAGE_SIZE = 50

function bad(message: string, code?: string) {
  return NextResponse.json(code ? { error: message, code } : { error: message }, { status: 400 })
}

/**
 * GET /api/email?contact_id=&q=&before=
 *
 * Emails for the caller's account, newest first. RLS (emails_select)
 * scopes the rows; `contact_id` narrows to one contact, `q` searches
 * subject and recipient, `before` pages by created_at.
 */
export async function GET(request: Request) {
  try {
    const { supabase } = await getCurrentAccount()
    const params = new URL(request.url).searchParams

    let query = supabase
      .from('emails')
      .select(EMAIL_SELECT)
      .order('created_at', { ascending: false })
      .limit(PAGE_SIZE + 1)

    const contactId = params.get('contact_id')
    if (contactId) {
      if (!UUID_RE.test(contactId)) return bad(t('email.contactNotFound'))
      query = query.eq('contact_id', contactId)
    }

    const search = sanitizeEmailSearch(params.get('q') ?? '')
    if (search) {
      const pattern = search.replace(/_/g, '\\_')
      query = query.or(`subject.ilike.*${pattern}*,to_email.ilike.*${pattern}*`)
    }

    const before = params.get('before')
    if (before) {
      if (Number.isNaN(Date.parse(before))) return bad(t('common.invalidRequestBody'))
      query = query.lt('created_at', before)
    }

    const { data, error } = await query
    if (error) {
      console.error('[email GET] list error:', error)
      return NextResponse.json({ error: t('email.loadFailed') }, { status: 500 })
    }

    const rows = data ?? []
    const page = rows.slice(0, PAGE_SIZE)
    return NextResponse.json({
      emails: page,
      next_before: rows.length > PAGE_SIZE ? page[page.length - 1].created_at : null,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * POST /api/email  (agent+)
 *
 * Send one plain-text email from the account's mailbox and record it.
 * The recipient is either a contact (`contact_id`, whose saved address
 * is used) or a typed address (`to`), which is linked to a contact when
 * exactly that address is on one. A failed send is recorded too, so the
 * history shows the attempt and the mail server's reason.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')

    const limit = checkRateLimit(`email-send:${userId}`, RATE_LIMITS.send)
    if (!limit.success) return rateLimitResponse(limit)

    const raw = await request.json().catch(() => null)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return bad(t('common.invalidRequestBody'))
    }
    const body = raw as Record<string, unknown>

    const content = validateOutgoingContent(body)
    if (!content.ok) return bad(t(`email.${content.error}`))

    // Resolve the recipient through the caller's own client, so RLS
    // decides which contacts they can see.
    let contactId: string | null = null
    let to: string
    if (typeof body.contact_id === 'string' && body.contact_id) {
      if (!UUID_RE.test(body.contact_id)) return bad(t('email.contactNotFound'))
      const { data: contact } = await supabase
        .from('contacts')
        .select('id, email')
        .eq('id', body.contact_id)
        .eq('account_id', accountId)
        .maybeSingle()
      if (!contact) return bad(t('email.contactNotFound'))
      const address = typeof contact.email === 'string' ? contact.email.trim().toLowerCase() : ''
      if (!isValidEmail(address)) return bad(t('email.contactHasNoEmail'))
      contactId = contact.id
      to = address
    } else {
      const address = typeof body.to === 'string' ? body.to.trim().toLowerCase() : ''
      if (!isValidEmail(address)) return bad(t('email.toInvalid'))
      to = address
      const { data: matches } = await supabase
        .from('contacts')
        .select('id')
        .eq('account_id', accountId)
        .ilike('email', address.replace(/[\\%_]/g, '\\$&'))
        .order('created_at', { ascending: true })
        .limit(1)
      contactId = matches?.[0]?.id ?? null
    }

    const cc = parseCcList(body.cc, to)
    if (!cc.ok) return bad(t(`email.${cc.error}`))

    const row = await loadEmailConfigRow(accountId)
    if (!row) return bad(t('email.notConfigured'), 'not_configured')

    let config: SmtpConfig
    try {
      config = toSmtpConfig(row)
    } catch (err) {
      if (err instanceof EncryptionConfigError) throw err
      if (err instanceof DecryptionError) {
        return bad(t('email.passwordReenter'), 'password_unreadable')
      }
      throw err
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('full_name')
      .eq('user_id', userId)
      .maybeSingle()

    let failure: SmtpError | null = null
    let messageId: string | null = null
    try {
      const sent = await sendSmtpMail(config, {
        to,
        cc: cc.value,
        subject: content.value.subject,
        text: content.value.body,
      })
      messageId = sent.messageId
    } catch (err) {
      if (!(err instanceof SmtpError)) throw err
      failure = err
    }

    const now = new Date().toISOString()
    const { data: saved, error: saveError } = await supabaseAdmin()
      .from('emails')
      .insert({
        account_id: accountId,
        contact_id: contactId,
        direction: 'outbound',
        status: failure ? 'failed' : 'sent',
        from_email: config.fromEmail,
        from_name: config.fromName,
        to_email: to,
        cc: cc.value,
        subject: content.value.subject,
        body_text: content.value.body,
        smtp_message_id: messageId,
        error_message: failure ? smtpErrorMessage(failure) : null,
        sent_by: userId,
        sent_by_name: typeof profile?.full_name === 'string' ? profile.full_name : null,
        sent_at: failure ? null : now,
      })
      .select(EMAIL_SELECT)
      .single()
    if (saveError) console.error('[email POST] history insert error:', saveError)

    if (failure) {
      return NextResponse.json(
        { error: smtpErrorMessage(failure), code: failure.code, email: saved ?? null },
        { status: 502 },
      )
    }
    // The email left the building either way; a missing history row is
    // reported so the UI can say so instead of pretending it was saved.
    return NextResponse.json({ success: true, email: saved ?? null, logged: !saveError })
  } catch (err) {
    if (err instanceof EncryptionConfigError) {
      console.error('[email POST] encryption not configured:', err.message)
      return NextResponse.json(
        { error: t('email.encryptionKeyMissing'), code: 'encryption_not_configured' },
        { status: 500 },
      )
    }
    if (err instanceof Error && err.message.startsWith('email_config')) {
      console.error('[email POST]', err.message)
      return NextResponse.json({ error: t('email.loadConfigFailed') }, { status: 500 })
    }
    return toErrorResponse(err)
  }
}
