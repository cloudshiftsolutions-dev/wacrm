"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
  Zap,
  Plus,
  MoreVertical,
  Copy,
  Pencil,
  Trash2,
  FileText,
  MessageCircle,
  Clock,
  Users,
  PhoneCall,
  Loader2,
} from "lucide-react"

import { createClient } from "@/lib/supabase/client"
import { useCan } from "@/hooks/use-can"
import { useTranslations } from "next-intl"
import type { Automation } from "@/types"
import { Button } from "@/components/ui/button"
import { GatedButton } from "@/components/ui/gated-button"
import { Switch } from "@/components/ui/switch"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  settingsGhostButtonClass,
  settingsPrimaryButtonClass,
} from "@/components/settings/settings-layout"
import { AUTOMATION_TEMPLATES, type TemplateSlug } from "@/lib/automations/templates"
import { formatRelative, isKnownTrigger } from "@/lib/automations/trigger-meta"
import { cn } from "@/lib/utils"

const TEMPLATE_ORDER: TemplateSlug[] = [
  "welcome_message",
  "out_of_office",
  "lead_qualifier",
  "follow_up_reminder",
]

const TEMPLATE_ICON: Record<TemplateSlug, typeof Zap> = {
  welcome_message: MessageCircle,
  out_of_office: Clock,
  lead_qualifier: Users,
  follow_up_reminder: PhoneCall,
}

type ListFilter = "all" | "active" | "paused"
const FILTERS: ListFilter[] = ["all", "active", "paused"]

/** Page shell shared by the loaded, loading and error states. */
const ROOT_CLASS = "flex min-h-0 flex-1 flex-col bg-card dark:bg-background"

/** Column template shared by the header row and every list row. Mirrors
 *  the mockup's `.gA` and its two breakpoints. */
const ROW_GRID =
  "grid items-center gap-4 px-4 grid-cols-[minmax(0,1fr)_44px_36px] md:grid-cols-[minmax(0,1fr)_110px_44px_36px] lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1.3fr)_90px_110px_44px_36px]"

export default function AutomationsPage() {
  const router = useRouter()
  const canCreate = useCan("send-messages")
  const t = useTranslations("Automations.list")
  const tGate = useTranslations("GatedButton")
  const tTriggers = useTranslations("Automations.builder.triggers")
  const [automations, setAutomations] = useState<Automation[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<Automation | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [filter, setFilter] = useState<ListFilter>("all")

  async function load() {
    try {
      const supabase = createClient()
      const { data, error: fetchErr } = await supabase
        .from("automations")
        .select("*")
        .order("created_at", { ascending: false })
      if (fetchErr) throw fetchErr
      setAutomations((data ?? []) as Automation[])
    } catch (err) {
      setError(err instanceof Error ? err.message : t("loadFailed"))
    }
  }

  useEffect(() => {
    load()
  }, [])

  async function toggleActive(a: Automation, next: boolean) {
    // Optimistic flip so the switch feels instant.
    setAutomations((prev) =>
      prev?.map((x) => (x.id === a.id ? { ...x, is_active: next } : x)) ?? prev,
    )
    const res = await fetch(`/api/automations/${a.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ is_active: next }),
    })
    if (!res.ok) {
      // Roll back on error.
      setAutomations((prev) =>
        prev?.map((x) => (x.id === a.id ? { ...x, is_active: !next } : x)) ?? prev,
      )
      const body = await res.json().catch(() => ({}))
      toast.error(body?.error ?? t("toasts.updateError"))
      return
    }
    toast.success(next ? t("toasts.activated") : t("toasts.paused"))
  }

  async function duplicate(a: Automation) {
    const res = await fetch(`/api/automations/${a.id}/duplicate`, { method: "POST" })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      toast.error(body?.error ?? t("toasts.duplicateError"))
      return
    }
    toast.success(t("toasts.duplicated"))
    load()
  }

  async function confirmDelete() {
    if (!pendingDelete) return
    setDeleting(true)
    const res = await fetch(`/api/automations/${pendingDelete.id}`, { method: "DELETE" })
    setDeleting(false)
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      toast.error(body?.error ?? t("toasts.deleteError"))
      return
    }
    toast.success(t("toasts.deleted"))
    setPendingDelete(null)
    load()
  }

  async function startFromTemplate(slug: TemplateSlug) {
    router.push(`/automations/new?template=${slug}`)
  }

  if (error) {
    return (
      <div className={ROOT_CLASS}>
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <Button
            variant="ghost"
            className={cn(settingsGhostButtonClass, "font-normal")}
            onClick={() => window.location.reload()}
          >
            {t("retry")}
          </Button>
        </div>
      </div>
    )
  }

  if (automations === null) {
    return (
      <div className={ROOT_CLASS}>
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <Loader2 className="size-5 animate-spin text-muted-foreground" strokeWidth={1.5} />
        </div>
      </div>
    )
  }

  const activeCount = automations.filter((a) => a.is_active).length
  const counts: Record<ListFilter, number> = {
    all: automations.length,
    active: activeCount,
    paused: automations.length - activeCount,
  }
  const rows = automations.filter(
    (a) => filter === "all" || (filter === "active") === a.is_active,
  )

  return (
    <div className={ROOT_CLASS}>
      <div className="flex-none px-4 pt-4 sm:px-6 md:pt-5 lg:px-8 lg:pt-6">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h1 className="text-[20px] leading-7 font-medium tracking-[-0.01em] text-foreground md:text-[22px]">
              {t("title")}
            </h1>
            <p className="mt-1 max-w-[640px] text-sm text-muted-foreground">
              {t("subtitle")}
            </p>
          </div>
          <GatedButton
            canAct={canCreate}
            gateReason={tGate("reasons.createAutomations")}
            onClick={() => router.push("/automations/new")}
            className={cn(settingsPrimaryButtonClass, "gap-2 font-normal shadow-none")}
          >
            <Plus className="size-4" strokeWidth={1.5} />
            {t("create")}
          </GatedButton>
        </div>

        <div
          role="tablist"
          className="mt-2 flex h-[52px] items-stretch gap-[22px] overflow-x-auto border-b border-border [scrollbar-width:none] md:mt-3 md:gap-7 [&::-webkit-scrollbar]:hidden"
        >
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                "-mb-px flex shrink-0 items-center gap-2 border-b-2 text-sm whitespace-nowrap transition-colors",
                filter === f
                  ? "border-foreground text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {t(`tabs.${f}`)}
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {counts[f]}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="px-4 pt-4 pb-8 sm:px-6 md:pt-5 md:pb-10 lg:px-8 lg:pt-6">
          <h2 className="mb-2.5 text-[13px] font-medium text-muted-foreground">
            {t("templatesTitle")}
          </h2>
          <div className="-mx-4 mb-6 flex gap-3 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:mb-7 md:grid md:grid-cols-2 md:overflow-visible md:px-0 xl:grid-cols-4 [&::-webkit-scrollbar]:hidden">
            {TEMPLATE_ORDER.map((slug) => {
              const tpl = AUTOMATION_TEMPLATES[slug]
              const Icon = TEMPLATE_ICON[slug]
              const triggerLabel = isKnownTrigger(tpl.trigger_type)
                ? tTriggers(`${tpl.trigger_type}.label`)
                : tpl.trigger_type
              return (
                <button
                  key={slug}
                  type="button"
                  onClick={() => startFromTemplate(slug)}
                  className="flex w-[220px] flex-none flex-col gap-2 rounded-[12px] border border-border p-3.5 text-left transition-colors hover:border-foreground/20 hover:bg-card-2 md:w-auto"
                >
                  <span className="grid size-8 flex-none place-items-center rounded-[8px] bg-muted text-muted-foreground">
                    <Icon className="size-4" strokeWidth={1.5} />
                  </span>
                  <span className="text-sm font-medium text-foreground">{tpl.name}</span>
                  <span className="text-[13px] text-muted-foreground">{tpl.description}</span>
                  <span className="mt-auto text-xs text-muted-foreground/80">
                    {t("templateMeta", {
                      trigger: triggerLabel,
                      count: tpl.steps.length,
                    })}
                  </span>
                </button>
              )
            })}
          </div>

          {rows.length === 0 ? (
            <div className="rounded-[12px] border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
              <span className="mb-1 block font-medium text-foreground">
                {automations.length === 0 ? t("emptyTitle") : t("filteredEmptyTitle")}
              </span>
              {t("emptyDesc")}
            </div>
          ) : (
            <div className="overflow-hidden rounded-[12px] border border-border">
              <div
                className={cn(
                  ROW_GRID,
                  "hidden h-10 border-b border-border bg-card-2 text-xs text-muted-foreground md:grid",
                )}
              >
                <span>{t("cols.automation")}</span>
                <span className="hidden lg:block">{t("cols.trigger")}</span>
                <span className="hidden lg:block">{t("cols.runs")}</span>
                <span>{t("cols.lastRun")}</span>
                <span>{t("cols.on")}</span>
                <span />
              </div>
              <ul>
                {rows.map((a) => (
                  <AutomationRow
                    key={a.id}
                    automation={a}
                    onToggle={(next) => toggleActive(a, next)}
                    onEdit={() => router.push(`/automations/${a.id}/edit`)}
                    onDuplicate={() => duplicate(a)}
                    onLogs={() => router.push(`/automations/${a.id}/logs`)}
                    onDelete={() => setPendingDelete(a)}
                    t={t}
                  />
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      <Dialog open={!!pendingDelete} onOpenChange={(v) => !v && setPendingDelete(null)}>
        <DialogContent
          showCloseButton={false}
          className="gap-0 rounded-[14px] border border-border bg-card p-6 ring-0 sm:max-w-[420px]"
        >
          <DialogHeader className="gap-1.5">
            <DialogTitle className="text-base font-medium text-foreground">
              {t("deleteTitle")}
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              {t("deleteDesc", { name: pendingDelete?.name ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-5 flex justify-end gap-2">
            <Button
              variant="ghost"
              className={cn(settingsGhostButtonClass, "font-normal")}
              onClick={() => setPendingDelete(null)}
              disabled={deleting}
            >
              {t("cancel")}
            </Button>
            <Button
              variant="ghost"
              className="h-9 gap-2 rounded-[8px] border border-destructive/30 bg-transparent px-3 font-normal text-destructive hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/10"
              onClick={confirmDelete}
              disabled={deleting}
            >
              {deleting ? (
                <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
              ) : (
                <Trash2 className="size-4" strokeWidth={1.5} />
              )}
              {t("delete")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function AutomationRow({
  automation,
  onToggle,
  onEdit,
  onDuplicate,
  onLogs,
  onDelete,
  t,
}: {
  automation: Automation
  onToggle: (next: boolean) => void
  onEdit: () => void
  onDuplicate: () => void
  onLogs: () => void
  onDelete: () => void
  t: ReturnType<typeof useTranslations>
}) {
  const tTriggers = useTranslations("Automations.builder.triggers")
  const tRelative = useTranslations("Automations.relative")
  const triggerLabel = isKnownTrigger(automation.trigger_type)
    ? tTriggers(`${automation.trigger_type}.label`)
    : automation.trigger_type
  const menuItemClass = "h-[34px] gap-2.5 rounded-[6px] px-2.5"
  return (
    <li
      onClick={onEdit}
      className={cn(
        ROW_GRID,
        "min-h-[60px] cursor-pointer border-t border-border py-2.5 transition-colors first:border-t-0 hover:bg-card-2",
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <span
          className="grid size-8 flex-none place-items-center rounded-[8px] bg-primary-soft text-primary"
          aria-hidden
        >
          <Zap className="size-4" strokeWidth={1.5} />
        </span>
        {/* The row itself is clickable; this button is the keyboard route
            to the same action. */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onEdit()
          }}
          className="min-w-0 truncate text-left text-sm font-medium text-foreground"
        >
          {automation.name}
        </button>
      </div>

      <span className="hidden truncate text-[13px] text-muted-foreground lg:block">
        {triggerLabel}
      </span>
      <span className="hidden truncate font-mono text-[13px] text-muted-foreground tabular-nums lg:block">
        {automation.execution_count}
      </span>
      <span className="hidden truncate text-[13px] text-muted-foreground first-letter:uppercase md:block">
        {formatRelative(automation.last_executed_at, tRelative)}
      </span>

      {/* Clicks on the controls must not open the editor. Menu items render
          in a portal but still bubble through React to this wrapper. */}
      <span className="flex items-center" onClick={(e) => e.stopPropagation()}>
        <Switch
          checked={automation.is_active}
          onCheckedChange={(v) => onToggle(!!v)}
          aria-label={automation.is_active ? t("deactivate") : t("activate")}
        />
      </span>

      <span className="flex items-center" onClick={(e) => e.stopPropagation()}>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={t("openMenu")}
            className="grid size-9 flex-none place-items-center rounded-[8px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground data-[popup-open]:bg-muted data-[popup-open]:text-foreground"
          >
            <MoreVertical className="size-4" strokeWidth={1.5} />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="w-auto min-w-[180px] rounded-[10px] border border-border bg-card p-1 ring-0"
          >
            <DropdownMenuItem className={menuItemClass} onClick={onEdit}>
              <Pencil className="size-4" strokeWidth={1.5} />
              {t("edit")}
            </DropdownMenuItem>
            <DropdownMenuItem className={menuItemClass} onClick={onDuplicate}>
              <Copy className="size-4" strokeWidth={1.5} />
              {t("duplicate")}
            </DropdownMenuItem>
            <DropdownMenuItem className={menuItemClass} onClick={onLogs}>
              <FileText className="size-4" strokeWidth={1.5} />
              {t("viewLogs")}
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              className={menuItemClass}
              onClick={onDelete}
            >
              <Trash2 className="size-4" strokeWidth={1.5} />
              {t("delete")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
    </li>
  )
}
