'use client'

import { useEffect, useState } from 'react'

import { useAuth } from '@/hooks/use-auth'
import { createClient } from '@/lib/supabase/client'
import { isWaAkgPhoneNumberId } from '@/lib/whatsapp/wa-akg-id'

/**
 * True when the current account sends WhatsApp through the WA-AKG gateway
 * (a linked device) instead of the Meta Cloud API. Gateway accounts have no
 * Meta message templates and no 24-hour reply window, so template prompts
 * are hidden for them. False while loading, so nothing flickers away.
 */
export function useOnWaAkgGateway(): boolean {
  const { accountId } = useAuth()
  const [onGateway, setOnGateway] = useState(false)

  useEffect(() => {
    if (!accountId) return
    let cancelled = false
    createClient()
      .from('whatsapp_config')
      .select('phone_number_id')
      .eq('account_id', accountId)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setOnGateway(isWaAkgPhoneNumberId(data?.phone_number_id))
      })
    return () => {
      cancelled = true
    }
  }, [accountId])

  return onGateway
}
