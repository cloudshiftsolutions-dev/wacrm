'use client';

/**
 * Flow builder pieces that are not the canvas:
 *
 *   - `FlowBuilder`      — the list view: one card per step plus a
 *                          dashed "Add step" button. Selecting a card
 *                          opens its settings (panel on desktop,
 *                          bottom sheet below lg).
 *   - `StepSettingsPanel`— header / form / footer for the selected
 *                          step. Shared by the desktop side panel and
 *                          the bottom sheet, and by both views.
 *   - `TriggerBar`       — "Starts when …" pill, keyword pills, and
 *                          the Change button; the right slot holds
 *                          the validation summary.
 *   - `TriggerDialog`    — trigger type, keywords and entry step,
 *                          edited as a draft and applied on Save.
 *   - `AddStepMenu`      — the step-type menu behind every "Add step"
 *                          control (list, canvas, empty states).
 *
 * State lives in the shared `useFlowEditor()` context — toggling
 * Canvas ⇄ List never loses edits. Which step is selected is owned by
 * `FlowEditorShell` and passed in, so the canvas, the list and the
 * settings panel always agree.
 */

import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown, ChevronUp, Plus, Trash2, Zap } from 'lucide-react';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SheetTitle } from '@/components/ui/sheet';
import {
  settingsGhostButtonClass,
  settingsInputClass,
  settingsPrimaryButtonClass,
} from '@/components/settings/settings-layout';
import { cn } from '@/lib/utils';
import {
  validateFlowForActivation,
  type ValidationIssue,
} from '@/lib/flows/validate';
import {
  StepTile,
  groupNodeTypesByCategory,
  slugify,
  type BuilderNode,
  type NodeType,
} from './shared';
import { NodeConfigForm } from './forms/node-config-form';
import {
  fieldHintClass,
  fieldLabelClass,
  fieldSelectClass,
  NodeKeySelect,
} from './forms/fields';
import { IssueLine } from './validation-panel';
import { useFlowEditor, type BuilderState } from './flow-editor-state';

/** Outlined "Entry" tag — the one accent on a step card. */
export const entryTagClass =
  'shrink-0 rounded-[5px] border border-primary/40 px-[5px] text-[11px] leading-4 text-primary';

// ============================================================
// List view
// ============================================================

/** Option count shown after the type on a list card. */
function optionCount(node: BuilderNode): number | null {
  const cfg = node.config;
  if (node.node_type === 'send_buttons') {
    return Array.isArray(cfg.buttons) ? cfg.buttons.length : 0;
  }
  if (node.node_type === 'send_list') {
    const sections = Array.isArray(cfg.sections)
      ? (cfg.sections as Array<Record<string, unknown>>)
      : [];
    return sections.reduce<number>(
      (sum, s) => sum + (Array.isArray(s.rows) ? s.rows.length : 0),
      0
    );
  }
  return null;
}

export function FlowBuilder({
  selectedKey,
  onSelect,
}: {
  selectedKey: string | null;
  onSelect: (key: string) => void;
}) {
  const t = useTranslations('Flows.builder');
  const tSummary = useTranslations('Flows.summary');
  const { state, issues, flashKey, addNode } = useFlowEditor();

  // Scroll the flashed card into view when the validation summary
  // jumps to a step. The flash itself auto-clears in the context.
  const nodeRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const setNodeRef = useCallback(
    (key: string) => (el: HTMLButtonElement | null) => {
      if (el) nodeRefs.current.set(key, el);
      else nodeRefs.current.delete(key);
    },
    []
  );
  useEffect(() => {
    if (!flashKey) return;
    requestAnimationFrame(() => {
      nodeRefs.current
        .get(flashKey)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }, [flashKey]);

  const handleAdd = useCallback(
    (type: NodeType) => onSelect(addNode(type)),
    [addNode, onSelect]
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-10">
      <div className="mx-auto flex max-w-[640px] flex-col gap-2">
        {state.nodes.length === 0 && (
          <div className="border-border text-muted-foreground rounded-[12px] border border-dashed px-6 py-10 text-center text-sm">
            {t.rich('nodesEmpty', {
              strong: (chunks) => (
                <span className="text-foreground font-medium">{chunks}</span>
              ),
            })}
          </div>
        )}
        {state.nodes.map((node) => {
          const nodeIssues = issues.filter(
            (i) => i.scope === 'node' && i.node_key === node.node_key
          );
          const firstIssue =
            nodeIssues.find((i) => i.severity === 'error') ?? nodeIssues[0];
          const hasError = nodeIssues.some((i) => i.severity === 'error');
          const count = optionCount(node);
          const selected = selectedKey === node.node_key;
          return (
            <button
              key={node.node_key}
              ref={setNodeRef(node.node_key)}
              type="button"
              onClick={() => onSelect(node.node_key)}
              aria-pressed={selected}
              className={cn(
                'bg-card flex w-full items-center gap-3 rounded-[12px] border px-3.5 py-3 text-left transition-[border-color,box-shadow]',
                selected
                  ? 'border-foreground ring-foreground/[0.08] ring-[3px]'
                  : hasError
                    ? 'border-destructive'
                    : 'border-border hover:border-foreground/25',
                flashKey === node.node_key &&
                  'ring-status-warning/60 ring-2'
              )}
            >
              <StepTile type={node.node_type} />
              <span className="min-w-0 flex-1">
                <span className="text-foreground block truncate text-sm font-medium">
                  {node.node_key}
                </span>
                <span className="text-muted-foreground block truncate text-[13px]">
                  {t(`nodes.${node.node_type}.label`)}
                  {count !== null && ` · ${tSummary('options', { count })}`}
                </span>
                {firstIssue && (
                  <span
                    className={cn(
                      'mt-0.5 block truncate text-[13px]',
                      firstIssue.severity === 'error'
                        ? 'text-destructive'
                        : 'text-status-warning'
                    )}
                  >
                    {firstIssue.message}
                  </span>
                )}
              </span>
              {state.entry_node_id === node.node_key && (
                <span className="border-border text-muted-foreground inline-flex h-6 shrink-0 items-center rounded-[6px] border px-2 text-xs">
                  {t('badgeEntry')}
                </span>
              )}
            </button>
          );
        })}
        <AddStepMenu onAdd={handleAdd} align="center" triggerClassName="block w-full">
          <span className="border-border text-muted-foreground hover:border-foreground hover:text-foreground mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-[12px] border border-dashed text-sm transition-colors">
            <Plus className="size-4" strokeWidth={1.5} />
            {t('addNode')}
          </span>
        </AddStepMenu>
      </div>
    </div>
  );
}

// ============================================================
// Step settings panel
// ============================================================

export function StepSettingsPanel({
  node,
  inSheet = false,
  onClose,
  onRenamed,
}: {
  node: BuilderNode | null;
  /** Rendered inside the bottom sheet: the title becomes the sheet's
   *  accessible title and leaves room for its close button. */
  inSheet?: boolean;
  /** "Done" and after "Remove". */
  onClose: () => void;
  /** The step key was edited under "Show advanced". */
  onRenamed: (key: string) => void;
}) {
  const t = useTranslations('Flows.builder');
  const {
    state,
    setState,
    issues,
    updateNode,
    updateNodeConfig,
    removeNode,
  } = useFlowEditor();
  const [showAdvanced, setShowAdvanced] = useState(false);

  if (!node) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
        <p className="text-foreground text-sm font-medium">
          {t('noNodeSelected')}
        </p>
        <p className="text-muted-foreground mt-1 text-[13px]">
          {t('noNodeDesc')}
        </p>
      </div>
    );
  }

  const key = node.node_key;
  const isEntry = state.entry_node_id === key;
  const nodeIssues = issues.filter(
    (i) => i.scope === 'node' && i.node_key === key
  );
  const hasReplyIds =
    node.node_type === 'send_buttons' || node.node_type === 'send_list';
  const titleClass = 'text-foreground block truncate text-sm font-medium';

  return (
    <>
      <div
        className={cn(
          'border-border flex flex-none items-center gap-3 border-b px-5 py-4',
          inSheet && 'pr-14'
        )}
      >
        <StepTile type={node.node_type} />
        <div className="min-w-0 flex-1">
          {inSheet ? (
            <SheetTitle className={titleClass}>{key}</SheetTitle>
          ) : (
            <span className={titleClass}>{key}</span>
          )}
          <span className="text-muted-foreground block truncate text-[13px]">
            {t(`nodes.${node.node_type}.label`)}
          </span>
        </div>
        {isEntry && <span className={entryTagClass}>{t('badgeEntry')}</span>}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        {nodeIssues.length > 0 && (
          <div className="border-border mb-4 flex flex-col rounded-[8px] border py-1">
            {nodeIssues.map((i, ix) => (
              <IssueLine key={ix} issue={i} hideKey />
            ))}
          </div>
        )}

        <div className="flex flex-col gap-4">
          <NodeConfigForm
            node={node}
            allNodes={state.nodes}
            showAdvanced={showAdvanced}
            onUpdateConfig={(patch) => updateNodeConfig(key, patch)}
          />
        </div>

        <div className="border-border mt-5 flex flex-col items-start gap-3 border-t pt-4">
          {!isEntry && (
            <button
              type="button"
              onClick={() => setState((s) => ({ ...s, entry_node_id: key }))}
              className={cn(settingsGhostButtonClass, 'text-sm')}
            >
              {t('setAsEntry')}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            aria-expanded={showAdvanced}
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-[13px]"
          >
            {showAdvanced ? (
              <ChevronUp className="size-4" strokeWidth={1.5} />
            ) : (
              <ChevronDown className="size-4" strokeWidth={1.5} />
            )}
            {showAdvanced ? t('hideAdvanced') : t('showAdvanced')}
          </button>
          {showAdvanced && (
            <div className="w-full">
              <label className={fieldLabelClass}>{t('nodeKeyLabel')}</label>
              <Input
                value={key}
                onChange={(e) => {
                  const next = slugify(e.target.value, key);
                  if (next === key) return;
                  updateNode(key, { node_key: next });
                  onRenamed(next);
                }}
                className={cn(settingsInputClass, 'font-mono')}
              />
              {hasReplyIds && (
                <p className={fieldHintClass}>{t('replyIdsHint')}</p>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="border-border flex flex-none justify-between gap-2 border-t px-5 py-3.5">
        <button
          type="button"
          onClick={() => {
            removeNode(key);
            onClose();
          }}
          className="border-destructive/30 text-destructive hover:bg-destructive/10 inline-flex h-9 items-center gap-2 rounded-[8px] border px-3 text-sm transition-colors"
        >
          <Trash2 className="size-4" strokeWidth={1.5} />
          {t('remove')}
        </button>
        <button
          type="button"
          onClick={onClose}
          className={cn(settingsPrimaryButtonClass, 'text-sm')}
        >
          {t('done')}
        </button>
      </div>
    </>
  );
}

// ============================================================
// Trigger bar
// ============================================================

function keywordsOf(config: Record<string, unknown>): string[] {
  return Array.isArray(config.keywords) ? (config.keywords as string[]) : [];
}

const pillClass =
  'bg-muted inline-flex h-[26px] max-w-full items-center gap-1.5 rounded-[6px] px-2 text-[13px]';

export function TriggerBar({
  onChange,
  children,
}: {
  /** Open the trigger dialog. */
  onChange: () => void;
  /** Right slot — the validation summary. */
  children?: ReactNode;
}) {
  const t = useTranslations('Flows.builder');
  const { state } = useFlowEditor();
  const keywords = keywordsOf(state.trigger_config);
  const label =
    state.trigger_type === 'keyword'
      ? t('startsKeyword')
      : state.trigger_type === 'first_inbound_message'
        ? t('startsFirstInbound')
        : t('startsManual');
  return (
    <div className="border-border text-muted-foreground flex flex-none flex-wrap items-center gap-x-2.5 gap-y-2 border-b px-4 py-2.5 text-[13px] sm:px-6 lg:px-8">
      <span className={cn(pillClass, 'text-foreground')}>
        <Zap className="size-4 shrink-0" strokeWidth={1.5} />
        <span className="truncate">{label}</span>
      </span>
      {state.trigger_type === 'keyword' &&
        (keywords.length > 0 ? (
          keywords.map((k, i) => (
            <span
              key={`${k}-${i}`}
              className={cn(pillClass, 'text-foreground font-mono')}
            >
              <span className="truncate">{k}</span>
            </span>
          ))
        ) : (
          <span className="text-status-warning">{t('noKeywords')}</span>
        ))}
      <button
        type="button"
        onClick={onChange}
        className={cn(settingsGhostButtonClass, 'h-7 text-[13px]')}
      >
        {t('changeTrigger')}
      </button>
      {children && (
        <div className="ml-auto flex min-w-0 max-w-full">{children}</div>
      )}
    </div>
  );
}

// ============================================================
// Trigger dialog
// ============================================================

export function TriggerDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-border bg-card max-h-[calc(100dvh-32px)] gap-0 overflow-y-auto rounded-[14px] border p-6 ring-0 sm:max-w-[440px]">
        {/* Mounted per open, so the draft always starts from the
            flow's current trigger. */}
        {open && <TriggerForm onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function parseKeywords(draft: string): string[] {
  return draft
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
}

/**
 * Trigger type + keywords + entry step, held as a local draft. The
 * keyword field is free text (commas and trailing spaces survive
 * while typing — issue #234) and is parsed once, on Save.
 */
function TriggerForm({ onClose }: { onClose: () => void }) {
  const t = useTranslations('Flows.builder');
  const { state, setState } = useFlowEditor();
  const [type, setType] = useState<BuilderState['trigger_type']>(
    state.trigger_type
  );
  const [keywordsDraft, setKeywordsDraft] = useState(() =>
    keywordsOf(state.trigger_config).join(', ')
  );
  const [entry, setEntry] = useState<string | null>(state.entry_node_id);

  // Same reset rule as before the redesign: switching type starts the
  // trigger config over; staying on the type keeps its other fields.
  const draftConfig = useMemo<Record<string, unknown>>(() => {
    const base = type === state.trigger_type ? state.trigger_config : {};
    return type === 'keyword'
      ? { ...base, keywords: parseKeywords(keywordsDraft) }
      : base;
  }, [type, keywordsDraft, state.trigger_type, state.trigger_config]);

  // Trigger issues for the draft, so the dialog reports on what Save
  // would apply rather than on the last applied trigger.
  const triggerIssues = useMemo<ValidationIssue[]>(
    () =>
      validateFlowForActivation(
        {
          name: state.name,
          trigger_type: type,
          trigger_config: draftConfig,
          entry_node_id: entry,
        },
        state.nodes
      ).filter((i) => i.scope === 'trigger'),
    [state.name, state.nodes, type, draftConfig, entry]
  );

  const apply = () => {
    const changed =
      type !== state.trigger_type ||
      entry !== state.entry_node_id ||
      JSON.stringify(draftConfig) !== JSON.stringify(state.trigger_config);
    if (changed) {
      setState((s) => ({
        ...s,
        trigger_type: type,
        trigger_config: draftConfig,
        entry_node_id: entry,
      }));
    }
    onClose();
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <DialogTitle className="text-base leading-6 font-medium">
        {t('triggerDialogTitle')}
      </DialogTitle>
      <DialogDescription className="mt-1.5 mb-[18px]">
        {t('triggerDialogDesc')}
      </DialogDescription>
      <div className="flex flex-col gap-4">
        <Select
          value={type}
          onValueChange={(v) => setType(v as BuilderState['trigger_type'])}
        >
          <SelectTrigger className={fieldSelectClass} aria-label={t('whenLabel')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="keyword">{t('triggerKeywordTitle')}</SelectItem>
            <SelectItem value="first_inbound_message">
              {t('triggerFirstInboundTitle')}
            </SelectItem>
            <SelectItem value="manual">{t('triggerManualTitle')}</SelectItem>
          </SelectContent>
        </Select>
        {type === 'keyword' && (
          <div>
            <label className={fieldLabelClass}>{t('keywordsLabel')}</label>
            <Input
              value={keywordsDraft}
              onChange={(e) => setKeywordsDraft(e.target.value)}
              placeholder={t('keywordsPlaceholder')}
              className={cn(settingsInputClass, 'font-mono')}
            />
          </div>
        )}
        {state.nodes.length > 0 && (
          <div>
            <label className={fieldLabelClass}>{t('entryStepLabel')}</label>
            <NodeKeySelect
              value={entry}
              nodes={state.nodes}
              onChange={setEntry}
              placeholder={t('entryNodePlaceholder')}
            />
          </div>
        )}
        {triggerIssues.length > 0 && (
          <div className="border-border flex flex-col rounded-[8px] border py-1">
            {triggerIssues.map((i, ix) => (
              <IssueLine key={ix} issue={i} />
            ))}
          </div>
        )}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className={cn(settingsGhostButtonClass, 'text-sm')}
        >
          {t('cancel')}
        </button>
        <button
          type="submit"
          className={cn(settingsPrimaryButtonClass, 'text-sm')}
        >
          {t('saveTrigger')}
        </button>
      </div>
    </form>
  );
}

// ============================================================
// Add-step menu
// ============================================================

const ADD_STEP_TYPES: NodeType[] = [
  'start',
  'send_buttons',
  'send_list',
  'send_message',
  'send_media',
  'collect_input',
  'condition',
  'set_tag',
  'handoff',
  'end',
];

export function AddStepMenu({
  onAdd,
  children,
  align = 'start',
  triggerClassName,
}: {
  onAdd: (type: NodeType) => void;
  /** Trigger contents; the trigger itself is the menu's button. */
  children: ReactNode;
  align?: 'start' | 'center' | 'end';
  triggerClassName?: string;
}) {
  const t = useTranslations('Flows.builder');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn('text-left outline-none', triggerClassName)}
        aria-label={t('addNode')}
      >
        {children}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-[268px] p-1.5">
        {groupNodeTypesByCategory(ADD_STEP_TYPES).map((group, i) => (
          // DropdownMenuGroup (base-ui Menu.Group) is REQUIRED: the
          // DropdownMenuLabel below is base-ui's Menu.GroupLabel, which
          // throws at render without a Menu.Group ancestor. A plain <div>
          // here crashed the page when this menu opened (issue #336).
          <Fragment key={group.id}>
            {i > 0 && <DropdownMenuSeparator />}
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-muted-foreground px-2 py-1.5 text-xs font-normal">
                {t(`categories.${group.id}`)}
              </DropdownMenuLabel>
              {group.types.map((type) => (
                <DropdownMenuItem
                  key={type}
                  onClick={() => onAdd(type)}
                  className="gap-3 py-2"
                >
                  <StepTile type={type} size={28} />
                  <span className="flex min-w-0 flex-col">
                    <span className="text-popover-foreground text-sm font-medium">
                      {t(`nodes.${type}.label`)}
                    </span>
                    <span className="text-muted-foreground text-xs">
                      {t(`nodes.${type}.blurb`)}
                    </span>
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
