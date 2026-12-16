"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, ChevronRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { format, formatDistance } from "date-fns";

import { useLocale, useTranslations } from "next-intl";
import { getDateLocale } from "@/i18n/date-locale";

import { cn } from "@/lib/utils";

/**
 * Run history viewer.
 *
 * Lists the 50 most recent runs for a flow, newest first. Each row
 * collapses to a one-liner (contact + status + time); expanding shows
 * the full `flow_run_events` timeline for that run — useful for
 * debugging "why didn't my flow advance?" by surfacing the engine's
 * own log.
 */

interface RunRow {
  id: string;
  status:
    | "active"
    | "completed"
    | "handed_off"
    | "timed_out"
    | "paused_by_agent"
    | "cancelled"
    | "failed";
  current_node_key: string | null;
  started_at: string;
  last_advanced_at: string;
  ended_at: string | null;
  end_reason: string | null;
  vars: Record<string, unknown>;
  reprompt_count: number;
  contact: { id: string; name: string | null; phone: string } | null;
}

interface EventRow {
  flow_run_id: string;
  event_type: string;
  node_key: string | null;
  payload: Record<string, unknown>;
  created_at: string;
}

type T = ReturnType<typeof useTranslations>;

const DOT_GREY = "bg-muted-foreground/60";

const STATUS_META: Record<RunRow["status"], { dot: string; label: string }> = {
  active: { dot: DOT_GREY, label: "statusActive" },
  completed: { dot: "bg-status-good", label: "statusCompleted" },
  handed_off: { dot: "bg-primary", label: "statusHandedOff" },
  timed_out: { dot: "bg-status-warning", label: "statusTimedOut" },
  paused_by_agent: { dot: DOT_GREY, label: "statusPaused" },
  cancelled: { dot: DOT_GREY, label: "statusCancelled" },
  failed: { dot: "bg-destructive", label: "statusFailed" },
};

/** Header summary chips, in mockup order; only non-zero ones render. */
const SUMMARY: Array<{ status: RunRow["status"]; key: string }> = [
  { status: "completed", key: "summaryCompleted" },
  { status: "handed_off", key: "summaryHandedOff" },
  { status: "timed_out", key: "summaryTimedOut" },
  { status: "active", key: "summaryActive" },
];

const CHIP =
  "inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-[6px] border border-border px-2 text-xs text-muted-foreground";

const ROOT = "flex min-h-0 flex-1 flex-col bg-card dark:bg-background";

export default function FlowRunsPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const t = useTranslations("Flows.logs");
  const tEdit = useTranslations("Flows.edit");

  const [flow, setFlow] = useState<{ id: string; name: string } | null>(null);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!params.id) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/flows/${params.id}/runs`);
        if (res.status === 404) {
          if (!cancelled) setNotFound(true);
          return;
        }
        if (!res.ok) throw new Error(`Failed: ${res.status}`);
        const json = (await res.json()) as {
          flow: { id: string; name: string };
          runs: RunRow[];
          events: EventRow[];
        };
        if (!cancelled) {
          setFlow(json.flow);
          setRuns(json.runs ?? []);
          setEvents(json.events ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          console.error(err);
          toast.error(t("loadError"));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [params.id]);

  function toggle(runId: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(runId)) next.delete(runId);
      else next.add(runId);
      return next;
    });
  }

  if (loading) {
    return (
      <div className={cn(ROOT, "items-center justify-center")}>
        <Loader2
          className="size-5 animate-spin text-muted-foreground"
          strokeWidth={1.5}
        />
      </div>
    );
  }
  if (notFound || !flow) {
    return (
      <div className={cn(ROOT, "items-center justify-center gap-3")}>
        <p className="text-sm text-muted-foreground">{tEdit("notFound")}</p>
        <button
          type="button"
          onClick={() => router.push("/flows")}
          className="inline-flex h-9 items-center rounded-[8px] border border-border px-3 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          {tEdit("backToFlows")}
        </button>
      </div>
    );
  }

  const summary = SUMMARY.map((s) => ({
    ...s,
    count: runs.filter((r) => r.status === s.status).length,
  })).filter((s) => s.count > 0);

  return (
    <div className={ROOT}>
      <div className="flex-none px-4 pt-4 sm:px-6 sm:pt-5 lg:px-8 lg:pt-6">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2.5 text-[20px] font-medium leading-7 tracking-[-0.01em] text-foreground md:text-[22px]">
              <button
                type="button"
                onClick={() => router.push(`/flows/${flow.id}`)}
                aria-label={t("back")}
                className="grid size-9 flex-none place-items-center rounded-[8px] text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <ArrowLeft className="size-4" strokeWidth={1.5} />
              </button>
              {t("title")}
            </h1>
            <p className="mt-1 max-w-[640px] text-sm text-muted-foreground">
              {t("subline", { name: flow.name })}
            </p>
          </div>
          {summary.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {summary.map((s) => (
                <span key={s.status} className={CHIP}>
                  <i
                    className={cn(
                      "size-1.5 flex-none rounded-full",
                      STATUS_META[s.status].dot,
                    )}
                  />
                  <span className="tabular-nums">
                    {t(s.key, { count: s.count })}
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="h-4 border-b border-border" />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="px-4 pb-8 pt-4 sm:px-6 sm:pb-10 sm:pt-5 lg:px-8 lg:pt-6">
          {runs.length === 0 ? (
            <div className="rounded-[12px] border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
              {t("emptyState")}
            </div>
          ) : (
            <div className="overflow-hidden rounded-[12px] border border-border">
              {runs.map((run) => (
                <RunItem
                  key={run.id}
                  run={run}
                  events={events.filter((e) => e.flow_run_id === run.id)}
                  expanded={expanded.has(run.id)}
                  onToggle={() => toggle(run.id)}
                  t={t}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function RunItem({
  run,
  events,
  expanded,
  onToggle,
  t,
}: {
  run: RunRow;
  events: EventRow[];
  expanded: boolean;
  onToggle: () => void;
  t: T;
}) {
  const meta = STATUS_META[run.status];
  const dateLocale = getDateLocale(useLocale());
  const name = run.contact?.name?.trim();
  const phone = run.contact?.phone || null;
  // Same fallback order as before: name, then phone, then "Unknown".
  const contactLabel = name || phone || t("unknownContact");
  const duration = run.ended_at
    ? formatDistance(new Date(run.ended_at), new Date(run.started_at), {
        locale: dateLocale,
        addSuffix: false,
      })
    : null;
  const when = [
    t("started", {
      time: format(new Date(run.started_at), "PP p", { locale: dateLocale }),
    }),
    duration ? t("ranFor", { duration }) : null,
    run.reprompt_count > 0 ? t("reprompts", { count: run.reprompt_count }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const at = run.current_node_key
    ? t("atNode", { node: run.current_node_key })
    : "";
  const vars = Object.entries(run.vars ?? {});
  const cell = "truncate text-[13px] text-muted-foreground";

  return (
    <div className="border-t border-border first:border-t-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto_24px] items-center gap-4 px-4 py-3 text-left hover:bg-card-2 md:grid-cols-[minmax(0,1.6fr)_120px_minmax(0,1fr)_minmax(0,1.4fr)_24px]"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-7 flex-none place-items-center rounded-full bg-muted text-xs text-muted-foreground">
            {contactLabel.trim().charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0">
            <b className="block truncate text-sm font-medium text-foreground">
              {contactLabel}
            </b>
            {phone && name && (
              <small className="block truncate font-mono text-[13px] tabular-nums text-muted-foreground">
                {phone}
              </small>
            )}
          </div>
        </div>
        <span>
          <span className={CHIP}>
            <i className={cn("size-1.5 flex-none rounded-full", meta.dot)} />
            {t(meta.label)}
          </span>
        </span>
        <span className={cn(cell, "hidden md:block")}>{at}</span>
        <span className={cn(cell, "hidden md:block")}>{when}</span>
        <ChevronRight
          className={cn(
            "size-4 text-muted-foreground transition-transform duration-150",
            expanded && "rotate-90",
          )}
          strokeWidth={1.5}
        />
      </button>
      {expanded && (
        <div className="px-4 pb-4 pt-1 md:pl-[60px]">
          {/* The "at" and "started" columns are hidden on phones, so
              repeat them here rather than lose them. */}
          <p className="pb-1.5 text-[13px] text-muted-foreground md:hidden">
            {[at, when].filter(Boolean).join(" · ")}
          </p>
          {events.length === 0 ? (
            <p className="py-[5px] text-[13px] text-muted-foreground">
              {t("noEvents")}
            </p>
          ) : (
            events.map((ev, ix) => <EventLine key={ix} ev={ev} />)
          )}
          {vars.length > 0 && (
            <div
              className="mt-2.5 flex flex-wrap gap-2"
              aria-label={t("capturedVars", { count: vars.length })}
            >
              {vars.map(([k, v]) => (
                <span
                  key={k}
                  className="inline-flex min-h-[26px] max-w-full items-center rounded-[6px] bg-muted px-2 font-mono text-[13px] tabular-nums text-foreground"
                >
                  <span className="truncate">
                    {k} = {formatVar(v)}
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const EVENT_DOT: Record<string, string> = {
  started: "bg-status-good",
  node_entered: DOT_GREY,
  message_sent: "bg-status-good",
  reply_received: "bg-status-good",
  fallback_fired: "bg-status-warning",
  handoff: "bg-primary",
  timeout: "bg-status-warning",
  error: "bg-destructive",
  completed: "bg-status-good",
};

function EventLine({ ev }: { ev: EventRow }) {
  const detail = summarizePayload(ev.payload);
  // The runs payload carries step keys, not step titles, so the key is
  // the step name here; events with no step show the event type alone.
  const rest = [ev.node_key ? ev.event_type : null, detail || null].filter(
    Boolean,
  );
  return (
    <div className="grid grid-cols-[64px_18px_minmax(0,1fr)] gap-2.5 py-[5px] text-[13px] text-muted-foreground">
      <span className="font-mono tabular-nums">
        {format(new Date(ev.created_at), "HH:mm:ss")}
      </span>
      <i
        className={cn(
          "mt-[7px] size-1.5 justify-self-center rounded-full",
          EVENT_DOT[ev.event_type] ?? DOT_GREY,
        )}
      />
      <span className="min-w-0 break-words">
        <b className="font-normal text-foreground">
          {ev.node_key ?? ev.event_type}
        </b>
        {rest.length > 0 && ` · ${rest.join(" · ")}`}
      </span>
    </div>
  );
}

function formatVar(v: unknown): string {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return (s ?? "").slice(0, 80);
}

function summarizePayload(payload: Record<string, unknown>): string {
  // Show the keys that matter most to a human debugger.
  const keys = ["reply_id", "captured_key", "reason", "advancing_to"];
  for (const k of keys) {
    if (k in payload && payload[k] !== null && payload[k] !== undefined) {
      return `${k}=${String(payload[k]).slice(0, 80)}`;
    }
  }
  return "";
}
