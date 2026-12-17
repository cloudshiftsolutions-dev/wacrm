import type { ChatMessage } from './types'

/** One stage the AI may file the deal under. */
export interface StageOption {
  pipeline_id: string
  pipeline_name: string
  stage_id: string
  stage_name: string
}

/** What the AI suggests; the agent checks it before the deal is saved. */
export interface DealSuggestion {
  title: string
  value: number
  pipeline_id: string | null
  stage_id: string | null
  expected_close_date: string | null
  notes: string
}

/**
 * The deal handed to the form when there is no AI to read the chat: named
 * after the contact, everything else left for the agent.
 */
export function blankDealSuggestion(contactName: string | null): DealSuggestion {
  return {
    title: contactName ?? '',
    value: 0,
    pipeline_id: null,
    stage_id: null,
    expected_close_date: null,
    notes: '',
  }
}

/**
 * The system prompt for reading a chat into a deal. Stages are numbered
 * so the model answers with a number, not an id it could garble.
 */
export function buildDealPrompt(args: {
  stages: StageOption[]
  contactName: string | null
  today: string
}): string {
  const stageLines = args.stages
    .map((s, i) => `${i + 1}. ${s.pipeline_name} / ${s.stage_name}`)
    .join('\n')
  return [
    'You read a WhatsApp chat between a business ("Us") and a customer and fill in a sales deal for the business\'s CRM.',
    `Today is ${args.today}. The customer is ${args.contactName || 'unnamed'}. Amounts are in Indian rupees.`,
    'Reply with ONLY one JSON object, no other text, with these keys:',
    '- "title": a short deal name, under 60 characters, like "<business or person> - <what they want>".',
    '- "value": the deal amount in rupees as a number. Use a price or budget from the chat; 0 if none was said. Never guess.',
    '- "stage": the number of the best stage from the list below, judged by how far the conversation has got.',
    '- "expected_close_date": "YYYY-MM-DD" only if the chat gives a date or deadline, else null.',
    '- "notes": 2 to 5 short lines for the sales team: what the customer wants, quantities, budget, timeline, open questions and next step. Plain text, no markdown.',
    'Stages:',
    stageLines || '(none)',
  ].join('\n')
}

/**
 * The whole chat as one message, so the model reads it instead of
 * replying to the customer.
 */
export function transcriptMessage(messages: ChatMessage[]): ChatMessage {
  const lines = messages.map((m) => `${m.role === 'user' ? 'Customer' : 'Us'}: ${m.content}`)
  return { role: 'user', content: `The chat, oldest first:\n\n${lines.join('\n')}` }
}

function firstJsonObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const parsed = JSON.parse(text.slice(start, end + 1))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

/**
 * Read the model's answer into a suggestion. Anything missing or odd is
 * dropped to a safe default rather than failing: the agent edits it
 * anyway. Returns null only when there is no JSON at all.
 */
export function parseDealSuggestion(text: string, stages: StageOption[]): DealSuggestion | null {
  const raw = firstJsonObject(text)
  if (!raw) return null

  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 120) : ''

  const rawValue =
    typeof raw.value === 'number'
      ? raw.value
      : typeof raw.value === 'string'
        ? Number(raw.value.replace(/[₹,\s]|rs\.?|inr/gi, ''))
        : NaN
  const value = Number.isFinite(rawValue) && rawValue > 0 ? Math.round(rawValue * 100) / 100 : 0

  const stageNumber = typeof raw.stage === 'number' ? raw.stage : Number(raw.stage)
  const stage = Number.isInteger(stageNumber) ? stages[stageNumber - 1] : undefined

  const date =
    typeof raw.expected_close_date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(raw.expected_close_date) &&
    !Number.isNaN(Date.parse(raw.expected_close_date))
      ? raw.expected_close_date
      : null

  const notes = Array.isArray(raw.notes)
    ? raw.notes.filter((n) => typeof n === 'string').join('\n')
    : typeof raw.notes === 'string'
      ? raw.notes
      : ''

  return {
    title,
    value,
    pipeline_id: stage?.pipeline_id ?? null,
    stage_id: stage?.stage_id ?? null,
    expected_close_date: date,
    notes: notes.trim().slice(0, 2000),
  }
}
