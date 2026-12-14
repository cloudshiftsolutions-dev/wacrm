import { format, formatDistanceToNow } from 'date-fns';

export const CHANNEL_LABELS: Record<string, string> = {
  whatsapp: 'WhatsApp',
  tradesala: 'Tradesala',
  amazon: 'Amazon',
  website: 'Website',
  manual: 'Manual',
};

export const channelLabel = (code: string) => CHANNEL_LABELS[code] ?? code;

export const SOURCE_LABELS: Record<string, string> = {
  agent: 'WhatsApp agent',
  payment: 'Payment',
  staff: 'Staff',
  sync: 'Channel sync',
  system: 'System',
};

/** "READY_TO_DISPATCH" → "Ready to dispatch" */
export function statusLabel(status: string): string {
  const words = status.toLowerCase().replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export type Tone = 'good' | 'warning' | 'critical' | 'info' | 'neutral';

const TONES: Record<Exclude<Tone, 'neutral'>, string[]> = {
  good: ['PAID', 'DELIVERED', 'ORDER_CONFIRMED'],
  warning: [
    'AWAITING_PAYMENT',
    'PAYMENT_VERIFICATION_PENDING',
    'ON_HOLD',
    'RETURN_REQUESTED',
    'REFUND_PENDING',
  ],
  critical: ['CANCELLED', 'EXCEPTION', 'RETURNED', 'REFUNDED'],
  info: ['PROCESSING', 'PACKED', 'READY_TO_DISPATCH', 'DISPATCHED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'],
};

export function statusTone(status: string): Tone {
  for (const [tone, statuses] of Object.entries(TONES)) {
    if (statuses.includes(status)) return tone as Tone;
  }
  return 'neutral';
}

export const dateTime = (iso: string | null | undefined) =>
  iso ? format(new Date(iso), 'd MMM yyyy, h:mm a') : '—';

export const ago = (iso: string | null | undefined) =>
  iso ? formatDistanceToNow(new Date(iso), { addSuffix: true }) : 'never';

/** Rupees typed by a person → paise, or null when it is not a valid amount. */
export function toPaise(rupees: string): number | null {
  const text = rupees.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  return Math.round(Number(text) * 100);
}

/** An Indian mobile number, with or without 91. */
export function isIndianMobile(phone: string): boolean {
  return /^(91)?\d{10}$/.test(phone.replace(/\D/g, ''));
}
