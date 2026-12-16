"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Workflow,
  Plus,
  Trash2,
  Pencil,
  Loader2,
  MoreHorizontal,
  ScrollText,
} from "lucide-react";

import { useTranslations } from "next-intl";
import { useCan } from "@/hooks/use-can";
import { Button } from "@/components/ui/button";
import { GatedButton } from "@/components/ui/gated-button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  settingsGhostButtonClass,
  settingsInputClass,
  settingsPrimaryButtonClass,
} from "@/components/settings/settings-layout";
import { cn } from "@/lib/utils";

/**
 * Flows list page.
 *
 * Open to every authenticated user. Flows is in soft-GA — the "Beta"
 * chip in the header is the only remaining signal that the surface
 * is new. The previous per-account beta gate was removed in PR #134.
 */

interface FlowRow {
  id: string;
  name: string;
  description: string | null;
  status: "draft" | "active" | "archived";
  trigger_type: "keyword" | "first_inbound_message" | "manual";
  trigger_config: { keywords?: string[] } | Record<string, unknown>;
  execution_count: number;
  last_executed_at: string | null;
  created_at: string;
  updated_at: string;
  /** Not sent by `GET /api/flows` today; shown when the list payload
   *  carries it, otherwise the Steps cell shows a dash. */
  node_count?: number | null;
}

type T = ReturnType<typeof useTranslations>;
type Filter = "all" | FlowRow["status"];

const FILTERS: Filter[] = ["all", "active", "draft", "archived"];

const STATUS_LABELS = (t: T): Record<FlowRow["status"], string> => ({
  draft: t("statusDraft"),
  active: t("statusActive"),
  archived: t("statusArchived"),
});

const STATUS_DOT: Record<FlowRow["status"], string> = {
  draft: "bg-muted-foreground/60",
  active: "bg-status-good",
  archived: "bg-muted-foreground/60",
};

interface TemplateSummary {
  slug: string;
  name: string;
  description: string;
  icon: "MessageSquare" | "HelpCircle" | "UserPlus";
  trigger_type: string;
  node_count: number;
}

const CHIP =
  "inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-[6px] border border-border px-2 text-xs font-normal text-muted-foreground";

/** Mockup `.gF`: 2 columns on phones, 4 from md, 6 from lg. */
const GRID =
  "grid items-center gap-4 px-4 grid-cols-[minmax(0,1fr)_36px] md:grid-cols-[minmax(0,1fr)_100px_70px_36px] lg:grid-cols-[minmax(0,2fr)_100px_minmax(0,1.6fr)_80px_80px_36px]";

const CELL = "truncate text-[13px] text-muted-foreground";

export default function FlowsPage() {
  const router = useRouter();
  const canCreate = useCan("send-messages");
  const t = useTranslations("Flows.list");
  const tGate = useTranslations("GatedButton");
  const [flows, setFlows] = useState<FlowRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [pendingDelete, setPendingDelete] = useState<FlowRow | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [flowsRes, tmplRes] = await Promise.all([
          fetch("/api/flows"),
          fetch("/api/flows/templates"),
        ]);
        if (!flowsRes.ok) {
          throw new Error(`Failed to load flows: ${flowsRes.status}`);
        }
        const flowsJson = (await flowsRes.json()) as { flows: FlowRow[] };
        if (!cancelled) setFlows(flowsJson.flows ?? []);
        // Templates endpoint is forward-looking — if it 404s on an
        // older deployment, gracefully fall through.
        if (tmplRes.ok) {
          const tmplJson = (await tmplRes.json()) as {
            templates: TemplateSummary[];
          };
          if (!cancelled) setTemplates(tmplJson.templates ?? []);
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
  }, []);

  async function handleCreate() {
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch("/api/flows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(),
          trigger_type: "keyword",
          trigger_config: { keywords: [] },
        }),
      });
      if (!res.ok) throw new Error(`Create failed: ${res.status}`);
      const json = (await res.json()) as { flow: FlowRow };
      setCreateOpen(false);
      setNewName("");
      router.push(`/flows/${json.flow.id}`);
    } catch (err) {
      console.error(err);
      toast.error(t("createError"));
    } finally {
      setCreating(false);
    }
  }

  async function handleUseTemplate(slug: string) {
    setCreating(true);
    try {
      const res = await fetch("/api/flows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ template_slug: slug }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error ?? t("cloneFailedStatus", { status: res.status }));
      }
      const json = (await res.json()) as { flow: FlowRow };
      setCreateOpen(false);
      router.push(`/flows/${json.flow.id}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("cloneError");
      toast.error(msg);
    } finally {
      setCreating(false);
    }
  }

  // Confirmation now happens in the alert dialog below; this runs
  // only once the user has confirmed.
  async function handleDelete(flow: FlowRow) {
    try {
      const res = await fetch(`/api/flows/${flow.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`Delete failed: ${res.status}`);
      setFlows((prev) => prev.filter((f) => f.id !== flow.id));
      toast.success(t("deleteSuccess"));
    } catch (err) {
      console.error(err);
      toast.error(t("deleteError"));
    }
  }

  const count = (f: Filter) =>
    f === "all" ? flows.length : flows.filter((x) => x.status === f).length;
  const visible =
    filter === "all" ? flows : flows.filter((f) => f.status === filter);
  const statusLabels = STATUS_LABELS(t);
  const tabLabel = (f: Filter) => (f === "all" ? t("tabAll") : statusLabels[f]);

  const newFlowButton = (className?: string) => (
    <GatedButton
      canAct={canCreate}
      gateReason={tGate("reasons.createFlows")}
      onClick={() => setCreateOpen(true)}
      className={cn(settingsPrimaryButtonClass, "gap-2 font-normal", className)}
    >
      <Plus className="size-4" strokeWidth={1.5} />
      {t("newFlow")}
    </GatedButton>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-card dark:bg-background">
      <div className="flex-none px-4 pt-4 sm:px-6 sm:pt-5 lg:px-8 lg:pt-6">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2.5 text-[20px] font-medium leading-7 tracking-[-0.01em] text-foreground md:text-[22px]">
              {t("title")}
              <span className={CHIP}>{t("beta")}</span>
            </h1>
            <p className="mt-1 max-w-[640px] text-sm text-muted-foreground">
              {t("description")}
            </p>
          </div>
          {newFlowButton()}
        </div>
        <nav
          role="tablist"
          className="mt-2 flex h-[52px] gap-[22px] overflow-x-auto border-b border-border [scrollbar-width:none] md:mt-3 md:gap-7 [&::-webkit-scrollbar]:hidden"
        >
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                "-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 text-sm",
                filter === f
                  ? "border-foreground text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {tabLabel(f)}
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {loading ? "" : count(f)}
              </span>
            </button>
          ))}
        </nav>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="px-4 pb-8 pt-4 sm:px-6 sm:pb-10 sm:pt-5 lg:px-8 lg:pt-6">
          {loading ? (
            <div className="flex items-center justify-center py-24">
              <Loader2
                className="size-5 animate-spin text-muted-foreground"
                strokeWidth={1.5}
              />
            </div>
          ) : visible.length === 0 ? (
            <div className="rounded-[12px] border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
              <b className="mb-1 block font-medium text-foreground">
                {flows.length === 0 ? t("emptyTitle") : t("emptyFilterTitle")}
              </b>
              <p className="mx-auto max-w-md">
                {flows.length === 0 ? t("emptyDesc") : t("emptyFilterDesc")}
              </p>
              {newFlowButton("mt-4")}
            </div>
          ) : (
            <div className="overflow-hidden rounded-[12px] border border-border">
              <div
                className={cn(
                  GRID,
                  "hidden h-10 border-b border-border bg-card-2 text-xs text-muted-foreground md:grid",
                )}
              >
                <span>{t("colFlow")}</span>
                <span>{t("colStatus")}</span>
                <span className="hidden lg:block">{t("colStartsOn")}</span>
                <span>{t("colSteps")}</span>
                <span className="hidden lg:block">{t("colRuns")}</span>
                <span />
              </div>
              {visible.map((flow) => {
                const trigger = describeTrigger(flow, t);
                const open = () => router.push(`/flows/${flow.id}`);
                return (
                  <div
                    key={flow.id}
                    role="link"
                    tabIndex={0}
                    onClick={open}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") open();
                    }}
                    className={cn(
                      GRID,
                      "min-h-[60px] cursor-pointer py-2.5 outline-none transition-colors hover:bg-card-2 focus-visible:bg-card-2 [&+&]:border-t [&+&]:border-border",
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="grid size-8 flex-none place-items-center rounded-[8px] bg-muted text-muted-foreground">
                        <Workflow className="size-4" strokeWidth={1.5} />
                      </span>
                      <div className="min-w-0">
                        <b className="block truncate text-sm font-medium text-foreground">
                          {flow.name}
                        </b>
                        <small className="block truncate text-[13px] text-muted-foreground">
                          {flow.description || trigger}
                        </small>
                      </div>
                    </div>
                    <span className="hidden md:block">
                      <span className={CHIP}>
                        <i
                          className={cn(
                            "size-1.5 flex-none rounded-full",
                            STATUS_DOT[flow.status],
                          )}
                        />
                        {statusLabels[flow.status]}
                      </span>
                    </span>
                    <span className={cn(CELL, "hidden lg:block")}>{trigger}</span>
                    <span
                      className={cn(CELL, "hidden font-mono tabular-nums md:block")}
                    >
                      {typeof flow.node_count === "number" ? flow.node_count : "–"}
                    </span>
                    <span
                      className={cn(CELL, "hidden font-mono tabular-nums lg:block")}
                      title={t("runCount", { count: flow.execution_count })}
                    >
                      {flow.execution_count}
                    </span>
                    {/* Menu items are portaled but React events still
                        bubble to the row; stop them here so picking an
                        item doesn't also open the editor. */}
                    <div
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                    >
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          aria-label={t("openMenu")}
                          className="grid size-9 place-items-center rounded-[8px] text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:bg-muted data-[popup-open]:bg-muted data-[popup-open]:text-foreground"
                        >
                          <MoreHorizontal className="size-4" strokeWidth={1.5} />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          className="w-auto min-w-[180px] rounded-[10px] border border-border bg-card p-1 ring-0"
                        >
                          <DropdownMenuItem
                            className="h-[34px] gap-2.5 rounded-[6px] px-2.5"
                            onClick={open}
                          >
                            <Pencil className="size-4" strokeWidth={1.5} />
                            {t("edit")}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="h-[34px] gap-2.5 rounded-[6px] px-2.5"
                            onClick={() => router.push(`/flows/${flow.id}/runs`)}
                          >
                            <ScrollText className="size-4" strokeWidth={1.5} />
                            {t("viewRuns")}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            variant="destructive"
                            className="h-[34px] gap-2.5 rounded-[6px] px-2.5"
                            onClick={() => setPendingDelete(flow)}
                          >
                            <Trash2 className="size-4" strokeWidth={1.5} />
                            {t("delete")}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        {/* `sm:max-w-[520px]` not `max-w-[520px]` — DialogContent has
            `sm:max-w-sm` baked into its default classes, so an
            unprefixed override loses at every real desktop width. */}
        <DialogContent
          showCloseButton={false}
          className="block max-h-[calc(100%-2rem)] gap-0 overflow-y-auto rounded-[14px] border border-border bg-card p-6 text-sm text-foreground ring-0 sm:max-w-[520px]"
        >
          <DialogTitle className="text-base font-medium">
            {t("createTitle")}
          </DialogTitle>
          <DialogDescription className="mb-[18px] mt-1.5 text-sm text-muted-foreground">
            {t("createDesc")}
          </DialogDescription>

          {templates.length > 0 && (
            <>
              <div className="mb-2.5 text-[13px] font-medium text-muted-foreground">
                {t("startTemplate")}
              </div>
              <div className="mb-[18px] grid grid-cols-1 gap-3 sm:grid-cols-2">
                {templates.map((template) => (
                  <button
                    key={template.slug}
                    type="button"
                    onClick={() => handleUseTemplate(template.slug)}
                    disabled={creating}
                    className="flex flex-col gap-2 rounded-[12px] border border-border p-3.5 text-left transition-colors hover:border-foreground/20 hover:bg-card-2 disabled:opacity-50"
                  >
                    <b className="font-medium text-foreground">{template.name}</b>
                    <span className="text-[13px] text-muted-foreground">
                      {template.description}
                    </span>
                    <em className="mt-auto text-xs not-italic text-muted-foreground">
                      {t("nodeCount", { count: template.node_count })}
                    </em>
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="mb-2.5 text-[13px] font-medium text-muted-foreground">
            {t("startBlank")}
          </div>
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={t("placeholderName")}
            aria-label={t("flowName")}
            className={cn(settingsInputClass, "w-full")}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleCreate();
            }}
          />

          <div className="mt-5 flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => setCreateOpen(false)}
              disabled={creating}
              className={cn(settingsGhostButtonClass, "font-normal")}
            >
              {t("cancel")}
            </Button>
            <Button
              onClick={handleCreate}
              disabled={!newName.trim() || creating}
              className={cn(settingsPrimaryButtonClass, "gap-2 font-normal")}
            >
              {creating && (
                <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
              )}
              {t("createBlank")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete
                ? t("deleteConfirm", { name: pendingDelete.name })
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const flow = pendingDelete;
                setPendingDelete(null);
                if (flow) void handleDelete(flow);
              }}
            >
              {t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function describeTrigger(flow: FlowRow, t: T): string {
  if (flow.trigger_type === "keyword") {
    const keywords = Array.isArray(flow.trigger_config.keywords)
      ? (flow.trigger_config.keywords as string[])
      : [];
    if (keywords.length === 0) return t("triggerKeywordNone");
    return t("triggerKeyword", { keywords: keywords.join(", ") });
  }
  if (flow.trigger_type === "first_inbound_message") {
    return t("triggerFirstInbound");
  }
  return t("triggerManual");
}
