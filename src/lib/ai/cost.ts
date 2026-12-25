/**
 * Estimated AI spend in rupees, from token counts.
 *
 * Prices are OpenRouter's (USD per million tokens in / out,
 * https://openrouter.ai/models). Unknown models are priced like the
 * default one. The estimate carries a buffer for exchange rates and
 * retries. Closer Signals uses the same figures, so both apps agree.
 */
export const OPENROUTER_USD_PER_MTOK: Record<string, [number, number]> = {
  'deepseek-v4.1-flash': [0.13, 0.59],
}
export const DEFAULT_PRICED_MODEL = 'deepseek-v4.1-flash'
export const USD_TO_INR = 88
export const COST_BUFFER = 0.35

/** USD per million tokens in and out for a model id like `deepseek/deepseek-v4.1-flash:free`. */
export function priceFor(model: string | null | undefined): [number, number] {
  const name = (model ?? '').split('/').pop()!.split(':')[0].toLowerCase()
  return OPENROUTER_USD_PER_MTOK[name] ?? OPENROUTER_USD_PER_MTOK[DEFAULT_PRICED_MODEL]
}

/** Rupees for these tokens, with the buffer, rounded to paise. */
export function inrCost(
  promptTokens: number,
  completionTokens: number,
  model: string | null | undefined,
): number {
  const [inUsd, outUsd] = priceFor(model)
  const usd = (promptTokens * inUsd + completionTokens * outUsd) / 1_000_000
  return Math.round(usd * USD_TO_INR * (1 + COST_BUFFER) * 100) / 100
}

/** The per-million rupee rates shown beside the estimate. */
export function inrRates(model: string | null | undefined): { in: number; out: number } {
  const [inUsd, outUsd] = priceFor(model)
  const k = USD_TO_INR * (1 + COST_BUFFER)
  return { in: Math.round(inUsd * k * 100) / 100, out: Math.round(outUsd * k * 100) / 100 }
}
