"use client";

import { useMemo } from "react";
import type { Deal, PipelineStage } from "@/types";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useAuth } from "@/hooks/use-auth";
import { formatCurrency } from "@/lib/currency";
import { useTranslations } from "next-intl";

interface PipelineAnalyticsProps {
  stages: PipelineStage[];
  deals: Deal[];
}

export function sortStages(stages: PipelineStage[]) {
  return [...stages].sort((a, b) => a.position - b.position);
}

/**
 * Weighted pipeline value: value × per-stage probability.
 * First stage ≈ 10%, stages interpolate up to 90% before the final stage,
 * final stage (Won) = 100%. Lost deals excluded.
 */
export function computeStageProbability(
  stage: PipelineStage,
  sortedStages: PipelineStage[],
): number {
  const n = sortedStages.length;
  if (n <= 1) return 1;
  const index = sortedStages.findIndex((s) => s.id === stage.id);
  if (index < 0) return 0;
  if (index === n - 1) return 1;
  const slots = n - 1;
  if (slots <= 1) return 0.1;
  const t = index / (slots - 1);
  return 0.1 + t * (0.9 - 0.1);
}

export function computePipelineStats(
  deals: Deal[],
  sortedStages: PipelineStage[],
) {
  const active = deals.filter((d) => d.status !== "lost");
  const openDeals = active.filter((d) => d.status !== "won");

  const totalCount = active.length;
  const totalValue = active.reduce((sum, d) => sum + Number(d.value || 0), 0);
  const avgValue = totalCount > 0 ? totalValue / totalCount : 0;

  const stageById = new Map(sortedStages.map((s) => [s.id, s]));
  const weightedValue = openDeals.reduce((sum, d) => {
    const stage = stageById.get(d.stage_id);
    if (!stage) return sum;
    const prob = computeStageProbability(stage, sortedStages);
    return sum + Number(d.value || 0) * prob;
  }, 0);

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const thisMonth = (d: Deal) => {
    const ts = d.updated_at ?? d.created_at;
    return ts ? new Date(ts) >= monthStart : false;
  };
  const wonDeals = deals.filter((d) => d.status === "won" && thisMonth(d));
  const lostDeals = deals.filter((d) => d.status === "lost" && thisMonth(d));
  const sum = (list: Deal[]) =>
    list.reduce((s, d) => s + Number(d.value || 0), 0);
  const wonThisMonth = wonDeals.length;
  const lostThisMonth = lostDeals.length;
  const closed = wonThisMonth + lostThisMonth;

  return {
    totalCount,
    openCount: openDeals.length,
    totalValue,
    avgValue,
    weightedValue,
    openValue: sum(openDeals),
    wonThisMonth,
    lostThisMonth,
    wonValue: sum(wonDeals),
    lostValue: sum(lostDeals),
    winRate: closed > 0 ? wonThisMonth / closed : null,
  };
}

export function PipelineAnalytics({ stages, deals }: PipelineAnalyticsProps) {
  const t = useTranslations("Pipelines.analytics");
  const { defaultCurrency } = useAuth();

  const stats = useMemo(
    () => computePipelineStats(deals, sortStages(stages)),
    [deals, stages],
  );

  const money = (n: number) => formatCurrency(n, defaultCurrency);
  const metrics: { key: string; value: string; meta?: string }[] = [
    {
      key: "openValue",
      value: money(stats.openValue),
      meta: t("dealsCount", { count: stats.openCount }),
    },
    { key: "avgDealSize", value: money(stats.avgValue) },
    {
      key: "wonThisMonth",
      value: money(stats.wonValue),
      meta: t("dealsCount", { count: stats.wonThisMonth }),
    },
    {
      key: "lostThisMonth",
      value: money(stats.lostValue),
      meta: t("dealsCount", { count: stats.lostThisMonth }),
    },
    {
      key: "winRate",
      value: stats.winRate === null ? "–" : `${Math.round(stats.winRate * 100)}%`,
    },
  ];

  return (
    <TooltipProvider>
      <div className="grid shrink-0 grid-cols-2 gap-px border-y border-border bg-border sm:grid-cols-3 xl:grid-cols-5">
        {metrics.map((m, i) => (
          <div
            key={m.key}
            className={`min-w-0 bg-card px-4 py-3.5 sm:px-6 lg:px-8 dark:bg-background ${
              i === metrics.length - 1 ? "col-span-2 xl:col-span-1" : ""
            }`}
          >
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label={t("howCalculated", { label: t(m.key) })}
                    className="block max-w-full truncate text-left text-xs text-muted-foreground decoration-muted-foreground/40 decoration-dotted underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none"
                  />
                }
              >
                {t(m.key)}
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-64 text-left">
                {t(`${m.key}Tooltip`)}
              </TooltipContent>
            </Tooltip>
            <p className="mt-1 flex min-w-0 items-baseline gap-1.5 truncate text-xl leading-7 font-medium text-foreground tabular-nums">
              {m.value}
              {m.meta && (
                <span className="truncate text-[13px] font-normal text-muted-foreground">
                  {m.meta}
                </span>
              )}
            </p>
          </div>
        ))}
      </div>
    </TooltipProvider>
  );
}
