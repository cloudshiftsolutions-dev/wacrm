import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { channelLabel, statusLabel, statusTone, type Tone } from '@/lib/genesis/format';
import { cn } from '@/lib/utils';

const DOT: Record<Tone, string> = {
  good: 'bg-status-good',
  warning: 'bg-status-warning',
  critical: 'bg-status-serious',
  info: 'bg-info',
  neutral: 'bg-muted-foreground',
};

const CHIP: Record<Tone, string> = {
  good: 'bg-good-soft text-status-good',
  warning: 'bg-warn-soft text-status-warning',
  critical: 'bg-bad-soft text-status-serious',
  info: 'bg-info-soft text-info',
  neutral: 'bg-muted text-muted-foreground',
};

/** A soft-filled label with a coloured dot: readable in both modes, not by colour alone. */
export function ToneBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <Badge variant="secondary" className={cn('h-6 gap-1.5 px-2.5', CHIP[tone])}>
      <span aria-hidden className={cn('size-1.5 rounded-full', DOT[tone])} />
      {children}
    </Badge>
  );
}

export function StatusBadge({ status }: { status: string }) {
  return <ToneBadge tone={statusTone(status)}>{statusLabel(status)}</ToneBadge>;
}

export function ChannelName({ channel }: { channel: string }) {
  return <span className="whitespace-nowrap text-sm">{channelLabel(channel)}</span>;
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold text-foreground">{title}</h2>
        {subtitle && <p className="mt-0.5 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions}
    </div>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-foreground"
    >
      <span>{message}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="font-medium text-primary hover:underline">
          Try again
        </button>
      )}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('animate-pulse rounded-lg bg-muted', className)} />;
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: ReactNode;
}) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
      {error ? (
        <span className="block text-xs text-destructive">{error}</span>
      ) : (
        hint && <span className="block text-xs text-muted-foreground">{hint}</span>
      )}
    </label>
  );
}

export function AmountRow({
  label,
  value,
  strong,
}: {
  label: string;
  value: ReactNode;
  strong?: boolean;
}) {
  return (
    <div className={cn('flex justify-between gap-4', strong && 'border-t border-border pt-2 font-semibold')}>
      <span className={strong ? undefined : 'text-muted-foreground'}>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

/** Table surface used by every Genesis list. */
export function TableFrame({ children }: { children: ReactNode }) {
  return <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">{children}</div>;
}
