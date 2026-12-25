import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { resolveTimeZone, zonedDayKey, zonedDayStart, zonedLastNDayKeys } from '@/lib/ai/usage-days'
import { fetchPagesUpTo } from '@/lib/supabase/paged-query'
import { getT } from '@/lib/i18n/translate'
import { COST_BUFFER, USD_TO_INR, inrRates, priceFor } from '@/lib/ai/cost'

const t = getT('Api')

// Rows are aggregated in-process over a bounded window. An active
// account writes a handful of rows per conversation, so 30 days sits
// comfortably under this cap; we surface `truncated` when it doesn't so
// the UI can say "showing a partial window" rather than under-reporting
// silently.
const MAX_ROWS = 10_000
const DEFAULT_WINDOW_DAYS = 30

const INR_PER_USD = USD_TO_INR * (1 + COST_BUFFER)
const prices = new Map<string, [number, number]>()

/** Rupees for one row, not yet rounded (summing rounded rows drifts). */
function rowCost(prompt: number, completion: number, model: string): number {
  let price = prices.get(model)
  if (!price) {
    price = priceFor(model)
    prices.set(model, price)
  }
  return ((prompt * price[0] + completion * price[1]) / 1_000_000) * INR_PER_USD
}

const paise = (n: number) => Math.round(n * 100) / 100

interface UsageRow {
  created_at: string
  mode: 'auto_reply' | 'draft'
  provider: string
  model: string
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
}

/**
 * GET /api/ai/usage?days=30&tz=Europe/Vilnius  (admin+)
 *
 * Token-spend summary for the account's BYO key over the last `days`
 * (1–90, default 30): totals, per-mode + per-model breakdowns, and a
 * zero-filled daily series for charting. Admin-only, mirroring the
 * `ai_usage_log` SELECT policy — spend is billing-class.
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')

    const url = new URL(request.url)
    const rawDays = Number(url.searchParams.get('days'))
    // Guard `>= 1`, not just `isFinite`: a missing/blank param is
    // Number(null)/Number('') === 0, which is finite — without the lower
    // bound the default would never apply and the window would collapse
    // to a single day.
    const days =
      Number.isFinite(rawDays) && rawDays >= 1
        ? Math.min(90, Math.floor(rawDays))
        : DEFAULT_WINDOW_DAYS

    const timeZone = resolveTimeZone(url.searchParams.get('tz'))
    const dayKeys = zonedLastNDayKeys(days, timeZone)
    const since = zonedDayStart(dayKeys[0], timeZone)

    let all: UsageRow[]
    try {
      all = await fetchPagesUpTo<UsageRow>(
        (from, to) =>
          supabase
            .from('ai_usage_log')
            .select(
              'created_at, mode, provider, model, prompt_tokens, completion_tokens, total_tokens',
            )
            .eq('account_id', accountId)
            .gte('created_at', since.toISOString())
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .range(from, to),
        MAX_ROWS + 1,
      )
    } catch (error) {
      console.error('[ai/usage GET] fetch error:', error)
      return NextResponse.json(
        { error: t('ai.loadUsageFailed') },
        { status: 500 },
      )
    }

    const truncated = all.length > MAX_ROWS
    const rows = truncated ? all.slice(0, MAX_ROWS) : all

    // Totals.
    let promptTokens = 0
    let completionTokens = 0
    let totalTokens = 0

    // Per-mode + per-model tallies.
    const byMode = {
      auto_reply: { calls: 0, tokens: 0, cost_inr: 0 },
      draft: { calls: 0, tokens: 0, cost_inr: 0 },
    }
    const modelMap = new Map<
      string,
      {
        model: string
        provider: string
        calls: number
        tokens: number
        prompt_tokens: number
        completion_tokens: number
        cost_inr: number
      }
    >()
    let costInr = 0

    // Zero-filled daily buckets so the chart shows quiet days as gaps,
    // not missing points. Oldest → newest, in the caller's time zone.
    const daily = new Map<
      string,
      { date: string; tokens: number; calls: number; cost_inr: number }
    >()
    for (const key of dayKeys) {
      daily.set(key, { date: key, tokens: 0, calls: 0, cost_inr: 0 })
    }

    for (const r of rows) {
      promptTokens += r.prompt_tokens
      completionTokens += r.completion_tokens
      totalTokens += r.total_tokens
      // Unrounded per row; rounded once for display below.
      const cost = rowCost(r.prompt_tokens, r.completion_tokens, r.model)
      costInr += cost

      // `mode` is DB-CHECK-constrained to these two values.
      byMode[r.mode].calls += 1
      byMode[r.mode].tokens += r.total_tokens
      byMode[r.mode].cost_inr += cost

      const mk = `${r.provider}:${r.model}`
      const m =
        modelMap.get(mk) ??
        {
          model: r.model,
          provider: r.provider,
          calls: 0,
          tokens: 0,
          prompt_tokens: 0,
          completion_tokens: 0,
          cost_inr: 0,
        }
      m.calls += 1
      m.tokens += r.total_tokens
      m.prompt_tokens += r.prompt_tokens
      m.completion_tokens += r.completion_tokens
      m.cost_inr += cost
      modelMap.set(mk, m)

      const bucket = daily.get(zonedDayKey(r.created_at, timeZone))
      if (bucket) {
        bucket.tokens += r.total_tokens
        bucket.calls += 1
        bucket.cost_inr += cost
      }
    }

    const byModel = [...modelMap.values()]
      .sort((a, b) => b.tokens - a.tokens)
      .map((m) => ({ ...m, cost_inr: paise(m.cost_inr) }))
    const top = byModel[0]?.model ?? null

    return NextResponse.json({
      window_days: days,
      time_zone: timeZone,
      truncated,
      totals: {
        calls: rows.length,
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        total_tokens: totalTokens,
        cost_inr: paise(costInr),
      },
      pricing: {
        usd_to_inr: USD_TO_INR,
        buffer: COST_BUFFER,
        // Rates of the model used most, shown beside the estimate.
        model: top,
        inr_per_mtok: inrRates(top),
      },
      by_mode: {
        auto_reply: { ...byMode.auto_reply, cost_inr: paise(byMode.auto_reply.cost_inr) },
        draft: { ...byMode.draft, cost_inr: paise(byMode.draft.cost_inr) },
      },
      by_model: byModel,
      daily: [...daily.values()].map((d) => ({ ...d, cost_inr: paise(d.cost_inr) })),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
