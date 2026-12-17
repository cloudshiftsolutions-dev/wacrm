import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const lookupMock = vi.fn()
vi.mock('node:dns/promises', () => ({ lookup: (...args: unknown[]) => lookupMock(...args) }))

const createTransportMock = vi.fn()
vi.mock('nodemailer', () => ({
  default: { createTransport: (...args: unknown[]) => createTransportMock(...args) },
}))

import {
  resolveSmtpTarget,
  sendSmtpMail,
  SMTP_PRIVATE_HOST_ALLOWLIST_ENV,
  SmtpError,
  toSmtpError,
  verifySmtp,
  type SmtpConfig,
} from './smtp'

const config: SmtpConfig = {
  host: 'smtp.example.com',
  port: 465,
  username: 'me@example.com',
  password: 'secret',
  fromEmail: 'sales@example.com',
  fromName: 'Sales',
  replyTo: null,
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  } catch (err) {
    return err instanceof SmtpError ? err.code : `not SmtpError: ${String(err)}`
  }
  return 'resolved'
}

beforeEach(() => {
  lookupMock.mockReset()
  createTransportMock.mockReset()
  delete process.env[SMTP_PRIVATE_HOST_ALLOWLIST_ENV]
})

afterEach(() => {
  delete process.env[SMTP_PRIVATE_HOST_ALLOWLIST_ENV]
})

describe('resolveSmtpTarget', () => {
  it('connects to the checked address and keeps the name for TLS', async () => {
    lookupMock.mockResolvedValue([{ address: '93.184.216.34', family: 4 }])
    await expect(resolveSmtpTarget('SMTP.Example.com')).resolves.toEqual({
      connectHost: '93.184.216.34',
      servername: 'smtp.example.com',
      trustedPrivate: false,
    })
  })

  it('blocks a name when any of its addresses is private', async () => {
    lookupMock.mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
      { address: '10.0.0.5', family: 4 },
    ])
    expect(await codeOf(resolveSmtpTarget('smtp.example.com'))).toBe('blocked_host')
  })

  it.each(['127.0.0.1', '10.1.2.3', '169.254.169.254', '::1', '::ffff:127.0.0.1'])(
    'blocks the literal address %s without a lookup',
    async (ip) => {
      expect(await codeOf(resolveSmtpTarget(ip))).toBe('blocked_host')
      expect(lookupMock).not.toHaveBeenCalled()
    },
  )

  it.each(['localhost', 'mail.localhost', 'mail.local', 'smtp.internal'])(
    'blocks the internal name %s without a lookup',
    async (host) => {
      expect(await codeOf(resolveSmtpTarget(host))).toBe('blocked_host')
      expect(lookupMock).not.toHaveBeenCalled()
    },
  )

  it('reports a name that does not resolve', async () => {
    lookupMock.mockRejectedValue(new Error('ENOTFOUND'))
    expect(await codeOf(resolveSmtpTarget('nope.example.com'))).toBe('unresolvable')
    lookupMock.mockResolvedValue([])
    expect(await codeOf(resolveSmtpTarget('nope.example.com'))).toBe('unresolvable')
  })

  it('accepts a public IP literal with no TLS server name', async () => {
    await expect(resolveSmtpTarget('93.184.216.34')).resolves.toEqual({
      connectHost: '93.184.216.34',
      servername: undefined,
      trustedPrivate: false,
    })
  })

  it('lets the operator allow an exact private host', async () => {
    process.env[SMTP_PRIVATE_HOST_ALLOWLIST_ENV] = ' 127.0.0.1 , Mail.Internal '
    await expect(resolveSmtpTarget('127.0.0.1')).resolves.toMatchObject({
      connectHost: '127.0.0.1',
      trustedPrivate: true,
    })
    await expect(resolveSmtpTarget('mail.internal')).resolves.toMatchObject({
      connectHost: 'mail.internal',
      servername: 'mail.internal',
      trustedPrivate: true,
    })
    expect(await codeOf(resolveSmtpTarget('10.0.0.1'))).toBe('blocked_host')
  })
})

describe('toSmtpError', () => {
  it.each([
    [{ code: 'EAUTH', response: '535 5.7.8 Bad credentials' }, 'auth'],
    [{ code: 'ECONNECTION' }, 'connection'],
    [{ code: 'ETIMEDOUT' }, 'connection'],
    [{ code: 'ESOCKET', message: 'self-signed certificate' }, 'tls'],
    [{ code: 'ETLS' }, 'tls'],
    [{ code: 'EENVELOPE', response: '550 No such user' }, 'rejected'],
    [{ code: 'EWHATEVER' }, 'unknown'],
    [null, 'unknown'],
  ])('maps %j to %s', (err, code) => {
    expect(toSmtpError(err).code).toBe(code)
  })

  it('keeps a short, single-line copy of the server response', () => {
    const err = toSmtpError({ code: 'EAUTH', response: `535 bad\r\nlogin ${'x'.repeat(400)}` })
    expect(err.detail?.startsWith('535 bad login')).toBe(true)
    expect(err.detail?.length).toBe(300)
  })

  it('passes an SmtpError through unchanged', () => {
    const original = new SmtpError('blocked_host')
    expect(toSmtpError(original)).toBe(original)
  })
})

describe('transport', () => {
  function fakeTransport(overrides: Record<string, unknown> = {}) {
    const transport = {
      verify: vi.fn().mockResolvedValue(true),
      sendMail: vi.fn().mockResolvedValue({ messageId: '<id@example.com>', rejected: [] }),
      close: vi.fn(),
      ...overrides,
    }
    createTransportMock.mockReturnValue(transport)
    return transport
  }

  beforeEach(() => {
    lookupMock.mockResolvedValue([{ address: '93.184.216.34', family: 4 }])
  })

  it('uses implicit TLS on 465 and pins the resolved address', async () => {
    const transport = fakeTransport()
    await verifySmtp(config)
    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({
        host: '93.184.216.34',
        port: 465,
        secure: true,
        requireTLS: false,
        tls: { servername: 'smtp.example.com' },
        auth: { user: 'me@example.com', pass: 'secret' },
        disableFileAccess: true,
        disableUrlAccess: true,
      }),
    )
    expect(transport.close).toHaveBeenCalled()
  })

  it('requires STARTTLS on 587', async () => {
    fakeTransport()
    await verifySmtp({ ...config, port: 587 })
    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({ secure: false, requireTLS: true }),
    )
  })

  it('does not force TLS for an operator-allowed private host', async () => {
    process.env[SMTP_PRIVATE_HOST_ALLOWLIST_ENV] = '127.0.0.1'
    fakeTransport()
    await verifySmtp({ ...config, host: '127.0.0.1', port: 2525 })
    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({ host: '127.0.0.1', secure: false, requireTLS: false }),
    )
  })

  it('never opens a connection to a blocked host', async () => {
    expect(await codeOf(verifySmtp({ ...config, host: '10.0.0.1' }))).toBe('blocked_host')
    expect(createTransportMock).not.toHaveBeenCalled()
  })

  it('turns a login failure into an auth error and still closes', async () => {
    const transport = fakeTransport({
      verify: vi.fn().mockRejectedValue({ code: 'EAUTH', response: '535 nope' }),
    })
    expect(await codeOf(verifySmtp(config))).toBe('auth')
    expect(transport.close).toHaveBeenCalled()
  })

  it('sends plain text with the configured sender', async () => {
    const transport = fakeTransport()
    const result = await sendSmtpMail(
      { ...config, replyTo: 'help@example.com' },
      { to: 'bob@x.com', cc: ['c@x.com'], subject: 'Hi', text: 'Hello' },
    )
    expect(result).toEqual({ messageId: '<id@example.com>' })
    expect(transport.sendMail).toHaveBeenCalledWith({
      from: { name: 'Sales', address: 'sales@example.com' },
      to: 'bob@x.com',
      cc: ['c@x.com'],
      replyTo: 'help@example.com',
      subject: 'Hi',
      text: 'Hello',
    })
  })

  it('treats a rejected main recipient as a failure', async () => {
    fakeTransport({
      sendMail: vi.fn().mockResolvedValue({ rejected: ['bob@x.com'], response: '550 no' }),
    })
    expect(
      await codeOf(sendSmtpMail(config, { to: 'bob@x.com', cc: [], subject: 'Hi', text: 'x' })),
    ).toBe('rejected')
  })
})
