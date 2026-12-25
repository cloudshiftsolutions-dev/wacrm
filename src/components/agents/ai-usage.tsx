'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';
import { Skeleton } from '@/components/dashboard/skeleton';
import { formatCompactNumber } from '@/lib/currency';
import { cn } from '@/lib/utils';
import { parseISO } from 'date-fns';
interface UsageResponse {
  window_days: number;
  truncated: boolean;
  totals: {
    calls: number;
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    cost_inr: number;
  };
  pricing: {
    usd_to_inr: number;
    buffer: number;
    model: string | null;
    inr_per_mtok: { in: number; out: number };
  };
  by_mode: {
    auto_reply: { calls: number; tokens: number; cost_inr: number };
    draft: { calls: number; tokens: number; cost_inr: number };
  };
  by_model: {
    model: string;
    provider: string;
    calls: number;
    tokens: number;
    cost_inr: number;
  }[];
  daily: { date: string; tokens: number; calls: number }[];
}

const WINDOWS = [7, 30, 90] as const;

/**
 * Token-spend dashboard for the account's BYO key. Admin-only (spend is
 * billing-class), mirroring the `ai_usage_log` SELECT policy and the
 * `GET /api/ai/usage` route. Renders nothing for non-admins.
 */
export function AiUsageCard() {
  const t = useTranslations('Agents.usage');
  const locale = useLocale();
  const { accountId, accountRole, profileLoading } = useAuth();
  const canView = accountRole ? canEditSettings(accountRole) : false;

  const [days, setDays] = useState<number>(30);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<UsageResponse | null>(null);
  const loadedRef = useRef<string | null>(null);

  const fetchUsage = useCallback(async (windowDays: number) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        days: String(windowDays),
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      const res = await fetch(`/api/ai/usage?${params}`, {
        cache: 'no-store',
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(json?.error ?? t('loadFailed'));
        setData(null);
        return;
      }
      setData(json as UsageResponse);
    } catch {
      toast.error(t('loadFailed'));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!canView || !accountId) return;
    // Refetch on account switch or window change.
    const key = `${accountId}:${days}`;
    if (loadedRef.current === key) return;
    loadedRef.current = key;
    void fetchUsage(days);
  }, [canView, accountId, days, fetchUsage]);

  if (profileLoading || !canView) return null;

  const nf = new Intl.NumberFormat(locale);
  const inr = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const hasSpend = (data?.totals.total_tokens ?? 0) > 0;
  const daily = data?.daily ?? [];
  const peak = Math.max(1, ...daily.map((d) => d.tokens));
  const dayLabel = (iso: string) =>
    parseISO(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  // Up to five evenly spaced date ticks under the chart.
  const tickCount = Math.min(5, daily.length);
  const ticks = Array.from({ length: tickCount }, (_, i) =>
    tickCount === 1 ? 0 : Math.round((i * (daily.length - 1)) / (tickCount - 1)),
  );
  const topModelTokens = Math.max(1, ...(data?.by_model.map((m) => m.tokens) ?? []));

  const windowPicker = (
    <div className="inline-flex shrink-0 rounded-[8px] bg-muted p-0.5">
      {WINDOWS.map((w) => (
        <button
          key={w}
          type="button"
          onClick={() => setDays(w)}
          aria-pressed={days === w}
          className={cn(
            'h-7 rounded-[6px] px-2.5 text-xs whitespace-nowrap transition-colors',
            days === w
              ? 'bg-card text-foreground shadow-[0_0_0_1px_var(--border)]'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {t('windowShort', { days: w })}
        </button>
      ))}
    </div>
  );

  if (loading || !data) {
    return (
      <div className="px-4 py-6 sm:px-6 lg:px-8">
        <Skeleton className="h-[96px] w-full rounded-[12px]" />
        <Skeleton className="mt-6 h-[260px] w-full rounded-[12px]" />
      </div>
    );
  }

  if (!hasSpend) {
    return (
      <div className="max-w-[1104px] px-4 pt-6 pb-10 sm:px-6 lg:px-8">
        <div className="mb-4 flex justify-end">{windowPicker}</div>
        <div className="rounded-[12px] border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
          <p className="mb-1 font-medium text-foreground">
            {t('emptyTitle', { days: data.window_days })}
          </p>
          <p>{t('emptyHint')}</p>
        </div>
      </div>
    );
  }

  const avg = data.totals.calls > 0 ? Math.round(data.totals.total_tokens / data.totals.calls) : 0;
  const cells: [string, string, string][] = [
    [t('cost'), inr.format(data.totals.cost_inr), t('costHint')],
    [t('totalTokens'), nf.format(data.totals.total_tokens), t('window', { days: data.window_days })],
    [t('llmCalls'), nf.format(data.totals.calls), t('avgTokens', { count: nf.format(avg) })],
    [
      t('autoReply'),
      nf.format(data.by_mode.auto_reply.tokens),
      `${t('callsCount', { count: data.by_mode.auto_reply.calls })} · ${inr.format(data.by_mode.auto_reply.cost_inr)}`,
    ],
    [
      t('drafts'),
      nf.format(data.by_mode.draft.tokens),
      `${t('callsCount', { count: data.by_mode.draft.calls })} · ${inr.format(data.by_mode.draft.cost_inr)}`,
    ],
  ];

  return (
    <div className="pb-10">
      <div className="grid grid-cols-2 border-b border-border md:grid-cols-5">
        {cells.map(([label, value, sub], i) => (
          <div
            key={label}
            className={cn(
              'min-w-0 px-4 py-[18px] sm:px-6 lg:px-8',
              i % 2 === 1 && 'border-l border-border',
              i >= 2 && 'border-t border-border md:border-t-0',
              i > 0 && i % 2 === 0 && 'md:border-l',
            )}
          >
            <p className="truncate text-[13px] text-muted-foreground">{label}</p>
            <p className="mt-1 truncate text-[22px] leading-8 font-medium tracking-[-0.01em] text-foreground tabular-nums md:text-[26px]">
              {value}
            </p>
            <p className="truncate text-xs text-muted-foreground">{sub}</p>
          </div>
        ))}
      </div>

      <div className="grid xl:grid-cols-[minmax(0,1.7fr)_minmax(280px,1fr)]">
        <section className="min-w-0 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] leading-[22px] font-medium text-foreground">
                {t('tokensPerDay')}
              </h2>
              <p className="mt-0.5 text-[13px] text-muted-foreground">{t('lastBarToday')}</p>
            </div>
            {windowPicker}
          </div>
          <div
            role="img"
            aria-label={t('tokensPerDay')}
            className="flex h-[150px] items-end gap-[2px] border-b border-border bg-[repeating-linear-gradient(to_top,transparent_0_49px,var(--border)_49px_50px)] md:h-[200px] md:gap-[3px]"
          >
            {daily.map((d, i) => (
              <span
                key={d.date}
                title={`${dayLabel(d.date)} · ${nf.format(d.tokens)} ${t('tokens').toLowerCase()}`}
                style={{ height: `${Math.max(d.tokens > 0 ? 2 : 0, (d.tokens / peak) * 95)}%` }}
                className={cn(
                  'min-w-[2px] flex-1 rounded-t-[3px] transition-opacity',
                  i === daily.length - 1
                    ? 'bg-current text-primary'
                    : 'bg-muted-foreground/45 hover:bg-muted-foreground/80',
                )}
              />
            ))}
          </div>
          <div className="mt-2 flex justify-between font-mono text-[11px] leading-none text-muted-foreground">
            {ticks.map((idx) => (
              <span key={idx}>{dayLabel(daily[idx].date)}</span>
            ))}
          </div>
        </section>

        <section className="min-w-0 border-t border-border px-4 py-6 sm:px-6 lg:px-8 xl:border-t-0 xl:border-l">
          <h2 className="text-[15px] leading-[22px] font-medium text-foreground">{t('byModel')}</h2>
          <p className="mt-0.5 mb-5 text-[13px] text-muted-foreground">{t('byModelDesc')}</p>
          {data.by_model.map((m, i) => (
            <div key={`${m.provider}:${m.model}`} className="mb-4">
              <div className="mb-1.5 flex justify-between gap-3 text-[13px]">
                <span className="min-w-0 truncate font-mono text-foreground">{m.model}</span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {t('modelCalls', { tokens: formatCompactNumber(m.tokens), count: m.calls })} ·{' '}
                  {inr.format(m.cost_inr)}
                </span>
              </div>
              <div className="h-1 rounded-full bg-muted">
                <div
                  className={cn(
                    'h-full rounded-full',
                    i === 0 ? 'bg-current text-primary' : 'bg-muted-foreground',
                  )}
                  style={{ width: `${Math.max(2, (m.tokens / topModelTokens) * 100)}%` }}
                />
              </div>
            </div>
          ))}
          <p className="mt-5 text-[13px] text-muted-foreground">
            {t('pricedAt', {
              in: inr.format(data.pricing.inr_per_mtok.in),
              out: inr.format(data.pricing.inr_per_mtok.out),
              rate: data.pricing.usd_to_inr,
              buffer: Math.round(data.pricing.buffer * 100),
            })}
          </p>
          <p className="mt-2 text-[13px] text-muted-foreground">{t('countsOnly')}</p>
          {data.truncated ? (
            <p className="mt-2 text-xs text-muted-foreground">{t('partialWindow')}</p>
          ) : null}
        </section>
      </div>
    </div>
  );
}
