"use client"

import {
  Fragment,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { toast } from "sonner"
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Loader2,
  Plus,
  ScrollText,
  Trash2,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import {
  settingsGhostButtonClass,
  settingsPrimaryButtonClass,
} from "@/components/settings/settings-layout"
import type { AutomationStepType } from "@/types"
import { interactivePayloadPreviewText } from "@/lib/whatsapp/interactive"
import {
  childPath,
  insertAt,
  mapAtPath,
  moveAt,
  removeAt,
  type ParentScope,
  type StepPath,
} from "@/lib/automations/builder-tree"
import { cn } from "@/lib/utils"

import {
  KIND_TILE_CLASS,
  ResourcesProvider,
  STEP_GROUPS,
  STEP_META,
  asInteractive,
  blankConfig,
  cid,
  newStepId,
  useResources,
  type AutomationResources,
  type BuilderInitial,
  type BuilderStep,
} from "./automation-builder-shared"
import { StepEditor, TriggerSettings } from "./automation-step-forms"

export type { BuilderInitial, BuilderStep } from "./automation-builder-shared"

type T = ReturnType<typeof useTranslations>

/** What the settings panel is showing: the trigger, or a step by cid. */
type Selection = "trigger" | string

// ------------------------------------------------------------
// Viewport: the settings panel is a side column from `lg` up and a
// bottom sheet below it. Only one of the two is ever mounted, because
// the forms inside hold local draft state.
// ------------------------------------------------------------

const DESKTOP_QUERY = "(min-width: 1024px)"

function subscribeDesktop(onChange: () => void) {
  const mq = window.matchMedia(DESKTOP_QUERY)
  mq.addEventListener("change", onChange)
  return () => mq.removeEventListener("change", onChange)
}

function useIsDesktop(): boolean {
  return useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => true,
  )
}

// ------------------------------------------------------------
// Locate a step (and the path that addresses it) by client id
// ------------------------------------------------------------

interface Located {
  step: BuilderStep
  path: StepPath
  index: number
  total: number
}

function locate(
  steps: BuilderStep[],
  target: string,
  basePath: StepPath = [],
  scope: ParentScope = { kind: "root" },
): Located | null {
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]
    const path = childPath(basePath, scope, i)
    if (step.cid === target) {
      return { step, path, index: i, total: steps.length }
    }
    if (step.branches) {
      for (const branch of ["yes", "no"] as const) {
        const found = locate(step.branches[branch], target, path, {
          kind: "branch",
          parentCid: step.cid,
          branch,
        })
        if (found) return found
      }
    }
  }
  return null
}

// ------------------------------------------------------------
// Main builder component
// ------------------------------------------------------------

export function AutomationBuilder({ initial }: { initial: BuilderInitial }) {
  const router = useRouter()
  const t = useTranslations("Automations.builder")
  const isEditing = !!initial.id
  const isDesktop = useIsDesktop()
  const [state, setState] = useState<BuilderInitial>(initial)
  const [saving, setSaving] = useState(false)
  const [selected, setSelected] = useState<Selection>("trigger")
  const [sheetOpen, setSheetOpen] = useState(false)

  function patchTop<K extends keyof BuilderInitial>(key: K, value: BuilderInitial[K]) {
    setState((s) => ({ ...s, [key]: value }))
  }

  function select(next: Selection) {
    setSelected(next)
    if (!isDesktop) setSheetOpen(true)
  }

  // --- Step tree mutations (immutable) ---

  function updateStep(path: StepPath, updater: (s: BuilderStep) => BuilderStep) {
    setState((s) => ({ ...s, steps: mapAtPath(s.steps, path, updater) }))
  }

  function addStepAt(parent: ParentScope, index: number, type: AutomationStepType) {
    const node: BuilderStep = {
      cid: cid(),
      id: newStepId(),
      step_type: type,
      step_config: blankConfig(type),
      branches: type === "condition" ? { yes: [], no: [] } : undefined,
    }
    setState((s) => ({ ...s, steps: insertAt(s.steps, parent, index, node) }))
    select(node.cid)
  }

  function deleteStepAt(path: StepPath) {
    setState((s) => ({ ...s, steps: removeAt(s.steps, path) }))
    setSelected("trigger")
    setSheetOpen(false)
  }

  function moveStepAt(path: StepPath, direction: -1 | 1) {
    setState((s) => ({ ...s, steps: moveAt(s.steps, path, direction) }))
  }

  async function save() {
    setSaving(true)
    try {
      const payload = {
        name: state.name || t("untitled"),
        description: state.description || null,
        trigger_type: state.trigger_type,
        trigger_config: state.trigger_config,
        is_active: state.is_active,
        steps: toApiSteps(state.steps),
      }

      const res = isEditing
        ? await fetch(`/api/automations/${initial.id}`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
          })
        : await fetch(`/api/automations`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
          })

      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        // If the server blocked activation with validation issues,
        // surface the first concrete problem so the user can fix it
        // without opening DevTools for the full array.
        const firstIssue: { path?: string; message?: string } | undefined =
          body?.issues?.[0]
        if (firstIssue?.message) {
          toast.error(firstIssue.message, {
            description: firstIssue.path ? t("toasts.issueAt", { path: firstIssue.path }) : undefined,
          })
        } else {
          toast.error(body?.error ?? t("toasts.saveFailed"))
        }
        return
      }
      toast.success(isEditing ? t("toasts.saved") : t("toasts.created"))
      if (!isEditing && body?.automation?.id) {
        router.replace(`/automations/${body.automation.id}/edit`)
      }
    } finally {
      setSaving(false)
    }
  }

  // A step can vanish under the selection (deleted, or its condition
  // was); fall back to the trigger rather than showing an empty panel.
  const located = selected === "trigger" ? null : locate(state.steps, selected)
  const activeSelection: Selection = located ? selected : "trigger"

  function renderPanel(inSheet: boolean) {
    const close = () => {
      if (inSheet) setSheetOpen(false)
      else setSelected("trigger")
    }
    if (!located) {
      return (
        <PanelFrame
          icon={Zap}
          tileClass="bg-primary-soft text-primary"
          title={t("trigger")}
          subtitle={t("triggerSettings")}
          onClose={inSheet ? close : undefined}
          footer={
            inSheet ? (
              <Button
                type="button"
                onClick={close}
                className={cn(settingsPrimaryButtonClass, "ml-auto")}
              >
                {t("done")}
              </Button>
            ) : null
          }
        >
          <TriggerSettings
            type={state.trigger_type}
            config={state.trigger_config}
            onTypeChange={(v) => patchTop("trigger_type", v)}
            onConfigChange={(c) => patchTop("trigger_config", c)}
          />
        </PanelFrame>
      )
    }
    const { step, path, index, total } = located
    const meta = STEP_META[step.step_type]
    return (
      <PanelFrame
        icon={meta.icon}
        tileClass={KIND_TILE_CLASS[meta.kind]}
        title={t(`steps.${meta.label}`)}
        subtitle={t("stepSettings")}
        onClose={inSheet ? close : undefined}
        actions={
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={index === 0}
              aria-label={t("moveUp")}
              title={t("moveUp")}
              onClick={() => moveStepAt(path, -1)}
              className="size-8 rounded-[8px] text-muted-foreground"
            >
              <ArrowUp className="size-4" strokeWidth={1.5} />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={index === total - 1}
              aria-label={t("moveDown")}
              title={t("moveDown")}
              onClick={() => moveStepAt(path, 1)}
              className="size-8 rounded-[8px] text-muted-foreground"
            >
              <ArrowDown className="size-4" strokeWidth={1.5} />
            </Button>
          </>
        }
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => deleteStepAt(path)}
              className="h-9 gap-2 rounded-[8px] border-destructive/30 bg-transparent px-3 text-destructive hover:bg-destructive/10 hover:text-destructive dark:border-destructive/30 dark:bg-transparent dark:hover:bg-destructive/10"
            >
              <Trash2 className="size-4" strokeWidth={1.5} />
              {t("removeStep")}
            </Button>
            <Button
              type="button"
              onClick={close}
              className={settingsPrimaryButtonClass}
            >
              {t("done")}
            </Button>
          </>
        }
      >
        <StepEditor
          key={step.cid}
          step={step}
          onChange={(next) => updateStep(path, () => next)}
        />
      </PanelFrame>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-card dark:bg-background">
      {/* Editor bar. One row at every width; below `sm` the buttons keep
          only their icons and the Active chip drops out, so the name
          input gets the room. */}
      <header className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-3 sm:gap-2.5 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => router.push("/automations")}
          className="grid size-9 shrink-0 place-items-center rounded-[8px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          aria-label={t("backToAutomations")}
        >
          <ArrowLeft className="size-4" strokeWidth={1.5} />
        </button>
        <input
          value={state.name}
          onChange={(e) => patchTop("name", e.target.value)}
          placeholder={t("untitled")}
          aria-label={t("nameAria")}
          className="h-9 min-w-0 flex-1 rounded-[8px] border border-transparent bg-transparent px-2 text-[15px] font-medium text-foreground outline-none transition-colors placeholder:text-muted-foreground hover:border-border focus:border-border sm:max-w-[360px] sm:basis-[180px] sm:text-base"
        />
        <span className="hidden flex-1 sm:block" aria-hidden />
        <span className="hidden h-6 items-center gap-1.5 whitespace-nowrap rounded-[6px] border border-border px-2 text-xs text-muted-foreground sm:inline-flex">
          <span
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              state.is_active ? "bg-status-good" : "bg-muted-foreground/50",
            )}
            aria-hidden
          />
          {state.is_active ? t("active") : t("paused")}
        </span>
        <Switch
          checked={state.is_active}
          onCheckedChange={(v) => patchTop("is_active", !!v)}
          aria-label={t("activeAria")}
        />
        {isEditing && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => router.push(`/automations/${initial.id}/logs`)}
            aria-label={t("logs")}
            className={cn(settingsGhostButtonClass, "gap-2 px-2.5 sm:px-3")}
          >
            <ScrollText className="size-4" strokeWidth={1.5} />
            <span className="hidden sm:inline">{t("logs")}</span>
          </Button>
        )}
        <Button
          type="button"
          onClick={save}
          disabled={saving}
          aria-label={isEditing ? t("save") : t("saveDraft")}
          className={cn(settingsPrimaryButtonClass, "gap-2 px-2.5 sm:px-3")}
        >
          {saving ? (
            <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
          ) : (
            <Check className="size-4" strokeWidth={1.5} />
          )}
          <span className="hidden sm:inline">
            {isEditing ? t("save") : t("saveDraft")}
          </span>
        </Button>
      </header>

      <ResourcesProvider>
        <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_340px]">
          {/* Step column */}
          <div className="min-h-0 overflow-y-auto bg-muted/40 px-4 pb-16 pt-5 sm:px-6 sm:pt-7 lg:px-8">
            <div className="mx-auto max-w-[560px]">
              <CardButton
                selected={activeSelection === "trigger"}
                onClick={() => select("trigger")}
                icon={Zap}
                tileClass="bg-primary-soft text-primary"
                title={t(`triggers.${state.trigger_type}.label`)}
                summary={t(`triggers.${state.trigger_type}.hint`)}
                badge={
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {t("trigger")}
                  </span>
                }
              />
              <StepColumn
                steps={state.steps}
                basePath={[]}
                scope={{ kind: "root" }}
                selected={activeSelection}
                onSelect={select}
                addStepAt={addStepAt}
              />
            </div>
          </div>

          {/* Settings panel: side column on desktop */}
          {isDesktop && (
            <aside className="flex min-h-0 flex-col border-l border-border">
              {renderPanel(false)}
            </aside>
          )}
        </div>

        {/* Settings panel: bottom sheet below `lg` */}
        {!isDesktop && (
          <Sheet open={sheetOpen} onOpenChange={(open) => setSheetOpen(open)}>
            <SheetContent
              side="bottom"
              showCloseButton={false}
              className="max-h-[78dvh] gap-0 rounded-t-[16px] bg-card p-0 text-foreground"
            >
              <SheetTitle className="sr-only">
                {located ? t("stepSettings") : t("triggerSettings")}
              </SheetTitle>
              {renderPanel(true)}
            </SheetContent>
          </Sheet>
        )}
      </ResourcesProvider>
    </div>
  )
}

// ------------------------------------------------------------
// Settings panel frame: header / scrolling body / footer
// ------------------------------------------------------------

function PanelFrame({
  icon,
  tileClass,
  title,
  subtitle,
  actions,
  onClose,
  footer,
  children,
}: {
  icon: LucideIcon
  tileClass: string
  title: string
  subtitle: string
  actions?: ReactNode
  /** Set in the bottom sheet only: shows a close button in the header. */
  onClose?: () => void
  footer: ReactNode
  children: ReactNode
}) {
  const tUi = useTranslations("UiPrimitives")
  return (
    <>
      <div className="flex shrink-0 items-center gap-3 border-b border-border px-5 py-4">
        <IconTile icon={icon} className={tileClass} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-foreground">{title}</div>
          <div className="truncate text-[13px] text-muted-foreground">{subtitle}</div>
        </div>
        {actions || onClose ? (
          <div className="flex shrink-0 items-center gap-0.5">
            {actions}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label={tUi("close")}
                className="grid size-8 place-items-center rounded-[8px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" strokeWidth={1.5} />
              </button>
            )}
          </div>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      {footer ? (
        <div className="flex shrink-0 justify-between gap-2 border-t border-border px-5 py-3.5">
          {footer}
        </div>
      ) : null}
    </>
  )
}

// ------------------------------------------------------------
// Step column: cards, joiners, branches
// ------------------------------------------------------------

function IconTile({
  icon: Icon,
  className,
  compact,
}: {
  icon: LucideIcon
  className?: string
  compact?: boolean
}) {
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-[8px] bg-muted",
        compact ? "size-[26px]" : "size-8",
        className,
      )}
    >
      <Icon className="size-4" strokeWidth={1.5} />
    </span>
  )
}

function CardButton({
  selected,
  onClick,
  icon,
  tileClass,
  title,
  summary,
  badge,
  compact,
}: {
  selected: boolean
  onClick: () => void
  icon: LucideIcon
  tileClass: string
  title: string
  summary: string
  badge?: ReactNode
  compact?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        "flex w-full items-center gap-3 rounded-[12px] border bg-card text-left outline-none transition-[border-color,box-shadow] focus-visible:ring-[3px] focus-visible:ring-ring/50",
        compact ? "px-2.5 py-[9px]" : "px-3.5 py-3",
        selected
          ? "border-foreground ring-[3px] ring-foreground/10"
          : "border-border hover:border-foreground/30",
      )}
    >
      <IconTile icon={icon} className={tileClass} compact={compact} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-foreground">
          {title}
        </span>
        {summary ? (
          <span className="block truncate text-[13px] text-muted-foreground">
            {summary}
          </span>
        ) : null}
      </span>
      {badge}
    </button>
  )
}

interface StepColumnProps {
  steps: BuilderStep[]
  /**
   * Path of the step that owns this list — `[]` for the root column,
   * the condition's own path for a branch box. Combined with `scope`
   * by `childPath` to address each child.
   */
  basePath: StepPath
  /** Which bucket this list reads and writes. */
  scope: ParentScope
  selected: Selection
  onSelect: (id: string) => void
  addStepAt: (parent: ParentScope, index: number, type: AutomationStepType) => void
}

function StepColumn({ steps, basePath, scope, ...rest }: StepColumnProps) {
  const t = useTranslations("Automations.builder")
  const resources = useResources()
  const nested = scope.kind === "branch"

  return (
    <>
      {steps.map((step, index) => {
        const meta = STEP_META[step.step_type]
        const path = childPath(basePath, scope, index)
        return (
          <Fragment key={step.cid}>
            {/* The root column hangs off the trigger card, so every step
                gets a joiner above it. A branch box starts with its
                first card, under the "If yes" / "If no" heading. */}
            {(!nested || index > 0) && (
              <Joiner
                compact={nested}
                onPick={(type) => rest.addStepAt(scope, index, type)}
              />
            )}
            <CardButton
              selected={rest.selected === step.cid}
              onClick={() => rest.onSelect(step.cid)}
              icon={meta.icon}
              tileClass={KIND_TILE_CLASS[meta.kind]}
              title={t(`steps.${meta.label}`)}
              summary={previewFor(step, t, resources)}
              compact={nested}
              badge={
                nested ? undefined : (
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                    {index + 1}
                  </span>
                )
              }
            />
            {step.step_type === "condition" && (
              <ConditionBranches step={step} path={path} {...rest} />
            )}
          </Fragment>
        )
      })}

      {/* Trailing "Add step". In the root column it hangs off a plain
          hairline; in a branch box it sits under the last card. */}
      {!nested && (
        <div className="relative h-9" aria-hidden>
          <span className="absolute inset-y-0 left-1/2 w-px bg-foreground/15" />
        </div>
      )}
      <AddStepMenu
        onPick={(type) => rest.addStepAt(scope, steps.length, type)}
        className={cn(
          "flex w-full items-center justify-center gap-2 rounded-[12px] border border-dashed border-foreground/20 text-sm text-muted-foreground outline-none transition-colors hover:border-foreground hover:text-foreground focus-visible:border-foreground focus-visible:text-foreground data-[popup-open]:border-foreground data-[popup-open]:text-foreground",
          nested ? "h-9" : "h-11",
          nested && steps.length > 0 && "mt-2",
        )}
      >
        <Plus className="size-4" strokeWidth={1.5} />
        {t("addStep")}
      </AddStepMenu>
    </>
  )
}

function ConditionBranches({
  step,
  path,
  ...rest
}: {
  step: BuilderStep
  /** The condition's OWN path. Children hang off it, one marker each. */
  path: StepPath
} & Omit<StepColumnProps, "steps" | "basePath" | "scope">) {
  const t = useTranslations("Automations.builder")
  const yes = step.branches?.yes ?? []
  const no = step.branches?.no ?? []
  return (
    // Stack the two boxes until THIS CARD is wide enough for two columns.
    // A viewport breakpoint can't tell: a condition nested in a branch is
    // a fraction of the screen, and splitting it anyway leaves two boxes
    // too narrow to render a step in (issue #474).
    <div className="@container mt-2">
      <div className="grid grid-cols-1 gap-3 @md:grid-cols-2">
        <BranchBox label={t("branches.ifYes")} dotClass="bg-status-good">
          <StepColumn
            {...rest}
            steps={yes}
            basePath={path}
            scope={{ kind: "branch", parentCid: step.cid, branch: "yes" }}
          />
        </BranchBox>
        <BranchBox label={t("branches.ifNo")} dotClass="bg-muted-foreground/50">
          <StepColumn
            {...rest}
            steps={no}
            basePath={path}
            scope={{ kind: "branch", parentCid: step.cid, branch: "no" }}
          />
        </BranchBox>
      </div>
    </div>
  )
}

function BranchBox({
  label,
  dotClass,
  children,
}: {
  label: string
  dotClass: string
  children: ReactNode
}) {
  return (
    <div className="min-w-0 rounded-[12px] border border-dashed border-foreground/20 p-2.5">
      <div className="mx-0.5 mb-2 flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className={cn("size-1.5 shrink-0 rounded-full", dotClass)} aria-hidden />
        {label}
      </div>
      {children}
    </div>
  )
}

/** Hairline between two cards with a round "+" that inserts a step there. */
function Joiner({
  onPick,
  compact,
}: {
  onPick: (t: AutomationStepType) => void
  compact?: boolean
}) {
  const t = useTranslations("Automations.builder")
  return (
    <div
      className={cn(
        "relative flex items-center justify-center",
        compact ? "h-7" : "h-9",
      )}
    >
      <span
        className="absolute inset-y-0 left-1/2 w-px bg-foreground/15"
        aria-hidden
      />
      <AddStepMenu
        onPick={onPick}
        align="center"
        ariaLabel={t("addStepHere")}
        className="relative grid size-[22px] place-items-center rounded-full border border-foreground/20 bg-card text-muted-foreground outline-none transition-colors hover:border-foreground hover:text-foreground focus-visible:border-foreground focus-visible:text-foreground data-[popup-open]:border-foreground data-[popup-open]:text-foreground"
      >
        <Plus className="size-3.5" strokeWidth={1.5} />
      </AddStepMenu>
    </div>
  )
}

/** Menu of every action type, grouped Messages / Contact and chat / Logic. */
function AddStepMenu({
  onPick,
  className,
  ariaLabel,
  align = "start",
  children,
}: {
  onPick: (t: AutomationStepType) => void
  className: string
  ariaLabel?: string
  align?: "start" | "center" | "end"
  children: ReactNode
}) {
  const t = useTranslations("Automations.builder")
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={className} aria-label={ariaLabel}>
        {children}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        className="max-h-80 min-w-56 overflow-y-auto border-border bg-popover"
      >
        {STEP_GROUPS.map((group) => (
          // DropdownMenuLabel throws outside a DropdownMenuGroup (#336).
          <DropdownMenuGroup key={group.kind}>
            <DropdownMenuLabel className="font-normal">
              {t(`groups.${group.kind}`)}
            </DropdownMenuLabel>
            {group.types.map((type) => {
              const Icon = STEP_META[type].icon
              return (
                <DropdownMenuItem key={type} onClick={() => onPick(type)}>
                  <Icon className="size-4" strokeWidth={1.5} />
                  {t(`steps.${STEP_META[type].label}`)}
                </DropdownMenuItem>
              )
            })}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// ------------------------------------------------------------
// One-line summary of a step's config, shown on its card
// ------------------------------------------------------------

function previewFor(step: BuilderStep, t: T, res: AutomationResources): string {
  const cfg = step.step_config
  switch (step.step_type) {
    case "send_message":
      return (cfg.text as string) || t("preview.noText")
    case "send_buttons":
    case "send_list": {
      const preview =
        interactivePayloadPreviewText(asInteractive(cfg)) || t("preview.noBody")
      return cfg.wait_for_reply
        ? t("preview.withWaitForReply", { preview })
        : preview
    }
    case "send_template":
      return (cfg.template_name as string) || t("preview.pickTemplate")
    case "add_tag":
    case "remove_tag": {
      const id = (cfg.tag_id as string) ?? ""
      if (!id) return t("preview.notSetUp")
      return res.tags.find((tag) => tag.id === id)?.name ?? id
    }
    case "assign_conversation": {
      if (cfg.mode !== "specific") return t("config.modes.round_robin")
      const id = (cfg.agent_id as string) ?? ""
      if (!id) return t("preview.notSetUp")
      const member = res.members.find((m) => m.user_id === id)
      return member?.full_name || member?.email || id
    }
    case "update_contact_field": {
      const field = (cfg.field as string) || "name"
      const label =
        field === "name" || field === "email" || field === "company"
          ? t(`fields.${field}`)
          : (res.customFields.find((f) => `custom:${f.id}` === field)?.field_name ?? field)
      const value = (cfg.value as string) ?? ""
      return value ? `${label}: ${value}` : label
    }
    case "create_deal": {
      const title = (cfg.title as string) ?? ""
      if (title) return title
      const pipeline = res.pipelines.find((p) => p.id === cfg.pipeline_id)?.name
      return pipeline ?? t("preview.notSetUp")
    }
    case "wait": {
      const unit = (cfg.unit as string | undefined) ?? ""
      const unitLabel =
        unit === "minutes" || unit === "hours" || unit === "days"
          ? t(`preview.units.${unit}`)
          : unit
      return t("preview.wait", {
        amount: String(cfg.amount ?? "?"),
        unit: unitLabel,
      })
    }
    case "condition": {
      const subject = String(cfg.subject ?? "?")
      const label = ["tag_presence", "contact_field", "message_content", "time_of_day"].includes(subject)
        ? t(`config.subjects.${subject}`)
        : subject
      return t("preview.when", { subject: label })
    }
    case "send_webhook":
      return (cfg.url as string) || t("preview.noUrl")
    case "close_conversation":
      return t("preview.closeConversation")
    default:
      return ""
  }
}

// ------------------------------------------------------------
// Serialize builder tree → API payload (flattened shape)
// ------------------------------------------------------------

interface ApiStep {
  id?: string
  step_type: string
  step_config: Record<string, unknown>
  branches?: { yes?: ApiStep[]; no?: ApiStep[] }
}

export function toApiSteps(steps: BuilderStep[]): ApiStep[] {
  return steps.map((s) => ({
    ...(s.id ? { id: s.id } : {}),
    step_type: s.step_type,
    step_config: s.step_config,
    branches: s.branches
      ? { yes: toApiSteps(s.branches.yes), no: toApiSteps(s.branches.no) }
      : undefined,
  }))
}

/**
 * Convert server-returned step tree (from loadStepsTree) into the
 * builder-local shape with client ids.
 */
export interface ServerStepNode {
  id: string
  step_type: string
  step_config: Record<string, unknown>
  branches: { yes: ServerStepNode[]; no: ServerStepNode[] }
}

export function fromServerSteps(nodes: ServerStepNode[]): BuilderStep[] {
  return nodes.map((n) => ({
    cid: cid(),
    id: n.id,
    step_type: n.step_type as AutomationStepType,
    step_config: n.step_config ?? {},
    branches:
      n.step_type === "condition"
        ? {
            yes: fromServerSteps(n.branches?.yes ?? []),
            no: fromServerSteps(n.branches?.no ?? []),
          }
        : undefined,
  }))
}
