import { NextResponse, after } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { loadAiConfig } from '@/lib/ai/config'
import { EncryptionConfigError } from '@/lib/whatsapp/encryption'
import { buildConversationContext } from '@/lib/ai/context'
import { generateReply } from '@/lib/ai/generate'
import { logAiUsage } from '@/lib/ai/usage'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { AiError } from '@/lib/ai/types'
import {
  blankDealSuggestion,
  buildDealPrompt,
  parseDealSuggestion,
  transcriptMessage,
  type StageOption,
} from '@/lib/ai/deal-suggest'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/** How much of the chat the AI reads: enough for a long sales thread. */
const DEAL_CONTEXT_MESSAGES = 200

/**
 * POST /api/ai/deal  (agent+)
 *
 * Body: { conversation_id }
 * Returns: { suggestion, contact, stages, ai } — a deal read from the chat
 * for the agent to check in the deal form. Saves nothing itself.
 *
 * This is what the inbox handshake button calls, and that button is the
 * way a chat becomes a deal, so it must work without an AI key too: with
 * no AI set up the reply is an empty deal for the same contact (`ai` is
 * false) and the agent fills the form in by hand.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')

    // Shares the draft budget: one more AI call from the same composer.
    const userLimit = checkRateLimit(`ai-draft:${userId}`, RATE_LIMITS.aiDraft)
    if (!userLimit.success) return rateLimitResponse(userLimit)
    const accountLimit = checkRateLimit(`ai-draft-acct:${accountId}`, RATE_LIMITS.aiDraftAccount)
    if (!accountLimit.success) return rateLimitResponse(accountLimit)

    const body = await request.json().catch(() => null)
    const conversationId =
      body && typeof body.conversation_id === 'string' ? body.conversation_id : ''
    if (!conversationId) {
      return NextResponse.json({ error: t('ai.conversationIdRequired') }, { status: 400 })
    }

    // RLS scopes the SSR client to the caller's account.
    const { data: conversation, error: convErr } = await supabase
      .from('conversations')
      .select('id, contact:contacts(*)')
      .eq('id', conversationId)
      .maybeSingle()
    if (convErr) {
      console.error('[ai/deal] conversation lookup error:', convErr)
      return NextResponse.json({ error: t('common.failedToLoadConversation') }, { status: 500 })
    }
    if (!conversation) {
      return NextResponse.json({ error: t('common.conversationNotFound') }, { status: 404 })
    }
    const contact = (Array.isArray(conversation.contact)
      ? conversation.contact[0]
      : conversation.contact) as { id: string; name: string | null } | null

    const config = await loadAiConfig(supabase, accountId).catch((err) => {
      console.error('[ai/deal] loadAiConfig error:', err)
      if (err instanceof EncryptionConfigError) {
        throw new AiError(t('ai.encryptionKeyMissing'), {
          code: 'encryption_not_configured',
          status: 500,
        })
      }
      throw new AiError(t('ai.storedKeyUndecryptable'), { code: 'key_decrypt_failed', status: 400 })
    })

    const [messages, pipelinesRes, stagesRes] = await Promise.all([
      config
        ? buildConversationContext(supabase, conversationId, DEAL_CONTEXT_MESSAGES)
        : Promise.resolve([]),
      supabase.from('pipelines').select('id, name').order('created_at', { ascending: true }),
      supabase
        .from('pipeline_stages')
        .select('*')
        .order('position', { ascending: true }),
    ])
    const pipelines = (pipelinesRes.data ?? []) as { id: string; name: string }[]
    const allStages = (stagesRes.data ?? []) as {
      id: string
      pipeline_id: string
      name: string
      position: number
    }[]
    if (pipelines.length === 0) {
      return NextResponse.json({ error: t('ai.noPipeline'), code: 'no_pipeline' }, { status: 400 })
    }

    // No AI key, or nothing in the chat to read: hand back an empty deal
    // for this contact rather than refusing.
    if (!config || messages.length === 0) {
      const pipelineId = pipelines[0].id
      return NextResponse.json({
        suggestion: {
          ...blankDealSuggestion(contact?.name ?? null),
          pipeline_id: pipelineId,
          stage_id: allStages.find((s) => s.pipeline_id === pipelineId)?.id ?? null,
        },
        contact,
        stages: allStages.filter((s) => s.pipeline_id === pipelineId),
        ai: false,
      })
    }

    const options: StageOption[] = pipelines.flatMap((p) =>
      allStages
        .filter((s) => s.pipeline_id === p.id)
        .map((s) => ({
          pipeline_id: p.id,
          pipeline_name: p.name,
          stage_id: s.id,
          stage_name: s.name,
        })),
    )

    const systemPrompt = buildDealPrompt({
      stages: options,
      contactName: contact?.name ?? null,
      today: new Date().toISOString().slice(0, 10),
    })
    const { text, usage } = await generateReply({
      config,
      systemPrompt,
      messages: [transcriptMessage(messages)],
    })

    after(async () => {
      try {
        await logAiUsage(supabaseAdmin(), {
          accountId,
          conversationId,
          mode: 'draft',
          provider: config.provider,
          model: config.model,
          usage,
        })
      } catch (logErr) {
        console.error('[ai/deal] usage log skipped:', logErr)
      }
    })

    const suggestion = parseDealSuggestion(text, options)
    if (!suggestion) {
      return NextResponse.json({ error: t('ai.dealUnreadable'), code: 'unreadable' }, { status: 502 })
    }
    // No stage picked: fall back to the first pipeline's first stage.
    const pipelineId = suggestion.pipeline_id ?? pipelines[0].id
    return NextResponse.json({
      suggestion: {
        ...suggestion,
        pipeline_id: pipelineId,
        stage_id:
          suggestion.stage_id ?? allStages.find((s) => s.pipeline_id === pipelineId)?.id ?? null,
        title: suggestion.title || contact?.name || '',
      },
      contact,
      stages: allStages.filter((s) => s.pipeline_id === pipelineId),
      ai: true,
    })
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    }
    return toErrorResponse(err)
  }
}
