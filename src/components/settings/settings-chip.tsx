import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/**
 * Small outlined status / role chip used across settings (Overview,
 * Members presence, WhatsApp banner…). Matches the mockup's `.chip`:
 * 22px tall, hairline border, 12px text, optional leading dot or icon.
 * Never a filled pill. Colours come from theme tokens only.
 */
export type ChipVariant = 'owner' | 'admin' | 'ok' | 'warn' | 'muted';

const VARIANTS: Record<ChipVariant, string> = {
  owner: '[&_svg]:text-status-warning',
  admin: '[&_svg]:text-primary',
  ok: '[&_svg]:text-status-good',
  warn: '[&_svg]:text-status-warning',
  muted: '',
};

export function SettingsChip({
  variant = 'muted',
  className,
  children,
}: {
  variant?: ChipVariant;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'inline-flex h-[22px] items-center gap-1.5 rounded-md border border-border px-2 text-xs whitespace-nowrap text-muted-foreground [&_svg]:size-3.5',
        VARIANTS[variant],
        className,
      )}
    >
      {children}
    </span>
  );
}

export type StatusDotTone = 'ok' | 'warn' | 'bad' | 'muted';

const DOT_TONES: Record<StatusDotTone, string> = {
  ok: 'bg-status-good',
  warn: 'bg-status-warning',
  bad: 'bg-destructive',
  muted: 'bg-muted-foreground',
};

/** A small 6px status dot (connected, pending, presence…). */
export function StatusDot({
  tone = 'ok',
  className,
}: {
  tone?: StatusDotTone;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn('inline-block size-1.5 shrink-0 rounded-full', DOT_TONES[tone], className)}
    />
  );
}
