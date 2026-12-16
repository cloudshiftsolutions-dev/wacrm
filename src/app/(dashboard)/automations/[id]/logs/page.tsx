"use client"

import { use, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowLeft, ChevronRight, Loader2 } from "lucide-react"
import { useTranslations } from "next-intl"

import { createClient } from "@/lib/supabase/client"
import type {
  Automation,
  AutomationLog,
  AutomationLogStepResult,
} from "@/types"
import { Button } from "@/components/ui/button"
import { settingsGhostButtonClass } from "@/components/settings/settings-layout"
import { cn } from "@/lib/utils"
import { formatRelative } from "@/lib/automations/trigger-meta"

type RunFilter = "all" | "failed"
const FILTERS: RunFilter[] = ["all", "failed"]

/** Page shell shared by the loaded, loading and error states. */
const ROOT_CLASS = "flex min-h-0 flex-1 flex-col bg-card dark:bg-background"

const RUN_DOT: Record<AutomationLog["status"], string> = {
  success: "bg-status-good",
  partial: "bg-status-warning",
  failed: "bg-destructive",
}

const STEP_DOT: Record<AutomationLogStepResult["status"], string> = {
  success: "bg-status-good",
  skipped: "bg-muted-foreground/60",
  failed: "bg-destructive",
}

export default function AutomationLogsPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = use(params)
  const router = useRouter()
  const t = useTranslations("Automations.logs")
  const tRelative = useTranslations("Automations.relative")

  const [automation, setAutomation] = useState<Automation | null>(null)
  const [logs, setLogs] = useState<AutomationLog[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [openLogId, setOpenLogId] = useState<string | null>(null)
  const [filter, setFilter] = useState<RunFilter>("all")

  useEffect(() => {
    async function load() {
      try {
        const supabase = createClient()
        const [autRes, logRes] = await Promise.all([
          supabase
            .from("automations")
            .select("*")
            .eq("id", id)
            .maybeSingle(),
          supabase
            .from("automation_logs")
            .select("*, contact:contacts(id, name, phone)")
            .eq("automation_id", id)
            .order("created_at", { ascending: false })
            .limit(100),
        ])
        if (autRes.error) throw autRes.error
        if (logRes.error) throw logRes.error
        setAutomation(autRes.data as Automation | null)
        setLogs((logRes.data ?? []) as AutomationLog[])
      } catch (err) {
        setError(err instanceof Error ? err.message : t("loadError"))
      }
    }
    load()
  }, [id])

  if (error) {
    return (
      <div className={ROOT_CLASS}>
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <Button
            variant="ghost"
            className={cn(settingsGhostButtonClass, "font-normal")}
            onClick={() => router.push("/automations")}
          >
            {t("back")}
          </Button>
        </div>
      </div>
    )
  }

  if (!automation || logs === null) {
    return (
      <div className={ROOT_CLASS}>
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <Loader2 className="size-5 animate-spin text-muted-foreground" strokeWidth={1.5} />
        </div>
      </div>
    )
  }

  const rows = filter === "failed" ? logs.filter((l) => l.status === "failed") : logs

  return (
    <div className={ROOT_CLASS}>
      <div className="flex-none px-4 pt-4 sm:px-6 md:pt-5 lg:px-8 lg:pt-6">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2.5 text-[20px] leading-7 font-medium tracking-[-0.01em] text-foreground md:text-[22px]">
              <button
                type="button"
                onClick={() => router.push("/automations")}
                className="grid size-9 flex-none place-items-center rounded-[8px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                aria-label={t("backAria")}
              >
                <ArrowLeft className="size-4" strokeWidth={1.5} />
              </button>
              {t("title")}
            </h1>
            <p className="mt-1 max-w-[640px] text-sm text-muted-foreground">
              {t("subtitle", { name: automation.name })}
            </p>
          </div>
          <div
            role="group"
            aria-label={t("filterAria")}
            className="inline-flex rounded-[8px] bg-muted p-0.5"
          >
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={cn(
                  "flex h-[30px] items-center rounded-[6px] px-2.5 text-sm whitespace-nowrap transition-colors",
                  filter === f
                    ? "bg-card text-foreground ring-1 ring-border"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {f === "all" ? t("filterAll") : t("filterFailed")}
              </button>
            ))}
          </div>
        </div>
        <div className="h-4 border-b border-border" />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="px-4 pt-4 pb-8 sm:px-6 md:pt-5 md:pb-10 lg:px-8 lg:pt-6">
          {rows.length === 0 ? (
            <div className="rounded-[12px] border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
              <span className="mb-1 block font-medium text-foreground">
                {logs.length === 0 ? t("emptyTitle") : t("filteredEmptyTitle")}
              </span>
              {logs.length === 0 ? t("emptyDesc") : t("filteredEmptyDesc")}
            </div>
          ) : (
            <ul className="overflow-hidden rounded-[12px] border border-border">
              {rows.map((log) => (
                <RunRow
                  key={log.id}
                  log={log}
                  open={openLogId === log.id}
                  onToggle={() =>
                    setOpenLogId(openLogId === log.id ? null : log.id)
                  }
                  when={formatRelative(log.created_at, tRelative)}
                  t={t}
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}

function RunRow({
  log,
  open,
  onToggle,
  when,
  t,
}: {
  log: AutomationLog
  open: boolean
  onToggle: () => void
  when: string
  t: ReturnType<typeof useTranslations>
}) {
  const name = log.contact?.name || log.contact?.phone || t("unknownContact")
  // The phone is the second line only when a name already fills the first.
  const phone = log.contact?.name ? log.contact?.phone : ""
  const steps = log.steps_executed ?? []
  return (
    <li className="border-t border-border first:border-t-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto_24px] items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-card-2 md:grid-cols-[minmax(0,1.6fr)_120px_minmax(0,1fr)_120px_24px]"
      >
        <span className="flex min-w-0 items-center gap-3">
          <span
            className="grid size-7 flex-none place-items-center rounded-full bg-muted text-xs text-muted-foreground"
            aria-hidden
          >
            {name.trim().charAt(0).toUpperCase()}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-foreground">
              {name}
            </span>
            {phone ? (
              <span className="block truncate font-mono text-[13px] text-muted-foreground tabular-nums">
                {phone}
              </span>
            ) : null}
          </span>
        </span>
        <span>
          <span className="inline-flex h-6 items-center gap-1.5 rounded-[6px] border border-border px-2 text-xs whitespace-nowrap text-muted-foreground">
            <span
              className={cn("size-1.5 flex-none rounded-full", RUN_DOT[log.status])}
              aria-hidden
            />
            {t(`status.${log.status}`)}
          </span>
        </span>
        <span className="hidden truncate text-[13px] text-muted-foreground md:block">
          {steps.length === 1
            ? t("step", { count: 1 })
            : t("stepPlural", { count: steps.length })}
        </span>
        <span className="hidden truncate text-[13px] text-muted-foreground first-letter:uppercase md:block">
          {when}
        </span>
        <ChevronRight
          className={cn(
            "size-4 text-muted-foreground/80 transition-transform",
            open && "rotate-90",
          )}
          strokeWidth={1.5}
        />
      </button>
      {open && (
        <div className="px-4 pt-1 pb-4 md:pl-[60px]">
          {log.error_message && (
            <p className="mb-2 rounded-[8px] border border-destructive/30 px-3 py-2 text-[13px] text-destructive">
              {log.error_message}
            </p>
          )}
          <ul>
            {steps.map((r, i) => (
              <StepRow key={i} index={i + 1} result={r} />
            ))}
            {steps.length === 0 && (
              <li className="py-[5px] text-[13px] text-muted-foreground">
                {t("noSteps")}
              </li>
            )}
          </ul>
        </div>
      )}
    </li>
  )
}

function StepRow({
  index,
  result,
}: {
  index: number
  result: AutomationLogStepResult
}) {
  const tSteps = useTranslations("Automations.builder.steps")
  const label = tSteps.has(result.step_type)
    ? tSteps(result.step_type)
    : result.step_type
  return (
    <li className="grid grid-cols-[24px_18px_minmax(0,1fr)] gap-2.5 py-[5px] text-[13px] text-muted-foreground">
      <span className="font-mono tabular-nums">
        {String(index).padStart(2, "0")}
      </span>
      <span
        className={cn(
          "mt-[7px] size-1.5 justify-self-center rounded-full",
          STEP_DOT[result.status] ?? "bg-muted-foreground/60",
        )}
        aria-hidden
      />
      <span className="min-w-0 break-words">
        <span className="text-foreground">{label}</span>
        {result.detail ? ` · ${result.detail}` : null}
      </span>
    </li>
  )
}
