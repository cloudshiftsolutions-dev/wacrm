"use client";

import type { Deal, PipelineStage } from "@/types";
import { Calendar, MessageSquare } from "lucide-react";
import { formatCurrency } from "@/lib/currency";
import { cn } from "@/lib/utils";
import { useLocale, useTranslations } from "next-intl";

interface DealCardProps {
  deal: Deal;
  stage: PipelineStage | null;
  /** 0–1 chance of winning, from the deal's stage. */
  probability?: number;
  onEdit: (deal: Deal) => void;
  isOverlay?: boolean;
}

function formatDate(dateStr: string, locale: string) {
  return new Date(dateStr).toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
  });
}

function initials(name?: string, fallback?: string) {
  const source = (name || fallback || "?").trim();
  if (!source) return "?";
  const parts = source.split(/\s+/).filter(Boolean);
  const letters =
    parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : source[0];
  return letters.toUpperCase();
}

export function DealCard({
  deal,
  probability,
  onEdit,
  isOverlay,
}: DealCardProps) {
  const t = useTranslations("Pipelines.card");
  const locale = useLocale();
  const contactLabel =
    deal.contact?.name || deal.contact?.phone || t("noContact");
  const assigneeLabel = deal.assignee?.full_name || null;

  const pct =
    deal.status === "won"
      ? 100
      : deal.status === "lost"
        ? 0
        : Math.round((probability ?? 0) * 100);
  const isOpen = !deal.status || deal.status === "open";
  const overdue =
    isOpen &&
    !!deal.expected_close_date &&
    new Date(deal.expected_close_date) < new Date(new Date().toDateString());

  return (
    <button
      type="button"
      onClick={(e) => {
        // `onClick` still fires after a non-drag tap because the PointerSensor
        // requires 5px movement before it counts as a drag.
        if (isOverlay) return;
        e.stopPropagation();
        onEdit(deal);
      }}
      className={cn(
        "group w-full cursor-pointer rounded-[10px] border border-black/[0.07] bg-card p-3 text-left shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-colors dark:border-border dark:shadow-none",
        isOverlay
          ? "-rotate-1 border-foreground/15 shadow-xl shadow-black/30"
          : "hover:border-foreground/15 hover:bg-card-2",
        deal.status === "lost" && "opacity-60",
      )}
    >
      <div className="flex items-start gap-2">
        <h4 className="min-w-0 flex-1 text-sm leading-5 font-medium break-words text-foreground">
          {deal.title}
        </h4>
        {deal.status === "won" && (
          <span className="shrink-0 rounded border border-border px-1.5 text-[11px] leading-[18px] text-primary">
            {t("won")}
          </span>
        )}
        {deal.status === "lost" && (
          <span className="shrink-0 rounded border border-border px-1.5 text-[11px] leading-[18px] text-muted-foreground">
            {t("lost")}
          </span>
        )}
      </div>
      <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
        {contactLabel}
      </p>

      <div className="mt-3 flex items-baseline justify-between gap-2">
        <span className="text-base font-medium text-foreground tabular-nums">
          {formatCurrency(deal.value, deal.currency)}
        </span>
        {deal.status !== "lost" && (
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {pct}%
          </span>
        )}
      </div>
      {deal.status !== "lost" && (
        <div className="mt-1.5 h-[3px] overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              "h-full rounded-full",
              deal.status === "won" ? "bg-primary" : "bg-muted-foreground/60",
            )}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}

      {(assigneeLabel || deal.expected_close_date || deal.contact) && (
        <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
          {assigneeLabel && (
            <span
              title={assigneeLabel}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-[9px] font-medium text-muted-foreground"
            >
              {initials(assigneeLabel)}
            </span>
          )}
          {deal.expected_close_date && (
            <span
              className={cn(
                "flex items-center gap-1 tabular-nums",
                overdue && "text-status-warning",
              )}
            >
              <Calendar className="h-3 w-3" />
              {formatDate(deal.expected_close_date, locale)}
            </span>
          )}
          {deal.contact && (
            <span className="ml-auto flex items-center gap-1">
              <MessageSquare className="h-3.5 w-3.5" />
              {initials(deal.contact.name, deal.contact.phone)}
            </span>
          )}
        </div>
      )}
    </button>
  );
}
