import { getT } from '@/lib/i18n/translate'
import { SMTP_PRIVATE_HOST_ALLOWLIST_ENV, type SmtpError } from './smtp'

const t = getT('Api')

/** One sentence the account can act on, plus what the server said. */
export function smtpErrorMessage(err: SmtpError): string {
  const base =
    err.code === 'blocked_host'
      ? t('email.smtp.blocked_host', { envVar: SMTP_PRIVATE_HOST_ALLOWLIST_ENV })
      : t(`email.smtp.${err.code}`)
  return err.detail ? `${base} (${err.detail})` : base
}
