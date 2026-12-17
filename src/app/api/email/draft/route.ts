import { NextResponse, after } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { loadAiConfig } from '@/lib/ai/config'
import { generateReply } from '@/lib/ai/generate'
import { logAiUsage } from '@/lib/ai/usage'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { AiError } from '@/lib/ai/types'
import { EncryptionConfigError } from '@/lib/whatsapp/encryption'
import {
  buildEmailDraftPrompt,
  draftRequestMessage,
  parseDraftRequest,
  parseEmailDraft,
} from '@/lib/email/ai-draft'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * POST /api/email/draft  (agent+)
 *
 * Body: { instruction, contact_id?, subject?, body? }
 * Returns: { subject, body } — an email written by the account's AI
 * provider from the agent's instruction, for the composer. Sends and
 * saves nothing.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId, account } = await requireRole('agent')

    // Shares the draft budget with the inbox composer's AI calls.
    const userLimit = checkRateLimit(`ai-draft:${userId}`, RATE_LIMITS.aiDraft)
    if (!userLimit.success) return rateLimitResponse(userLimit)
    const accountLimit = checkRateLimit(`ai-draft-acct:${accountId}`, RATE_LIMITS.aiDraftAccount)
    if (!accountLimit.success) return rateLimitResponse(accountLimit)

    const raw = await request.json().catch(() => null)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return NextResponse.json({ error: t('common.invalidRequestBody') }, { status: 400 })
    }
    const body = raw as Record<string, unknown>

    const parsed = parseDraftRequest(body)
    if (!parsed.ok) {
      return NextResponse.json({ error: t(`email.${parsed.error}`) }, { status: 400 })
    }

    // Optional: who the email is for. RLS scopes the lookup.
    let contact: { name: string | null; company: string | null } | null = null
    if (typeof body.contact_id === 'string' && body.contact_id) {
      if (!UUID_RE.test(body.contact_id)) {
        return NextResponse.json({ error: t('email.contactNotFound') }, { status: 400 })
      }
      const { data } = await supabase
        .from('contacts')
        .select('name, company')
        .eq('id', body.contact_id)
        .eq('account_id', accountId)
        .maybeSingle()
      if (!data) return NextResponse.json({ error: t('email.contactNotFound') }, { status: 400 })
      contact = { name: data.name ?? null, company: data.company ?? null }
    }

    const config = await loadAiConfig(supabase, accountId).catch((err) => {
      console.error('[email/draft] loadAiConfig error:', err)
      if (err instanceof EncryptionConfigError) {
        throw new AiError(t('ai.encryptionKeyMissing'), {
          code: 'encryption_not_configured',
          status: 500,
        })
      }
      throw new AiError(t('ai.storedKeyUndecryptable'), { code: 'key_decrypt_failed', status: 400 })
    })
    if (!config) {
      return NextResponse.json(
        { error: t('ai.notConfigured'), code: 'ai_not_configured' },
        { status: 400 },
      )
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('full_name')
      .eq('user_id', userId)
      .maybeSingle()

    const { text, usage } = await generateReply({
      config,
      systemPrompt: buildEmailDraftPrompt({
        businessName: account.name,
        senderName: typeof profile?.full_name === 'string' ? profile.full_name : null,
        recipientName: contact?.name ?? null,
        recipientCompany: contact?.company ?? null,
        accountPrompt: config.systemPrompt,
      }),
      messages: [draftRequestMessage(parsed.value)],
    })

    after(async () => {
      try {
        await logAiUsage(supabaseAdmin(), {
          accountId,
          conversationId: null,
          mode: 'draft',
          provider: config.provider,
          model: config.model,
          usage,
        })
      } catch (logErr) {
        console.error('[email/draft] usage log skipped:', logErr)
      }
    })

    const draft = parseEmailDraft(text)
    if (!draft) {
      return NextResponse.json(
        { error: t('email.draftUnreadable'), code: 'unreadable' },
        { status: 502 },
      )
    }
    return NextResponse.json(draft)
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    }
    return toErrorResponse(err)
  }
}
