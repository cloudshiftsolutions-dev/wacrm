"use client";

/**
 * Editor bar — the single row above the trigger bar:
 *
 *   back · flow name (inline input) · status chip · edited hint ·
 *   spacer · Canvas / List switch · Runs · Save · Activate / Pause · more
 *
 * On phones the labels drop away and the buttons become icon-only, so
 * the bar stays one row. The flow description and Delete live in the
 * "more" menu (they had their own row / button before the redesign).
 *
 * Reads everything from the editor context (`useFlowEditor`) so it
 * stays in sync with whichever view is mutating state, and routes
 * navigation locally (back to /flows, Runs to /flows/[id]/runs) —
 * those don't belong in the hook. Save / activate / pause / delete
 * are the context's own handlers with their original disabled rules.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  Check,
  History,
  List,
  Loader2,
  MoreHorizontal,
  Pause,
  Play,
  Text,
  Trash2,
  Workflow,
} from "lucide-react";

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
import { Textarea } from "@/components/ui/textarea";
import {
  settingsGhostButtonClass,
  settingsPrimaryButtonClass,
} from "@/components/settings/settings-layout";
import { cn } from "@/lib/utils";
import { useFlowEditor, type BuilderState } from "./flow-editor-state";
import { fieldTextareaClass } from "./forms/fields";

export type EditorView = "canvas" | "list";

const barButtonClass =
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap text-sm transition-colors active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 max-md:px-2.5";
const iconButtonClass =
  "grid size-9 shrink-0 place-items-center rounded-[8px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";

interface Props {
  view: EditorView;
  onViewChange: (view: EditorView) => void;
  /** False where the canvas is unavailable (below lg). */
  showViewSwitch: boolean;
}

export function EditorHeader({ view, onViewChange, showViewSwitch }: Props) {
  const router = useRouter();
  const t = useTranslations("Flows.header");
  const tBuilder = useTranslations("Flows.builder");
  const {
    flow,
    state,
    setState,
    dirty,
    saving,
    activating,
    canActivate,
    save,
    setStatus,
    deleteFlow,
  } = useFlowEditor();
  const [descriptionOpen, setDescriptionOpen] = useState(false);

  return (
    <div className="flex flex-none items-center gap-2 border-b border-border px-4 py-3 sm:px-6 md:gap-2.5 lg:px-8">
      <button
        type="button"
        onClick={() => router.push("/flows")}
        title={t("backToFlows")}
        aria-label={t("backToFlows")}
        className={iconButtonClass}
      >
        <ArrowLeft className="size-4" strokeWidth={1.5} />
      </button>
      <input
        value={state.name}
        onChange={(e) => setState((s) => ({ ...s, name: e.target.value }))}
        placeholder={t("namePlaceholder")}
        spellCheck={false}
        aria-label={t("namePlaceholder")}
        className="h-9 min-w-0 flex-1 rounded-[8px] border border-transparent bg-transparent px-2 text-[15px] font-medium text-foreground outline-none transition-colors placeholder:text-muted-foreground hover:border-border focus:border-border md:max-w-[280px] md:flex-[0_1_280px] md:text-base"
      />
      <StatusChip status={state.status} />
      {dirty && (
        <span
          className="inline-flex shrink-0 items-center gap-1.5 text-xs text-status-warning"
          title={t("unsavedHint")}
          aria-live="polite"
        >
          <span className="size-1.5 rounded-full bg-status-warning" />
          <span className="max-md:sr-only">{t("edited")}</span>
        </span>
      )}

      <span className="hidden flex-1 md:block" />

      {showViewSwitch && (
        <div
          role="group"
          aria-label={tBuilder("editorView")}
          className="inline-flex shrink-0 rounded-[8px] bg-muted p-0.5"
        >
          <SegButton
            active={view === "canvas"}
            onClick={() => onViewChange("canvas")}
            icon={<Workflow className="size-4" strokeWidth={1.5} />}
            label={tBuilder("canvasView")}
          />
          <SegButton
            active={view === "list"}
            onClick={() => onViewChange("list")}
            icon={<List className="size-4" strokeWidth={1.5} />}
            label={tBuilder("listView")}
          />
        </div>
      )}

      <button
        type="button"
        onClick={() => router.push(`/flows/${flow.id}/runs`)}
        aria-label={t("runs")}
        className={cn(settingsGhostButtonClass, barButtonClass)}
      >
        <History className="size-4" strokeWidth={1.5} />
        <span className="hidden md:inline">{t("runs")}</span>
        <span className="hidden font-mono text-[11px] tabular-nums text-muted-foreground md:inline">
          {flow.execution_count}
        </span>
      </button>
      <button
        type="button"
        onClick={() => void save()}
        disabled={saving}
        aria-label={t("save")}
        title={dirty ? t("unsavedHint") : undefined}
        className={cn(settingsGhostButtonClass, barButtonClass)}
      >
        {saving ? (
          <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
        ) : (
          <Check className="size-4" strokeWidth={1.5} />
        )}
        <span className="hidden md:inline">{t("save")}</span>
      </button>
      {state.status === "active" ? (
        <button
          type="button"
          onClick={() => void setStatus("draft")}
          disabled={activating}
          aria-label={t("pause")}
          className={cn(settingsPrimaryButtonClass, barButtonClass)}
        >
          {activating ? (
            <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
          ) : (
            <Pause className="size-4" strokeWidth={1.5} />
          )}
          <span className="hidden md:inline">{t("pause")}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void setStatus("active")}
          disabled={activating || !canActivate}
          aria-label={t("activate")}
          title={!canActivate ? t("fixIssues") : undefined}
          className={cn(settingsPrimaryButtonClass, barButtonClass)}
        >
          {activating ? (
            <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
          ) : (
            <Play className="size-4" strokeWidth={1.5} />
          )}
          <span className="hidden md:inline">{t("activate")}</span>
        </button>
      )}

      <DropdownMenu>
        <DropdownMenuTrigger className={iconButtonClass} aria-label={t("more")}>
          <MoreHorizontal className="size-4" strokeWidth={1.5} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-[180px]">
          <DropdownMenuItem onClick={() => setDescriptionOpen(true)}>
            <Text className="size-4" strokeWidth={1.5} />
            {t("description")}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => void deleteFlow()}
            variant="destructive"
          >
            <Trash2 className="size-4" strokeWidth={1.5} />
            {t("delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={descriptionOpen} onOpenChange={setDescriptionOpen}>
        <DialogContent className="gap-0 rounded-[14px] border border-border bg-card p-6 ring-0 sm:max-w-[440px]">
          <DialogTitle className="text-base font-medium leading-6">
            {t("descriptionLabel")}
          </DialogTitle>
          <DialogDescription className="mb-[18px] mt-1.5">
            {t("descriptionPlaceholder")}
          </DialogDescription>
          <Textarea
            value={state.description}
            onChange={(e) =>
              setState((s) => ({ ...s, description: e.target.value }))
            }
            rows={3}
            aria-label={t("descriptionLabel")}
            className={fieldTextareaClass}
          />
          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={() => setDescriptionOpen(false)}
              className={cn(settingsPrimaryButtonClass, "text-sm")}
            >
              {t("done")}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function StatusChip({ status }: { status: BuilderState["status"] }) {
  // Status labels live with the flows list so the chip and the list
  // badge can never drift apart.
  const t = useTranslations("Flows.list");
  const cfg = {
    draft: { dot: "bg-muted-foreground", label: t("statusDraft") },
    active: { dot: "bg-status-good", label: t("statusActive") },
    archived: { dot: "bg-muted-foreground/50", label: t("statusArchived") },
  }[status];
  return (
    <span className="hidden h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[6px] border border-border px-2 text-xs text-muted-foreground md:inline-flex">
      <span className={cn("size-1.5 rounded-full", cfg.dot)} />
      {cfg.label}
    </span>
  );
}

function SegButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex h-[30px] items-center gap-1.5 whitespace-nowrap rounded-[6px] px-2.5 text-sm transition-colors",
        active
          ? "bg-card text-foreground shadow-[0_0_0_1px_var(--border)]"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {icon}
      {label}
    </button>
  );
}
