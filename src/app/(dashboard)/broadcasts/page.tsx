'use client';

import { useEffect, useState, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Broadcast } from '@/types';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { BarChart3, Loader2, MoreHorizontal, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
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
import { useCan } from '@/hooks/use-can';
import { GatedButton } from '@/components/ui/gated-button';
import { getBroadcastStatus } from '@/lib/broadcast-status';
import {
  settingsGhostButtonClass,
  settingsPrimaryButtonClass,
} from '@/components/settings/settings-layout';
import { cn } from '@/lib/utils';
import { useTranslations } from 'next-intl';

/**
 * Poll cadence while any broadcast is sending. Kept modest so we don't
 * beat on Supabase — the aggregate trigger in migration 003 keeps
 * counts consistent; we just need to surface the freshest snapshot.
 */
const POLL_INTERVAL_MS = 5_000;

function percent(numerator: number, denominator: number): number {
  if (!denominator) return 0;
  return Math.round((numerator / denominator) * 100);
}

/** Tabs are a client-side filter over the loaded list. */
const TABS = ['all', 'sent', 'sending', 'draft', 'failed'] as const;
type TabKey = (typeof TABS)[number];

/** 6px dot colour per broadcast status (label key from broadcast-status). */
const STATUS_DOT: Record<string, string> = {
  sent: 'bg-status-good',
  sending: 'bg-current text-primary',
  draft: 'bg-muted-foreground',
  failed: 'bg-destructive',
  scheduled: 'bg-status-warning',
};

const ROOT = 'flex min-h-0 flex-1 flex-col bg-card dark:bg-background';
const GUTTER = 'px-4 sm:px-6 lg:px-8';
/* Columns: name / template / recipients / delivered / read / status /
 * date / menu. Phone keeps name + status + menu; tablet adds delivered. */
const GRID =
  'grid items-center gap-4 px-4 grid-cols-[minmax(0,1fr)_auto_36px] md:grid-cols-[minmax(0,1fr)_120px_110px_36px] lg:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_90px_130px_70px_110px_90px_36px]';
const CELL = 'truncate text-[13px] text-muted-foreground';
const MONO = 'font-mono tabular-nums';
const EMPTY =
  'rounded-[12px] border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground';

export default function BroadcastsPage() {
  const router = useRouter();
  const t = useTranslations('Broadcasts.page');
  const tStatus = useTranslations('Broadcasts.status');
  const tGate = useTranslations('GatedButton');
  const canCreate = useCan('send-messages');
  const [broadcasts, setBroadcasts] = useState<Broadcast[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>('all');
  const [draftToDelete, setDraftToDelete] = useState<Broadcast | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function deleteDraft() {
    if (!draftToDelete) return;
    setDeleting(true);
    // Guarded on status: if the draft was sent from another tab in the
    // meantime, this must not delete a live broadcast.
    const { data, error: delErr } = await createClient()
      .from('broadcasts')
      .delete()
      .eq('id', draftToDelete.id)
      .eq('status', 'draft')
      .select('id');
    setDeleting(false);
    if (delErr || !data?.length) {
      toast.error(t('draftDeleteFailed'));
    } else {
      toast.success(t('draftDeleted'));
    }
    setDraftToDelete(null);
    fetchBroadcasts();
  }

  // Used to kick off polling only while something is actively sending.
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  async function fetchBroadcasts() {
    try {
      const supabase = createClient();
      const { data, error: fetchError } = await supabase
        .from('broadcasts')
        .select('*')
        .order('created_at', { ascending: false });

      if (fetchError) throw fetchError;
      setBroadcasts(data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorLoad'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchBroadcasts();
  }, []);

  const anySending = useMemo(
    () => broadcasts.some((b) => b.status === 'sending'),
    [broadcasts],
  );

  useEffect(() => {
    function startPolling() {
      if (pollTimer.current) return;
      pollTimer.current = setInterval(fetchBroadcasts, POLL_INTERVAL_MS);
    }
    function stopPolling() {
      if (!pollTimer.current) return;
      clearInterval(pollTimer.current);
      pollTimer.current = null;
    }

    // Pause polling while the tab is hidden — keeps Supabase cold when
    // the user is away, and ensures a fresh fetch the moment they
    // refocus so they don't see stale data on return.
    function handleVisibilityChange() {
      if (!anySending) return;
      if (document.visibilityState === 'hidden') {
        stopPolling();
      } else {
        fetchBroadcasts();
        startPolling();
      }
    }

    if (anySending && document.visibilityState === 'visible') {
      startPolling();
    } else {
      stopPolling();
    }
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      stopPolling();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [anySending]);

  const counts = useMemo(() => {
    const c: Record<TabKey, number> = {
      all: broadcasts.length,
      sent: 0,
      sending: 0,
      draft: 0,
      failed: 0,
    };
    for (const b of broadcasts) {
      // "scheduled" rows have no tab of their own; they show under All.
      if (b.status !== 'scheduled' && b.status in c) c[b.status] += 1;
    }
    return c;
  }, [broadcasts]);

  const visible = useMemo(
    () =>
      tab === 'all' ? broadcasts : broadcasts.filter((b) => b.status === tab),
    [broadcasts, tab],
  );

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

  if (error) {
    return (
      <div className={cn(ROOT, 'items-center justify-center gap-3 px-4')}>
        <p className="text-sm text-destructive">{error}</p>
        <Button
          variant="outline"
          onClick={() => window.location.reload()}
          className={settingsGhostButtonClass}
        >
          {t('retry')}
        </Button>
      </div>
    );
  }

  const newButton = (
    <GatedButton
      canAct={canCreate}
      gateReason={tGate('reasons.createBroadcasts')}
      onClick={() => router.push('/broadcasts/new')}
      className={cn(settingsPrimaryButtonClass, 'gap-2 font-medium')}
    >
      <Plus className="size-4" strokeWidth={1.5} />
      {t('newBroadcast')}
    </GatedButton>
  );

  return (
    <div className={ROOT}>
      {/* Top indeterminate progress bar: only visible while a broadcast
          is mid-send. Pure CSS animation so no extra deps. */}
      {anySending && (
        <div
          role="progressbar"
          aria-label={t('broadcastInProgress')}
          className="broadcast-indeterminate fixed inset-x-0 top-0 z-40 h-0.5 overflow-hidden bg-muted"
        >
          <div className="broadcast-indeterminate-bar h-0.5 bg-primary" />
          <style jsx>{`
            .broadcast-indeterminate-bar {
              width: 33%;
              transform: translateX(-100%);
              animation: broadcast-slide 1.6s cubic-bezier(0.4, 0, 0.2, 1)
                infinite;
            }
            @keyframes broadcast-slide {
              0% {
                transform: translateX(-100%);
              }
              100% {
                transform: translateX(400%);
              }
            }
          `}</style>
        </div>
      )}

      {/* Head */}
      <div className={cn('shrink-0 pt-4 sm:pt-5 lg:pt-6', GUTTER)}>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h1 className="text-[20px] leading-7 font-medium tracking-[-0.01em] text-foreground md:text-[22px]">
              {t('title')}
            </h1>
            <p className="mt-1 max-w-[640px] text-sm text-muted-foreground">
              {t('subtitle')}
            </p>
          </div>
          {newButton}
        </div>

        <div
          role="tablist"
          className="mt-2 flex h-[52px] gap-[22px] overflow-x-auto border-b border-border [scrollbar-width:none] md:mt-3 md:gap-7 [&::-webkit-scrollbar]:hidden"
        >
          {TABS.map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn(
                '-mb-px flex items-center gap-2 border-b-2 text-sm whitespace-nowrap transition-colors',
                tab === key
                  ? 'border-foreground text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {t(`tabs.${key}`)}
              <span className="font-mono text-[11px] leading-none text-muted-foreground tabular-nums">
                {counts[key]}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* List */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className={cn('pt-4 pb-8 sm:pt-5 sm:pb-10 lg:pt-6', GUTTER)}>
          {broadcasts.length === 0 ? (
            <div className={EMPTY}>
              <p className="mb-1 font-medium text-foreground">
                {t('noBroadcastsYet')}
              </p>
              <p>{t('createFirst')}</p>
              <div className="mt-4 flex justify-center">{newButton}</div>
            </div>
          ) : visible.length === 0 ? (
            <div className={EMPTY}>
              <p className="mb-1 font-medium text-foreground">
                {t('emptyFilterTitle')}
              </p>
              <p>{t('emptyFilterHint')}</p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-[12px] border border-border">
              <div
                className={cn(
                  GRID,
                  'hidden h-10 bg-card-2 text-xs text-muted-foreground md:grid',
                )}
              >
                <span>{t('table.name')}</span>
                <span className="hidden lg:block">{t('table.template')}</span>
                <span className="hidden lg:block">{t('table.recipients')}</span>
                <span>{t('table.delivered')}</span>
                <span className="hidden lg:block">{t('table.read')}</span>
                <span>{t('table.status')}</span>
                <span className="hidden lg:block">{t('table.date')}</span>
                <span />
              </div>

              {visible.map((broadcast) => {
                const status = getBroadcastStatus(broadcast.status);
                const live = broadcast.status === 'sending';
                const total = broadcast.total_recipients;
                const deliveredPct = percent(broadcast.delivered_count, total);
                const readPct = percent(broadcast.read_count, total);
                const isDraft = broadcast.status === 'draft';
                // A draft has no results to show: it reopens in the wizard.
                const open = () =>
                  router.push(
                    isDraft
                      ? `/broadcasts/new?draft=${broadcast.id}`
                      : `/broadcasts/${broadcast.id}`,
                  );
                return (
                  <div
                    key={broadcast.id}
                    role="button"
                    tabIndex={0}
                    onClick={open}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        open();
                      }
                    }}
                    className={cn(
                      GRID,
                      // The (hidden on phone) header is the first child, so
                      // the first row is child 2: no top rule on phone.
                      'min-h-[60px] cursor-pointer border-t border-border py-2.5 text-sm outline-none hover:bg-card-2 focus-visible:bg-card-2 max-md:[&:nth-child(2)]:border-t-0',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-muted text-muted-foreground">
                        <Send className="size-4" strokeWidth={1.5} />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-medium text-foreground">
                          {broadcast.name}
                        </p>
                        <p className="truncate text-[13px] text-muted-foreground">
                          {live
                            ? t('broadcastInProgress')
                            : broadcast.status === 'draft'
                              ? t('notSentYet')
                              : t('recipientsCount', { count: total })}
                        </p>
                      </div>
                    </div>

                    <span className={cn(CELL, MONO, 'hidden lg:block')}>
                      {broadcast.template_name}
                    </span>
                    <span className={cn(CELL, MONO, 'hidden lg:block')}>
                      {total ? total.toLocaleString() : '—'}
                    </span>

                    <div className="hidden items-center gap-2 text-[13px] md:flex">
                      {total ? (
                        <>
                          <span className="block h-1 flex-1 overflow-hidden rounded-[2px] bg-muted">
                            <span
                              className={cn(
                                'block h-full rounded-[2px] bg-current',
                                live ? 'text-primary' : 'text-muted-foreground',
                              )}
                              style={{ width: `${deliveredPct}%` }}
                            />
                          </span>
                          <span className={cn(MONO, 'text-foreground')}>
                            {deliveredPct}%
                          </span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </div>

                    <span className={cn(CELL, MONO, 'hidden lg:block')}>
                      {total ? `${readPct}%` : '—'}
                    </span>

                    <span>
                      <span className="inline-flex h-6 items-center gap-1.5 rounded-[6px] border border-border px-2 text-xs whitespace-nowrap text-muted-foreground">
                        <span
                          className={cn(
                            'size-1.5 shrink-0 rounded-full',
                            STATUS_DOT[status.label] ?? 'bg-muted-foreground',
                            status.pulse && 'animate-pulse',
                          )}
                        />
                        {tStatus(status.label)}
                      </span>
                    </span>

                    <span className={cn(CELL, 'hidden lg:block')}>
                      {new Date(broadcast.created_at).toLocaleDateString()}
                    </span>

                    {/* Menu: clicks and keys must not reach the row. */}
                    <span
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                    >
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <button
                              type="button"
                              aria-label={t('openMenu')}
                              className="grid size-9 place-items-center rounded-[8px] text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 aria-expanded:bg-muted aria-expanded:text-foreground"
                            />
                          }
                        >
                          <MoreHorizontal className="size-4" strokeWidth={1.5} />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          className="w-auto min-w-[180px] rounded-[10px] border border-border bg-card p-1"
                        >
                          <DropdownMenuItem
                            onClick={open}
                            className="h-[34px] gap-2.5 rounded-[6px] px-2.5 text-sm text-foreground"
                          >
                            {isDraft ? (
                              <Pencil className="size-4" strokeWidth={1.5} />
                            ) : (
                              <BarChart3 className="size-4" strokeWidth={1.5} />
                            )}
                            {isDraft ? t('continueDraft') : t('viewResults')}
                          </DropdownMenuItem>
                          {isDraft && canCreate && (
                            <DropdownMenuItem
                              onClick={() => setDraftToDelete(broadcast)}
                              className="h-[34px] gap-2.5 rounded-[6px] px-2.5 text-sm text-destructive"
                            >
                              <Trash2 className="size-4" strokeWidth={1.5} />
                              {t('deleteDraft')}
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <AlertDialog
        open={!!draftToDelete}
        onOpenChange={(o) => !o && !deleting && setDraftToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('deleteDraftTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('deleteDraftBody', { name: draftToDelete?.name ?? '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={deleteDraft} disabled={deleting}>
              {t('deleteDraft')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
