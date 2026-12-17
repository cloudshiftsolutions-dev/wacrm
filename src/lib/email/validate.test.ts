import { describe, expect, it } from 'vitest'

import {
  hasLineBreak,
  isValidEmail,
  normalizeSmtpHost,
  parseCcList,
  sanitizeEmailSearch,
  validateOutgoingContent,
  validateSmtpSettings,
} from './validate'

describe('isValidEmail', () => {
  it.each(['a@b.co', 'first.last+tag@sub.example.com', 'ünï@exämple.de'])('accepts %s', (v) => {
    expect(isValidEmail(v)).toBe(true)
  })

  it.each([
    '',
    'plain',
    'a@b',
    'a b@c.com',
    'a@b.com\nBcc: x@y.com',
    'Name <a@b.com>',
    'a@b.com, c@d.com',
    `${'a'.repeat(320)}@b.com`,
  ])('rejects %j', (v) => {
    expect(isValidEmail(v)).toBe(false)
  })

  it('rejects non-strings', () => {
    expect(isValidEmail(null)).toBe(false)
    expect(isValidEmail(42)).toBe(false)
  })
})

describe('hasLineBreak', () => {
  it('catches CR, LF and the Unicode separators', () => {
    expect(hasLineBreak('a\nb')).toBe(true)
    expect(hasLineBreak('a\rb')).toBe(true)
    expect(hasLineBreak('a\u2028b')).toBe(true)
    expect(hasLineBreak('plain subject')).toBe(false)
  })
})

describe('parseCcList', () => {
  it('splits on commas and semicolons, lower-cases and de-duplicates', () => {
    expect(parseCcList('A@x.com; b@x.com, a@X.com ,')).toEqual({
      ok: true,
      value: ['a@x.com', 'b@x.com'],
    })
  })

  it('accepts an array and treats missing as empty', () => {
    expect(parseCcList(['a@x.com'])).toEqual({ ok: true, value: ['a@x.com'] })
    expect(parseCcList(undefined)).toEqual({ ok: true, value: [] })
  })

  it('drops the main recipient', () => {
    expect(parseCcList('to@x.com, cc@x.com', 'TO@x.com')).toEqual({
      ok: true,
      value: ['cc@x.com'],
    })
  })

  it('rejects an invalid address, a wrong type and more than ten', () => {
    expect(parseCcList('a@x.com, nope')).toEqual({ ok: false, error: 'ccInvalid' })
    expect(parseCcList(7)).toEqual({ ok: false, error: 'ccInvalid' })
    const many = Array.from({ length: 11 }, (_, i) => `u${i}@x.com`)
    expect(parseCcList(many)).toEqual({ ok: false, error: 'ccTooMany' })
  })
})

describe('normalizeSmtpHost', () => {
  it('lower-cases and strips a trailing dot and brackets', () => {
    expect(normalizeSmtpHost(' SMTP.Example.com. ')).toBe('smtp.example.com')
    expect(normalizeSmtpHost('[2001:db8::1]')).toBe('2001:db8::1')
    expect(normalizeSmtpHost('93.184.216.34')).toBe('93.184.216.34')
  })

  it.each(['', 'smtp.example.com:465', 'smtp://x.com', 'a b.com', 'x.com/path', '-bad.com', 7])(
    'rejects %j',
    (v) => {
      expect(normalizeSmtpHost(v)).toBeNull()
    },
  )
})

describe('validateSmtpSettings', () => {
  const valid = {
    smtp_host: 'smtp.example.com',
    smtp_port: 465,
    smtp_username: 'me@example.com',
    smtp_password: ' secret ',
    from_email: 'Sales@Example.com',
    from_name: ' Sales team ',
    reply_to: '',
  }

  it('normalises a valid form and keeps the password as typed', () => {
    expect(validateSmtpSettings(valid)).toEqual({
      ok: true,
      value: {
        host: 'smtp.example.com',
        port: 465,
        username: 'me@example.com',
        password: ' secret ',
        fromEmail: 'sales@example.com',
        fromName: 'Sales team',
        replyTo: null,
      },
    })
  })

  it('allows an empty password so the stored one can be kept', () => {
    const result = validateSmtpSettings({ ...valid, smtp_password: undefined })
    expect(result.ok && result.value.password).toBe('')
  })

  it.each([
    [{ smtp_host: 'localhost:25' }, 'hostInvalid'],
    [{ smtp_port: 25 }, 'portInvalid'],
    [{ smtp_port: '22' }, 'portInvalid'],
    [{ smtp_username: '' }, 'usernameRequired'],
    [{ smtp_username: 'a\r\nb' }, 'usernameRequired'],
    [{ smtp_password: 'x'.repeat(1025) }, 'passwordInvalid'],
    [{ from_email: 'nope' }, 'fromEmailInvalid'],
    [{ from_name: 'A\nBcc: x@y.com' }, 'fromNameInvalid'],
    [{ reply_to: 'nope' }, 'replyToInvalid'],
  ])('rejects %j with %s', (patch, error) => {
    expect(validateSmtpSettings({ ...valid, ...patch })).toEqual({ ok: false, error })
  })
})

describe('validateOutgoingContent', () => {
  it('trims the subject and normalises line endings in the body', () => {
    expect(validateOutgoingContent({ subject: ' Hi ', body: 'a\r\nb\rc' })).toEqual({
      ok: true,
      value: { subject: 'Hi', body: 'a\nb\nc' },
    })
  })

  it.each([
    [{ subject: '', body: 'x' }, 'subjectRequired'],
    [{ subject: 'a\nBcc: x@y.com', body: 'x' }, 'subjectInvalid'],
    [{ subject: 's'.repeat(256), body: 'x' }, 'subjectInvalid'],
    [{ subject: 'Hi', body: '   ' }, 'bodyRequired'],
    [{ subject: 'Hi', body: 42 }, 'bodyRequired'],
    [{ subject: 'Hi', body: 'x'.repeat(100_001) }, 'bodyTooLong'],
  ])('rejects %j with %s', (input, error) => {
    expect(validateOutgoingContent(input)).toEqual({ ok: false, error })
  })
})

describe('sanitizeEmailSearch', () => {
  it('removes the characters PostgREST filters treat as syntax', () => {
    expect(sanitizeEmailSearch('a,b.ilike.*x*)(%_"\\')).toBe('ab.ilike.x')
    expect(sanitizeEmailSearch('  quote for acme@x.com ')).toBe('quote for acme@x.com')
  })
})
