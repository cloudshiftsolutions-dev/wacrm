import { genesis, genesisSession } from './client';
import type { Me } from './types';

/**
 * Who answers a customer's WhatsApp chat: the CRM (its AI agent and the
 * team) or the Genesis sales agent. Genesis keeps this per phone number.
 */
export type ChatOwner = 'crm' | 'genesis';

export type ChatOwnerState = {
  /** False when Genesis has not seen this number yet. */
  known: boolean;
  owner: ChatOwner;
  /** False while Genesis's enquiry routing is switched off: the owner is stored but has no effect. */
  routing_enabled: boolean;
  stage: string | null;
  paused: boolean;
};

let access: Promise<boolean> | null = null;

/**
 * Whether this person may manage Genesis chats. Asked once per page load;
 * a failure (Genesis not connected, not signed in, offline) is not cached,
 * so the next chat opened tries again.
 */
export function canManageGenesisChats(): Promise<boolean> {
  access ??= genesisSession<Me>('GET').then(
    (me) => me.permissions.includes('oms:chats'),
    () => {
      access = null;
      return false;
    }
  );
  return access;
}

export function getChatOwner(phone: string, signal?: AbortSignal): Promise<ChatOwnerState> {
  return genesis<ChatOwnerState>(`/chats/owner?phone=${encodeURIComponent(phone)}`, { signal });
}

export function setChatOwner(phone: string, owner: ChatOwner): Promise<ChatOwnerState> {
  return genesis<ChatOwnerState>('/chats/owner', { method: 'PUT', body: { phone, owner } });
}
