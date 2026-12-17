import { describe, expect, it } from 'vitest'

import {
  buildEmailDraftPrompt,
  draftRequestMessage,
  parseDraftRequest,
  parseEmailDraft,
} from './ai-draft'

describe('parseDraftRequest', () => {
  it('needs an instruction', () => {
    expect(parseDraftRequest({})).toEqual({ ok: false, error: 'draftInstructionRequired' })
    expect(parseDraftRequest({ instruction: '   ' })).toEqual({
      ok: false,
      error: 'draftInstructionRequired',
    })
  })

  it('caps the instruction length', () => {
    expect(parseDraftRequest({ instruction: 'x'.repeat(2001) })).toEqual({
      ok: false,
      error: 'draftInstructionTooLong',
    })
  })

  it('trims and carries the current draft', () => {
    expect(
      parseDraftRequest({ instruction: ' follow up ', subject: ' Quote ', body: ' Hi ' }),
    ).toEqual({
      ok: true,
      value: { instruction: 'follow up', currentSubject: 'Quote', currentBody: 'Hi' },
    })
  })

  it('ignores a draft that is not text and trims an oversized one', () => {
    const result = parseDraftRequest({ instruction: 'x', subject: 7, body: 'b'.repeat(7000) })
    expect(result.ok && result.value.currentSubject).toBe('')
    expect(result.ok && result.value.currentBody.length).toBe(6000)
  })
})

describe('buildEmailDraftPrompt', () => {
  const base = {
    businessName: 'Acme',
    senderName: 'Asha Rao',
    recipientName: 'Bob',
    recipientCompany: 'Bolt Ltd',
    accountPrompt: 'We sell bolts.',
  }

  it('names the business, sender and recipient and includes the background', () => {
    const prompt = buildEmailDraftPrompt(base)
    expect(prompt).toContain('business emails for Acme')
    expect(prompt).toContain('The sender is Asha Rao.')
    expect(prompt).toContain('The recipient is Bob at Bolt Ltd.')
    expect(prompt).toContain('We sell bolts.')
    expect(prompt).toContain('never invent prices')
  })

  it('asks for a neutral greeting when the recipient is unknown', () => {
    const prompt = buildEmailDraftPrompt({
      ...base,
      senderName: null,
      recipientName: null,
      recipientCompany: null,
      accountPrompt: null,
    })
    expect(prompt).toContain('use a neutral greeting')
    expect(prompt).not.toContain('The sender is')
    expect(prompt).not.toContain('Background about the business')
  })
})

describe('draftRequestMessage', () => {
  it('sends only the instruction for a blank composer', () => {
    const message = draftRequestMessage({ instruction: 'Say hi', currentSubject: '', currentBody: '' })
    expect(message).toEqual({ role: 'user', content: 'What the email should do:\nSay hi' })
  })

  it('adds the current draft when there is one', () => {
    const { content } = draftRequestMessage({
      instruction: 'Shorter',
      currentSubject: 'Quote',
      currentBody: 'Long text',
    })
    expect(content).toContain('Current draft:\nSubject: Quote\n\nLong text')
  })
})

describe('parseEmailDraft', () => {
  it('reads the JSON answer', () => {
    expect(parseEmailDraft('{"subject":"Your quote","body":"Hi Bob,\\r\\n\\r\\nThanks."}')).toEqual({
      subject: 'Your quote',
      body: 'Hi Bob,\n\nThanks.',
    })
  })

  it('reads JSON wrapped in prose or a code fence', () => {
    expect(
      parseEmailDraft('Here you go:\n```json\n{"subject":"A","body":"B"}\n```'),
    ).toEqual({ subject: 'A', body: 'B' })
  })

  it('makes the subject one clean line the send route accepts', () => {
    const draft = parseEmailDraft(
      JSON.stringify({ subject: ` "Line one\nBcc: x@y.com" `, body: 'B' }),
    )
    expect(draft?.subject).toBe('Line one Bcc: x@y.com')
    expect(parseEmailDraft(JSON.stringify({ subject: 's'.repeat(400), body: 'B' }))?.subject).toHaveLength(
      255,
    )
  })

  it('keeps the body when the subject is missing', () => {
    expect(parseEmailDraft('{"body":"Only a body"}')).toEqual({ subject: '', body: 'Only a body' })
  })

  it('falls back to plain text, lifting a Subject line', () => {
    expect(parseEmailDraft('Subject: Hello there\n\nHi Bob,\nThanks.')).toEqual({
      subject: 'Hello there',
      body: 'Hi Bob,\nThanks.',
    })
    expect(parseEmailDraft('Hi Bob,\nThanks.')).toEqual({ subject: '', body: 'Hi Bob,\nThanks.' })
  })

  it('returns null for nothing usable', () => {
    expect(parseEmailDraft('')).toBeNull()
    expect(parseEmailDraft('   ')).toBeNull()
    expect(parseEmailDraft('{"subject":"No body"}')).toBeNull()
    expect(parseEmailDraft('{"subject":"x","body":"  "}')).toBeNull()
  })
})
