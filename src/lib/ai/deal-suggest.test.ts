import { describe, expect, it } from 'vitest'

import { buildDealPrompt, parseDealSuggestion, transcriptMessage } from './deal-suggest'

const stages = [
  { pipeline_id: 'p1', pipeline_name: 'Sales', stage_id: 's1', stage_name: 'New Lead' },
  { pipeline_id: 'p1', pipeline_name: 'Sales', stage_id: 's2', stage_name: 'Proposal' },
]

describe('buildDealPrompt', () => {
  it('numbers the stages and names the customer', () => {
    const prompt = buildDealPrompt({ stages, contactName: 'Ravi', today: '2026-12-17' })
    expect(prompt).toContain('1. Sales / New Lead')
    expect(prompt).toContain('2. Sales / Proposal')
    expect(prompt).toContain('Ravi')
  })
})

describe('transcriptMessage', () => {
  it('labels each side', () => {
    const msg = transcriptMessage([
      { role: 'user', content: 'Need a CRM' },
      { role: 'assistant', content: 'Sure' },
    ])
    expect(msg.role).toBe('user')
    expect(msg.content).toContain('Customer: Need a CRM\nUs: Sure')
  })
})

describe('parseDealSuggestion', () => {
  it('reads a clean answer and maps the stage number', () => {
    const s = parseDealSuggestion(
      '{"title":"Ravi Foods - WhatsApp bot","value":45000,"stage":2,"expected_close_date":"2027-01-10","notes":"Wants order bot"}',
      stages,
    )
    expect(s).toEqual({
      title: 'Ravi Foods - WhatsApp bot',
      value: 45000,
      pipeline_id: 'p1',
      stage_id: 's2',
      expected_close_date: '2027-01-10',
      notes: 'Wants order bot',
    })
  })

  it('copes with code fences, rupee text values, note lists and a bad stage', () => {
    const s = parseDealSuggestion(
      'Here you go:\n```json\n{"title":"X","value":"₹1,20,000","stage":9,"expected_close_date":"soon","notes":["a","b"]}\n```',
      stages,
    )
    expect(s).toMatchObject({
      value: 120000,
      stage_id: null,
      pipeline_id: null,
      expected_close_date: null,
      notes: 'a\nb',
    })
  })

  it('returns null when there is no JSON', () => {
    expect(parseDealSuggestion('Sorry, I cannot help.', stages)).toBeNull()
  })
})
