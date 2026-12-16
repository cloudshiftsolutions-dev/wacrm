"use client";

/**
 * Validation surfaces for the flow builder, all fed by
 * `validateFlowForActivation` through the editor context.
 *
 * `IssueSummaryButton` — the amber "N issues: first message" button on
 * the right of the trigger bar. Renders nothing when the flow is
 * valid. With a single issue it jumps straight to the cause (the
 * offending step, or the trigger dialog); with several it opens a
 * popover holding the full `ValidationPanel` list.
 *
 * `ValidationPanel` — every error and warning. Step-scoped issues are
 * clickable: they call `onJump(node_key)`, which the shell wires to
 * "select the step + requestFlash" so the canvas pans to the card (or
 * the list scrolls to it) and its settings open.
 *
 * `IssueLine` — one "icon + step key chip + message" row, shared with
 * the step settings panel and the trigger dialog.
 */

import { useState } from "react";
import { CircleAlert, CircleCheck, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { ValidationIssue } from "@/lib/flows/validate";
import { useFlowEditor } from "./flow-editor-state";

const summaryButtonClass =
  "flex min-w-0 max-w-full items-center gap-1.5 rounded-[6px] text-left text-[13px] text-status-warning outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50";

export function IssueSummaryButton({
  onJumpToStep,
  onOpenTrigger,
}: {
  /** Select + reveal the step an issue points at. */
  onJumpToStep: (key: string) => void;
  /** Open the trigger dialog, for trigger-scoped issues. */
  onOpenTrigger: () => void;
}) {
  const { issues } = useFlowEditor();
  const t = useTranslations("Flows.validation");
  const [open, setOpen] = useState(false);

  if (issues.length === 0) return null;

  // Errors first: the button should name what blocks activation.
  const first = issues.find((i) => i.severity === "error") ?? issues[0];
  const label = (
    <>
      <TriangleAlert className="size-4 shrink-0" strokeWidth={1.5} />
      <span className="truncate">
        {t("issuesButton", { count: issues.length, message: first.message })}
      </span>
    </>
  );

  const direct =
    issues.length === 1 &&
    ((first.scope === "node" && first.node_key) || first.scope === "trigger");
  if (direct) {
    return (
      <button
        type="button"
        className={summaryButtonClass}
        onClick={() => {
          if (first.scope === "node" && first.node_key) {
            onJumpToStep(first.node_key);
          } else {
            onOpenTrigger();
          }
        }}
      >
        {label}
      </button>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={summaryButtonClass}>{label}</PopoverTrigger>
      <PopoverContent
        align="end"
        className="max-h-[60dvh] w-[min(380px,calc(100vw-32px))] overflow-y-auto rounded-[12px] border border-border bg-card p-2 shadow-lg ring-0"
      >
        <ValidationPanel
          onJump={(key) => {
            setOpen(false);
            onJumpToStep(key);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

export function ValidationPanel({
  onJump,
}: {
  /** Defaults to the editor's `requestFlash`. */
  onJump?: (key: string) => void;
}) {
  const { issues, requestFlash } = useFlowEditor();
  const t = useTranslations("Flows.validation");
  const jump = onJump ?? requestFlash;

  if (issues.length === 0) {
    return (
      <div className="flex items-center gap-2 px-2 py-1.5 text-[13px] text-status-good">
        <CircleCheck className="size-4 shrink-0" strokeWidth={1.5} />
        {t("noIssues")}
      </div>
    );
  }
  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  return (
    <div>
      <div className="px-2 pb-1.5 pt-1 text-xs text-muted-foreground">
        {t("summary", {
          errorCount: errors.length,
          warningCount: warnings.length,
        })}
      </div>
      <div className="flex flex-col gap-0.5">
        {issues.map((i, ix) => (
          <IssueLine key={ix} issue={i} onJump={jump} t={t} />
        ))}
      </div>
    </div>
  );
}

/**
 * One issue row. Exported so the step settings panel and the trigger
 * dialog render the same "icon + step key chip + message" formatting
 * for their own issue lists.
 */
export function IssueLine({
  issue,
  onJump,
  t,
  hideKey = false,
}: {
  issue: ValidationIssue;
  onJump?: (key: string) => void;
  t?: ReturnType<typeof useTranslations>;
  /** Drop the step key chip where the step is already obvious. */
  hideKey?: boolean;
}) {
  const tone =
    issue.severity === "error" ? "text-destructive" : "text-status-warning";
  const body = (
    <>
      <CircleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
      <span className="min-w-0 flex-1">
        {issue.node_key && !hideKey && (
          <code className="mr-1.5 rounded-[4px] bg-muted px-1 py-0.5 font-mono text-[11px] text-muted-foreground">
            {issue.node_key}
          </code>
        )}
        {issue.message}
      </span>
    </>
  );

  // Only step-scoped issues can jump; flow- and trigger-scoped ones
  // have no card to land on.
  if (issue.node_key && onJump) {
    return (
      <button
        type="button"
        onClick={() => onJump(issue.node_key!)}
        className={cn(
          "flex w-full items-start gap-2 rounded-[6px] px-2 py-1.5 text-left text-[13px] leading-5 transition-colors hover:bg-muted",
          tone,
        )}
        aria-label={
          t
            ? t("jumpToNode", { key: issue.node_key! })
            : `Jump to step ${issue.node_key}`
        }
      >
        {body}
      </button>
    );
  }
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-[6px] px-2 py-1.5 text-[13px] leading-5",
        tone,
      )}
    >
      {body}
    </div>
  );
}
