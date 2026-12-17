import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { decrypt, encrypt, EncryptionConfigError } from '@/lib/whatsapp/encryption'
import { loadEmailConfigRow, toPublicEmailConfig } from '@/lib/email/config'
import { smtpErrorMessage } from '@/lib/email/errors'
import { SmtpError, verifySmtp } from '@/lib/email/smtp'
import { validateSmtpSettings } from '@/lib/email/validate'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

function bad(message: string, code?: string) {
  return NextResponse.json(code ? { error: message, code } : { error: message }, { status: 400 })
}

/**
 * GET /api/email/config
 *
 * Any member may read whether a mailbox is connected, so the composer
 * can explain why sending is unavailable. The password never leaves the
 * server: the row is read with the service role and mapped to its
 * public fields.
 */
export async function GET() {
  try {
    const { accountId } = await getCurrentAccount()
    const row = await loadEmailConfigRow(accountId)
    if (!row) return NextResponse.json({ configured: false })
    return NextResponse.json({ configured: true, ...toPublicEmailConfig(row) })
  } catch (err) {
    if (!(err instanceof Error) || !err.message.startsWith('email_config')) {
      return toErrorResponse(err)
    }
    console.error('[email/config GET]', err.message)
    return NextResponse.json({ error: t('email.loadConfigFailed') }, { status: 500 })
  }
}

/**
 * POST /api/email/config  (admin+)
 *
 * Save the account's mailbox. The login is checked against the mail
 * server before anything is stored, and the password is stored
 * AES-256-GCM encrypted. Leaving `smtp_password` empty keeps the stored
 * one, but only while host and username are unchanged: a kept password
 * must never be sent to a different server or account.
 */
export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin')

    const limit = checkRateLimit(`email-config:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return bad(t('common.invalidRequestBody'))
    }

    const parsed = validateSmtpSettings(body as Record<string, unknown>)
    if (!parsed.ok) return bad(t(`email.${parsed.error}`))
    const input = parsed.value

    const existing = await loadEmailConfigRow(accountId)

    let password = input.password
    if (!password) {
      const sameLogin =
        existing &&
        existing.smtp_host === input.host &&
        existing.smtp_username === input.username
      if (!sameLogin) return bad(t('email.passwordRequired'))
      try {
        password = decrypt(existing.smtp_password)
      } catch (err) {
        if (err instanceof EncryptionConfigError) throw err
        return bad(t('email.passwordReenter'))
      }
    }

    try {
      await verifySmtp({
        host: input.host,
        port: input.port,
        username: input.username,
        password,
        fromEmail: input.fromEmail,
        fromName: input.fromName,
        replyTo: input.replyTo,
      })
    } catch (err) {
      if (err instanceof SmtpError) return bad(smtpErrorMessage(err), err.code)
      throw err
    }

    const values = {
      smtp_host: input.host,
      smtp_port: input.port,
      smtp_username: input.username,
      smtp_password: input.password ? encrypt(input.password) : existing!.smtp_password,
      from_email: input.fromEmail,
      from_name: input.fromName,
      reply_to: input.replyTo,
      updated_at: new Date().toISOString(),
    }

    const admin = supabaseAdmin()
    const { error } = existing
      ? await admin.from('email_config').update(values).eq('account_id', accountId)
      : await admin
          .from('email_config')
          .insert({ ...values, account_id: accountId, created_by: userId })
    if (error) {
      console.error('[email/config POST] save error:', error)
      return NextResponse.json({ error: t('email.saveConfigFailed') }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  } catch (err) {
    if (err instanceof EncryptionConfigError) {
      console.error('[email/config POST] encryption not configured:', err.message)
      return NextResponse.json(
        { error: t('email.encryptionKeyMissing'), code: 'encryption_not_configured' },
        { status: 500 },
      )
    }
    if (err instanceof Error && err.message.startsWith('email_config')) {
      console.error('[email/config POST]', err.message)
      return NextResponse.json({ error: t('email.loadConfigFailed') }, { status: 500 })
    }
    return toErrorResponse(err)
  }
}

/**
 * DELETE /api/email/config  (admin+)
 *
 * Disconnect the mailbox and forget the password. Sent emails stay.
 */
export async function DELETE() {
  try {
    const { accountId } = await requireRole('admin')
    const { error } = await supabaseAdmin()
      .from('email_config')
      .delete()
      .eq('account_id', accountId)
    if (error) {
      console.error('[email/config DELETE] error:', error)
      return NextResponse.json({ error: t('email.deleteConfigFailed') }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
