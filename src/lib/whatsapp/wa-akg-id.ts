/**
 * How an account marks that it uses the WA-AKG gateway: its
 * whatsapp_config.phone_number_id is `wa-akg:<sessionId>`.
 * No Node imports, so client components can use these too.
 */
export const WA_AKG_PREFIX = 'wa-akg:'

export function isWaAkgPhoneNumberId(phoneNumberId: string | null | undefined): boolean {
  return typeof phoneNumberId === 'string' && phoneNumberId.startsWith(WA_AKG_PREFIX)
}

export function waAkgSessionId(phoneNumberId: string): string {
  return phoneNumberId.slice(WA_AKG_PREFIX.length).trim()
}

export function waAkgPhoneNumberId(sessionId: string): string {
  return `${WA_AKG_PREFIX}${sessionId.trim()}`
}
