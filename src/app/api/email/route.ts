import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { DecryptionError, EncryptionConfigError } from '@/lib/whatsapp/encryption'
import { addLinks } from '@/lib/documents/store'
import { DocumentStorageConfigError } from '@/lib/documents/s3'
import {
  loadAttachments,
  parseDocumentIds,
  resolveAttachments,
  type LoadedAttachment,
} from '@/lib/email/attachments'
import { loadEmailConfigRow, toSmtpConfig } from '@/lib/email/config'
import { smtpErrorMessage } from '@/lib/email/errors'
import { sendSmtpMail, SmtpError, type SmtpConfig } from '@/lib/email/smtp'
import {
  EMAIL_SELECT,
  EMAIL_SELECT_NO_ATTACHMENTS,
  isMissingAttachmentSchema,
} from '@/lib/email/types'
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
 * GET /api/email?contact_id=&q=&status=&has_attachments=&before=
 *
 * Emails for the caller's account, newest first. RLS (emails_select)
 * scopes the rows; `contact_id` narrows to one contact, `q` searches
 * subject, recipient and message text, `status` is sent or failed,
 * `has_attachments=1` keeps emails with files, `before` pages by
 * created_at.
 */
export async function GET(request: Request) {
  try {
    const { supabase } = await getCurrentAccount()
    const params = new URL(request.url).searchParams

    const contactId = params.get('contact_id')
    if (contactId && !UUID_RE.test(contactId)) return bad(t('email.contactNotFound'))

    const search = sanitizeEmailSearch(params.get('q') ?? '')
    const status = params.get('status')
    const withFiles = params.get('has_attachments') === '1'

    const before = params.get('before')
    if (before && Number.isNaN(Date.parse(before))) return bad(t('common.invalidRequestBody'))

    const run = (attachmentSchema: boolean) => {
      let query = supabase
        .from('emails')
        // One type for both shapes; the fallback rows are completed below.
        .select((attachmentSchema ? EMAIL_SELECT : EMAIL_SELECT_NO_ATTACHMENTS) as typeof EMAIL_SELECT)
        .order('created_at', { ascending: false })
        .limit(PAGE_SIZE + 1)
      if (attachmentSchema) {
        query = query.order('position', { referencedTable: 'email_attachments', ascending: true })
        if (withFiles) query = query.gt('attachment_count', 0)
      }
      if (contactId) query = query.eq('contact_id', contactId)
      if (search) {
        const pattern = search.replace(/_/g, '\\_')
        query = query.or(
          `subject.ilike.*${pattern}*,to_email.ilike.*${pattern}*,body_text.ilike.*${pattern}*`,
        )
      }
      if (status === 'sent' || status === 'failed') query = query.eq('status', status)
      if (before) query = query.lt('created_at', before)
      return query
    }

    let { data, error } = await run(true)
    if (isMissingAttachmentSchema(error)) {
      // The database is one migration behind (075). Emails still list;
      // none of them can have files yet.
      console.error('[email GET] attachment schema missing, apply migration 075:', error?.message)
      if (withFiles) return NextResponse.json({ emails: [], next_before: null })
      const plain = await run(false)
      error = plain.error
      data = (plain.data ?? []).map((row) => ({
        ...(row as unknown as Record<string, unknown>),
        attachment_count: 0,
        attachments: [],
      })) as unknown as typeof data
    }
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
 * exactly that address is on one. `document_ids` attaches files that are
 * already in the documents library; they are linked to the contact. A
 * failed send is recorded too, so the history shows the attempt and the
 * mail server's reason.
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

    const documentIds = parseDocumentIds(body.document_ids)
    if (!documentIds.ok) return bad(t(`email.${documentIds.error}`))
    const attachmentMetas = await resolveAttachments(supabase, accountId, documentIds.value)
    if (!attachmentMetas.ok) return bad(t(`email.${attachmentMetas.error}`))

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

    let attachments: LoadedAttachment[] = []
    if (attachmentMetas.value.length > 0) {
      const loaded = await loadAttachments(attachmentMetas.value)
      if (!loaded.ok) return bad(t(`email.${loaded.error}`))
      attachments = loaded.value
    }

    let failure: SmtpError | null = null
    let messageId: string | null = null
    try {
      const sent = await sendSmtpMail(config, {
        to,
        cc: cc.value,
        subject: content.value.subject,
        text: content.value.body,
        attachments: attachments.map((a) => ({
          filename: a.name,
          content: a.content,
          contentType: a.mimeType,
        })),
      })
      messageId = sent.messageId
    } catch (err) {
      if (!(err instanceof SmtpError)) throw err
      failure = err
    }

    const now = new Date().toISOString()
    const record = {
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
    }
    const first = await supabaseAdmin()
      .from('emails')
      .insert({ ...record, attachment_count: attachments.length })
      .select(EMAIL_SELECT)
      .single()
    let saved = first.data as (Record<string, unknown> & { id: string }) | null
    let saveError = first.error
    let attachmentSchema = true
    if (isMissingAttachmentSchema(saveError)) {
      // The database is one migration behind (075). Record the email
      // anyway: losing the history is worse than losing the file list.
      console.error('[email POST] attachment schema missing, apply migration 075:', saveError?.message)
      attachmentSchema = false
      const plain = await supabaseAdmin()
        .from('emails')
        .insert(record)
        .select(EMAIL_SELECT_NO_ATTACHMENTS)
        .single()
      saveError = plain.error
      saved = plain.data
        ? {
            ...(plain.data as unknown as Record<string, unknown> & { id: string }),
            attachment_count: 0,
            attachments: [],
          }
        : null
    }
    if (saveError) console.error('[email POST] history insert error:', saveError)

    if (saved && attachmentSchema && attachments.length > 0) {
      const { data: attachmentRows, error: attachError } = await supabaseAdmin()
        .from('email_attachments')
        .insert(
          attachments.map((a, position) => ({
            email_id: saved.id,
            document_id: a.documentId,
            name: a.name,
            mime_type: a.mimeType,
            size_bytes: a.size,
            position,
          })),
        )
        .select('id, document_id, name, mime_type, size_bytes, position')
      if (attachError) console.error('[email POST] attachment insert error:', attachError)
      // The row was read back before its attachments existed.
      saved.attachments = attachmentRows ?? []

      // Keep the files on the contact, so they show under its documents.
      if (contactId && !failure) {
        for (const a of attachments) {
          await addLinks(supabaseAdmin(), {
            documentId: a.documentId,
            accountId,
            userId,
            contactIds: [contactId],
            dealIds: [],
          }).catch((err) => console.error('[email POST] document link skipped:', err))
        }
      }
    }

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
    if (err instanceof DocumentStorageConfigError) {
      console.error('[email POST] document storage not configured:', err.message)
      return NextResponse.json({ error: t('email.storageNotConfigured') }, { status: 500 })
    }
    if (err instanceof Error && err.message.startsWith('email_config')) {
      console.error('[email POST]', err.message)
      return NextResponse.json({ error: t('email.loadConfigFailed') }, { status: 500 })
    }
    return toErrorResponse(err)
  }
}
