'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { fetchAllPages } from '@/lib/supabase/paged-query';
import { Broadcast, BroadcastRecipient, RecipientStatus } from '@/types';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  ArrowLeft,
  Loader2,
  Download,
  ChevronDown,
  Trash2,
  Pencil,
  PlayCircle,
  RotateCcw,
  TriangleAlert,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  getBroadcastStatus,
  getRecipientStatus,
} from '@/lib/broadcast-status';
import { isBroadcastDeliveryInFlight } from '@/lib/whatsapp/broadcast-delivery-lease';
import { settingsGhostButtonClass } from '@/components/settings/settings-layout';
import { cn } from '@/lib/utils';
import { useTranslations } from 'next-intl';

const ROOT = 'flex min-h-0 flex-1 flex-col bg-card dark:bg-background';
const GUTTER = 'px-4 sm:px-6 lg:px-8';
const MONO = 'font-mono tabular-nums';
const CHIP =
  'inline-flex h-6 items-center gap-1.5 rounded-[6px] border border-border px-2 text-xs leading-none font-normal tracking-normal whitespace-nowrap text-muted-foreground';
const GHOST = cn(settingsGhostButtonClass, 'gap-2 font-normal');
const EMPTY =
  'rounded-[12px] border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground';
/* Recipients: contact / phone / status / sent / delivered / read / error.
 * Phone keeps contact + status; mid widths add the error; xl shows all. */
const GRID =
  'grid items-center gap-4 px-4 grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_120px_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.4fr)_150px_120px_104px_104px_104px_minmax(0,1.2fr)]';
const CELL = 'truncate text-[13px] text-muted-foreground';

/** 6px dot colours (label keys from broadcast-status). */
const BROADCAST_DOT: Record<string, string> = {
  sent: 'bg-status-good',
  sending: 'bg-current text-primary',
  draft: 'bg-muted-foreground',
  failed: 'bg-destructive',
  scheduled: 'bg-status-warning',
};
const RECIPIENT_DOT: Record<string, string> = {
  pending: 'bg-status-warning',
  sent: 'bg-muted-foreground',
  delivered: 'bg-current text-primary',
  read: 'bg-status-good',
  replied: 'bg-status-good',
  failed: 'bg-destructive',
};

function StatusChip({
  dot,
  children,
}: {
  dot: string;
  children: React.ReactNode;
}) {
  return (
    <span className={CHIP}>
      <span className={cn('size-1.5 shrink-0 rounded-full', dot)} />
      {children}
    </span>
  );
}

function pctOf(value: number, total: number): number {
  return total > 0 ? Math.round((value / total) * 100) : 0;
}

/** Short stamp for the narrow time columns; the full value is the title. */
function shortStamp(iso?: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fullStamp(iso?: string | null): string | undefined {
  return iso ? new Date(iso).toLocaleString() : undefined;
}

const RECIPIENT_STATUSES: readonly RecipientStatus[] = [
  'pending',
  'sent',
  'delivered',
  'read',
  'replied',
  'failed',
];

/**
 * CSV export helper — RFC 4180 quoting. Quote every field so
 * commas/newlines/quotes round-trip cleanly.
 */
function toCsv(rows: string[][]): string {
  const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
  return rows.map((r) => r.map(escape).join(',')).join('\n');
}

function downloadBlob(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function BroadcastDetailPage() {
  const params = useParams();
  const router = useRouter();
  const t = useTranslations('Broadcasts.detail');
  const tStatus = useTranslations('Broadcasts.status');
  const broadcastId = params.id as string;

  const [broadcast, setBroadcast] = useState<Broadcast | null>(null);
  const [recipients, setRecipients] = useState<BroadcastRecipient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<RecipientStatus | 'all'>(
    'all',
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deliveryInFlight, setDeliveryInFlight] = useState(false);
  const [resumingScope, setResumingScope] = useState<
    'pending' | 'failed' | null
  >(null);

  const fetchData = useCallback(async () => {
    try {
      const supabase = createClient();

      const { data: bc, error: bcError } = await supabase
        .from('broadcasts')
        .select('*')
        .eq('id', broadcastId)
        .single();

      if (bcError) throw bcError;
      setBroadcast(bc);
      setDeliveryInFlight(await isBroadcastDeliveryInFlight(supabase, broadcastId));

      const recs = await fetchAllPages<BroadcastRecipient>((from, to) =>
        supabase
          .from('broadcast_recipients')
          .select('*, contact:contacts(*)')
          .eq('broadcast_id', broadcastId)
          .order('created_at', { ascending: false })
          .order('id')
          .range(from, to),
      );
      setRecipients(recs);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('notFound'));
    } finally {
      setLoading(false);
    }
  }, [broadcastId, t]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const filteredRecipients = useMemo(
    () =>
      statusFilter === 'all'
        ? recipients
        : recipients.filter((r) => r.status === statusFilter),
    [recipients, statusFilter],
  );

  function handleExport() {
    if (!broadcast) return;
    const header = [
      t('table.contact'),
      t('table.phone'),
      t('table.status'),
      t('table.sent'),
      t('table.delivered'),
      t('table.read'),
      t('table.error'),
    ];
    const rows = recipients.map((r) => [
      r.contact?.name ?? '',
      r.contact?.phone ?? '',
      r.status,
      r.sent_at ?? '',
      r.delivered_at ?? '',
      r.read_at ?? '',
      r.error_message ?? '',
    ]);
    const csv = toCsv([header, ...rows]);
    const safeName = broadcast.name.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase();
    downloadBlob(`broadcast-${safeName}-${broadcastId.slice(0, 8)}.csv`, csv);
  }

  /**
   * Hand the leftovers to the server (issue #472).
   *
   * The wizard's send loop lives in the tab that started the campaign,
   * so navigating away strands the rest as 'pending' with the broadcast
   * stuck 'sending'. This is the recovery, and the same call retries
   * failed recipients.
   */
  async function handleResume(scope: 'pending' | 'failed') {
    setResumingScope(scope);
    try {
      const res = await fetch(`/api/whatsapp/broadcast/${broadcastId}/resume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope }),
      });
      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        toast.error(
          t('toastResumeFailed', {
            error: payload?.error || `HTTP ${res.status}`,
          }),
        );
        return;
      }

      toast.success(
        payload.remaining > 0
          ? t('toastResumeStartedCapped', {
              count: payload.resuming,
              remaining: payload.remaining,
            })
          : t('toastResumeStarted', { count: payload.resuming }),
      );
      // Delivery runs server-side after the 202, so the counts here are
      // a snapshot — reload to pick up the first of it.
      await fetchData();
    } catch (err) {
      toast.error(
        t('toastResumeFailed', {
          error: err instanceof Error ? err.message : t('unknownError'),
        }),
      );
    } finally {
      setResumingScope(null);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    const supabase = createClient();
    // broadcast_recipients cascades on broadcasts.id (migration 001), so a
    // single delete is sufficient — the aggregate trigger in migration 003
    // is defined on broadcast_recipients but fires only on its own row
    // changes, not on a cascaded drop of the parent row.
    const { error: delErr } = await supabase
      .from('broadcasts')
      .delete()
      .eq('id', broadcastId);
    setDeleting(false);
    if (delErr) {
      toast.error(t('toastFailedDelete', { error: delErr.message }));
      return;
    }
    toast.success(t('toastDeleted'));
    router.push('/broadcasts');
  }

  if (loading) {
    return (
      <div className={cn(ROOT, 'items-center justify-center')}>
        <Loader2
          className="size-5 animate-spin text-muted-foreground"
          strokeWidth={1.5}
        />
      </div>
    );
  }

  if (error || !broadcast) {
    return (
      <div className={cn(ROOT, 'items-center justify-center gap-3 px-4')}>
        <p className="text-sm text-destructive">{error ?? t('notFound')}</p>
        <Button
          variant="outline"
          onClick={() => router.push('/broadcasts')}
          className={GHOST}
        >
          <ArrowLeft className="size-4" strokeWidth={1.5} />
          {t('backToBroadcasts')}
        </Button>
      </div>
    );
  }

  const status = getBroadcastStatus(broadcast.status);
  const total = broadcast.total_recipients;

  const pendingCount = recipients.filter((r) => r.status === 'pending').length;
  const retryableCount = recipients.filter((r) => r.status === 'failed').length;
  // A campaign whose tab went away sits in 'sending' with recipients
  // still pending and nothing left to move them. Name that state rather
  // than leaving a permanently pulsing "sending" badge.
  const isStalled = broadcast.status === 'sending' && pendingCount > 0;

  const stats = [
    { key: 'total', label: t('stats.totalRecipients'), value: total },
    { key: 'sent', label: t('stats.sent'), value: broadcast.sent_count },
    {
      key: 'delivered',
      label: t('stats.delivered'),
      value: broadcast.delivered_count,
    },
    { key: 'read', label: t('stats.read'), value: broadcast.read_count },
    {
      key: 'replied',
      label: t('stats.replied'),
      value: broadcast.replied_count,
    },
    { key: 'failed', label: t('stats.failed'), value: broadcast.failed_count },
  ];
  // Funnel: each bar is a share of all recipients.
  const funnelSteps = stats.slice(1, 5);

  return (
    <div className={ROOT}>
      {/* Head */}
      <div className={cn('shrink-0 pt-4 sm:pt-5 lg:pt-6', GUTTER)}>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h1 className="flex min-w-0 items-center gap-2.5 text-[20px] leading-7 font-medium tracking-[-0.01em] text-foreground md:text-[22px]">
              <button
                type="button"
                onClick={() => router.push('/broadcasts')}
                aria-label={t('backToBroadcasts')}
                className="grid size-9 shrink-0 place-items-center rounded-[8px] text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <ArrowLeft className="size-4" strokeWidth={1.5} />
              </button>
              <span className="truncate">{broadcast.name}</span>
              <StatusChip
                dot={cn(
                  BROADCAST_DOT[status.label] ?? 'bg-muted-foreground',
                  status.pulse && 'animate-pulse',
                )}
              >
                {tStatus(status.label)}
              </StatusChip>
            </h1>
            <p className="mt-1 truncate text-sm text-muted-foreground">
              {t('templateLabel')}{' '}
              <span className={cn(MONO, 'text-[13px]')}>
                {broadcast.template_name}
              </span>
              {' · '}
              {t('createdLower', {
                date: new Date(broadcast.created_at).toLocaleString(undefined, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }),
              })}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {broadcast.status === 'draft' && (
              <Button
                onClick={() => router.push(`/broadcasts/new?draft=${broadcast.id}`)}
                className="h-9 gap-2 rounded-[8px] bg-foreground px-3 font-medium text-background hover:bg-foreground/90"
              >
                <Pencil className="size-4" strokeWidth={1.5} />
                {t('continueDraft')}
              </Button>
            )}
            <Button
              variant="outline"
              onClick={handleExport}
              disabled={recipients.length === 0}
              className={GHOST}
            >
              <Download className="size-4" strokeWidth={1.5} />
              {t('exportCsv')}
            </Button>
            {/* Mid-send broadcasts can't be deleted because orphaning
                in-flight Meta messages would leave the funnel
                inconsistent. */}
            <Button
              variant="outline"
              disabled={broadcast.status === 'sending'}
              onClick={() => setConfirmDelete(true)}
              title={
                broadcast.status === 'sending'
                  ? t('cannotDeleteSending')
                  : t('deleteHover')
              }
              className="h-9 gap-2 rounded-[8px] border border-destructive/30 bg-transparent px-3 font-normal text-destructive hover:bg-destructive/10 hover:text-destructive disabled:opacity-40 dark:border-destructive/30 dark:hover:bg-destructive/10"
            >
              <Trash2 className="size-4" strokeWidth={1.5} />
              {t('delete')}
            </Button>
          </div>
        </div>
        <div className="h-4 border-b border-border" />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* Stat strip: hairlines come from the 1px gaps over bg-border. */}
        <div className="grid grid-cols-2 gap-px border-b border-border bg-border md:grid-cols-3 xl:grid-cols-6">
          {stats.map((s) => (
            <div
              key={s.key}
              className="min-w-0 bg-card px-4 py-3.5 sm:px-6 md:py-4 lg:px-8 xl:py-[18px] dark:bg-background"
            >
              <p className="flex items-center gap-1.5 truncate text-[13px] text-muted-foreground">
                {s.key === 'failed' && s.value > 0 && (
                  <span className="size-1.5 shrink-0 rounded-full bg-destructive" />
                )}
                {s.label}
              </p>
              <p className="mt-1 text-[20px] leading-[30px] font-medium tracking-[-0.01em] text-foreground tabular-nums md:text-2xl md:leading-[30px]">
                {s.value.toLocaleString()}
              </p>
              <p className="text-xs text-muted-foreground">
                {/* "100% of total" under the total itself says nothing. */}
                {s.key === 'total' ? '\u00a0' : t('ofTotal', { percent: pctOf(s.value, total) })}
              </p>
            </div>
          ))}
        </div>

        {/* Funnel */}
        <div className={cn('border-b border-border py-4 sm:py-5 lg:py-6', GUTTER)}>
          <h2 className="mb-2.5 text-[13px] font-medium text-muted-foreground">
            {t('funnel')}
          </h2>
          {funnelSteps.map((step, i) => (
            <div
              key={step.key}
              className="mb-3 grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-3 text-[13px] md:grid-cols-[90px_minmax(0,1fr)_110px]"
            >
              <span className="truncate text-foreground">{step.label}</span>
              <span className="block h-[22px] overflow-hidden rounded-[6px] bg-muted">
                <span
                  className={cn(
                    'block h-full rounded-[6px] bg-current transition-[width] duration-500 motion-reduce:transition-none',
                    i === 0
                      ? 'text-primary'
                      : 'text-muted-foreground opacity-55',
                  )}
                  style={{
                    width: `${total > 0 ? Math.min(100, (step.value / total) * 100) : 0}%`,
                  }}
                />
              </span>
              <span
                className={cn(
                  MONO,
                  'text-right text-xs whitespace-nowrap text-muted-foreground md:text-[13px]',
                )}
              >
                {step.value.toLocaleString()} · {pctOf(step.value, total)}%
              </span>
            </div>
          ))}
          <p className="mt-1.5 text-xs leading-[18px] text-muted-foreground">
            {t('funnelHint', { total: total.toLocaleString() })}
          </p>
        </div>

        <div className={cn('pt-4 pb-8 sm:pt-5 sm:pb-10 lg:pt-6', GUTTER)}>
          {/* Resume / retry (issue #472). Only rendered when there is
              actually something outstanding. */}
          {!deliveryInFlight && (pendingCount > 0 || retryableCount > 0) && (
            <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[12px] border border-status-warning/35 px-4 py-3.5">
              <TriangleAlert
                className="size-4 shrink-0 text-status-warning"
                strokeWidth={1.5}
              />
              <div className="min-w-[220px] flex-1 text-sm">
                <p className="font-medium text-foreground">
                  {isStalled ? t('resumeStalledTitle') : t('resumeTitle')}
                </p>
                <p className="text-[13px] text-muted-foreground">
                  {isStalled
                    ? t('resumeStalledHint', { count: pendingCount })
                    : t('resumeHint', { count: retryableCount })}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {pendingCount > 0 && (
                  <Button
                    variant="outline"
                    onClick={() => handleResume('pending')}
                    disabled={resumingScope !== null}
                    className={GHOST}
                  >
                    {resumingScope === 'pending' ? (
                      <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
                    ) : (
                      <PlayCircle className="size-4" strokeWidth={1.5} />
                    )}
                    {t('resumePending', { count: pendingCount })}
                  </Button>
                )}
                {retryableCount > 0 && (
                  <Button
                    variant="outline"
                    onClick={() => handleResume('failed')}
                    disabled={resumingScope !== null}
                    className={GHOST}
                  >
                    {resumingScope === 'failed' ? (
                      <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
                    ) : (
                      <RotateCcw className="size-4" strokeWidth={1.5} />
                    )}
                    {t('retryFailed', { count: retryableCount })}
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* Recipients */}
          <div className="mb-3 flex flex-wrap items-center gap-2.5">
            <h2 className="mr-auto text-sm font-medium text-foreground">
              {statusFilter !== 'all'
                ? t('recipientsHeader', {
                    filtered: filteredRecipients.length,
                    total: recipients.length,
                  })
                : t('recipientsHeaderAll', { total: recipients.length })}
            </h2>
            {/* Seven options, so this stays a menu rather than a
                segmented control. */}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="outline"
                    aria-label={t('filterLabel')}
                    className={GHOST}
                  />
                }
              >
                {statusFilter === 'all'
                  ? t('allStatuses')
                  : tStatus(getRecipientStatus(statusFilter).label)}
                <ChevronDown className="size-4" strokeWidth={1.5} />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-auto min-w-[180px] rounded-[10px] border border-border bg-card p-1"
              >
                <DropdownMenuItem
                  onClick={() => setStatusFilter('all')}
                  className={cn(
                    'h-[34px] rounded-[6px] px-2.5 text-sm',
                    statusFilter === 'all'
                      ? 'bg-muted text-foreground'
                      : 'text-muted-foreground',
                  )}
                >
                  {t('allStatuses')}
                </DropdownMenuItem>
                {RECIPIENT_STATUSES.map((s) => (
                  <DropdownMenuItem
                    key={s}
                    onClick={() => setStatusFilter(s)}
                    className={cn(
                      'h-[34px] gap-2 rounded-[6px] px-2.5 text-sm',
                      statusFilter === s
                        ? 'bg-muted text-foreground'
                        : 'text-muted-foreground',
                    )}
                  >
                    <span
                      className={cn(
                        'size-1.5 shrink-0 rounded-full',
                        RECIPIENT_DOT[s],
                      )}
                    />
                    {tStatus(getRecipientStatus(s).label)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {filteredRecipients.length === 0 ? (
            <div className={EMPTY}>
              <p
                className={cn(
                  'font-medium text-foreground',
                  recipients.length > 0 && 'mb-1',
                )}
              >
                {recipients.length === 0
                  ? t('noRecipients')
                  : t('noRecipientsFilter')}
              </p>
              {recipients.length > 0 && <p>{t('pickAnotherStatus')}</p>}
            </div>
          ) : (
            <div className="overflow-hidden rounded-[12px] border border-border">
              <div
                className={cn(
                  GRID,
                  'hidden h-10 bg-card-2 text-xs text-muted-foreground md:grid',
                )}
              >
                <span>{t('table.contact')}</span>
                <span className="hidden xl:block">{t('table.phone')}</span>
                <span>{t('table.status')}</span>
                <span className="hidden xl:block">{t('table.sent')}</span>
                <span className="hidden xl:block">{t('table.delivered')}</span>
                <span className="hidden xl:block">{t('table.read')}</span>
                <span>{t('table.error')}</span>
              </div>
              {filteredRecipients.map((recipient) => {
                const rStatus = getRecipientStatus(recipient.status);
                const name = recipient.contact?.name ?? t('unknownContact');
                return (
                  <div
                    key={recipient.id}
                    className={cn(
                      GRID,
                      // The (hidden on phone) header is the first child, so
                      // the first row is child 2: no top rule on phone.
                      'min-h-[60px] border-t border-border py-2.5 text-sm max-md:[&:nth-child(2)]:border-t-0',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-xs text-muted-foreground uppercase">
                        {name.trim().charAt(0) || '?'}
                      </span>
                      <p className="truncate font-medium text-foreground">
                        {name}
                      </p>
                    </div>
                    <span className={cn(CELL, MONO, 'hidden xl:block')}>
                      {recipient.contact?.phone ?? '—'}
                    </span>
                    <span>
                      <StatusChip
                        dot={RECIPIENT_DOT[rStatus.label] ?? 'bg-muted-foreground'}
                      >
                        {tStatus(rStatus.label)}
                      </StatusChip>
                    </span>
                    <span
                      className={cn(CELL, MONO, 'hidden xl:block')}
                      title={fullStamp(recipient.sent_at)}
                    >
                      {shortStamp(recipient.sent_at)}
                    </span>
                    <span
                      className={cn(CELL, MONO, 'hidden xl:block')}
                      title={fullStamp(recipient.delivered_at)}
                    >
                      {shortStamp(recipient.delivered_at)}
                    </span>
                    <span
                      className={cn(CELL, MONO, 'hidden xl:block')}
                      title={fullStamp(recipient.read_at)}
                    >
                      {shortStamp(recipient.read_at)}
                    </span>
                    <span
                      className={cn(
                        CELL,
                        'hidden md:block',
                        recipient.error_message && 'text-destructive',
                      )}
                      title={recipient.error_message ?? undefined}
                    >
                      {recipient.error_message ?? '—'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Delete confirm */}
      <AlertDialog
        open={confirmDelete}
        onOpenChange={(open) => {
          if (!deleting) setConfirmDelete(open);
        }}
      >
        <AlertDialogContent className="gap-0 rounded-[14px] border border-border bg-card p-6 ring-0 data-[size=default]:max-w-[calc(100%-2rem)] data-[size=default]:sm:max-w-[440px]">
          <AlertDialogHeader className="gap-1.5">
            <AlertDialogTitle className="text-base font-medium text-foreground">
              {t('deletePrompt')}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-muted-foreground">
              {t('deleteDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="m-0 mt-5 flex-row justify-end gap-2 rounded-none border-0 bg-transparent p-0">
            <AlertDialogCancel disabled={deleting} className={GHOST}>
              {t('cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleting}
              variant="destructive"
              className="h-9 rounded-[8px] px-3 font-medium"
            >
              {deleting ? t('deleting') : t('delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
