"use client";

/**
 * Chrome + layout for the flow builder. Fills the dashboard content
 * area as one column:
 *
 *   editor bar      back · name · status · Canvas/List · Runs · Save · Activate
 *   trigger bar     "Starts when …" + keywords + Change | validation summary
 *   split           canvas or step list  |  step settings panel (340px)
 *
 * Below lg the canvas is unavailable (drag-to-connect with ~9px
 * handles is not a touch workflow): the step list is shown instead,
 * the Canvas / List switch is hidden, and the settings panel becomes
 * a bottom sheet that opens when a step is selected.
 *
 * Owns the UI state the three regions share and the editor context
 * does not: the active view, the selected step, and whether the
 * trigger dialog / bottom sheet is open. Flow data itself lives in
 * `FlowEditorProvider`.
 *
 * View choice persists per-browser via localStorage so a power user
 * who prefers the list isn't fighting the default on every load.
 */

import { useCallback, useEffect, useState } from "react";

import { FlowBuilder, StepSettingsPanel, TriggerBar, TriggerDialog } from "./flow-builder";
import { FlowCanvas } from "./flow-canvas";
import { FlowEditorProvider, useFlowEditor } from "./flow-editor-state";
import { EditorHeader, type EditorView } from "./header";
import { IssueSummaryButton } from "./validation-panel";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import type { FlowRow, FlowNodeRow } from "@/lib/flows/types";

/** Below Tailwind's `lg` the canvas and side panel give way to the
 *  list and the bottom sheet. */
const COMPACT_BREAKPOINT = "(max-width: 1023px)";

const STORAGE_KEY = "wacrm.flowEditor.view";

interface Props {
  initialFlow: FlowRow;
  initialNodes: FlowNodeRow[];
}

export function FlowEditorShell({ initialFlow, initialNodes }: Props) {
  return (
    <FlowEditorProvider initialFlow={initialFlow} initialNodes={initialNodes}>
      <EditorLayout />
    </FlowEditorProvider>
  );
}

function EditorLayout() {
  const { state, requestFlash } = useFlowEditor();

  // Read the persisted choice in the useState initializer. Safe even
  // though this is a client component because the parent page only
  // mounts us AFTER a client-side fetch resolves — there's no SSR
  // pass for this subtree, so no hydration mismatch to worry about.
  const [view, setView] = useState<EditorView>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === "canvas" || saved === "list") return saved;
    } catch {
      // Private browsing / disabled storage — fall through to default.
    }
    return "canvas";
  });

  // We don't render the canvas under the breakpoint regardless of
  // `view` — but `view` itself stays intact so the preference comes
  // back when the window widens again.
  const isCompact = useMatchMedia(COMPACT_BREAKPOINT);
  const effectiveView: EditorView = isCompact ? "list" : view;

  const choose = (next: EditorView) => {
    setView(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  // The bottom sheet can be dismissed without dropping the selection
  // (the card stays highlighted), so it has its own flag.
  const [sheetOpen, setSheetOpen] = useState(false);
  const [triggerOpen, setTriggerOpen] = useState(false);

  const select = useCallback((key: string | null) => {
    setSelectedKey(key);
    setSheetOpen(key !== null);
  }, []);

  const jumpToStep = useCallback(
    (key: string) => {
      select(key);
      requestFlash(key);
    },
    [select, requestFlash],
  );

  const closePanel = useCallback(() => select(null), [select]);

  const selectedNode =
    (selectedKey && state.nodes.find((n) => n.node_key === selectedKey)) ||
    null;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-card dark:bg-background">
      <EditorHeader
        view={effectiveView}
        onViewChange={choose}
        showViewSwitch={!isCompact}
      />
      <TriggerBar onChange={() => setTriggerOpen(true)}>
        <IssueSummaryButton
          onJumpToStep={jumpToStep}
          onOpenTrigger={() => setTriggerOpen(true)}
        />
      </TriggerBar>

      <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="relative flex min-h-0 min-w-0 flex-col">
          {effectiveView === "canvas" ? (
            <FlowCanvas selectedKey={selectedKey} onSelect={select} />
          ) : (
            <FlowBuilder selectedKey={selectedKey} onSelect={select} />
          )}
        </div>
        {!isCompact && (
          <aside className="flex min-h-0 flex-col border-l border-border">
            <StepSettingsPanel
              node={selectedNode}
              onClose={closePanel}
              onRenamed={setSelectedKey}
            />
          </aside>
        )}
      </div>

      {isCompact && (
        <Sheet
          open={sheetOpen && selectedNode !== null}
          onOpenChange={(open) => {
            if (!open) setSheetOpen(false);
          }}
        >
          <SheetContent
            side="bottom"
            className="max-h-[78dvh] gap-0 rounded-t-[16px] border-border bg-card p-0"
          >
            <StepSettingsPanel
              node={selectedNode}
              inSheet
              onClose={closePanel}
              onRenamed={setSelectedKey}
            />
          </SheetContent>
        </Sheet>
      )}

      <TriggerDialog open={triggerOpen} onOpenChange={setTriggerOpen} />
    </div>
  );
}

/**
 * Tiny `useMatchMedia` shim. We could pull in `react-responsive` but
 * this is the only consumer and matchMedia is one of those browser
 * APIs that doesn't need a dependency.
 */
function useMatchMedia(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia(query).matches;
  });
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mql = window.matchMedia(query);
    const handler = (e: MediaQueryListEvent) => setMatches(e.matches);
    mql.addEventListener("change", handler);
    return () => mql.removeEventListener("change", handler);
  }, [query]);
  return matches;
}
