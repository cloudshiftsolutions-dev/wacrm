'use client';

/**
 * Canvas view of a flow (xyflow). Left half of the builder's split;
 * the step settings panel on the right is owned by `FlowEditorShell`.
 *
 * What this view does:
 *   - Renders every step as a draggable card with pan + zoom. Drag
 *     positions persist via the editor context (written on dragStop,
 *     not every frame).
 *   - Renders thin bezier edges between steps. Button / list /
 *     condition steps show one row per option, each with its own
 *     source handle, so a branching flow reads as a decision tree.
 *   - Click a card → `onSelect(key)`; the shell opens its settings.
 *     Click the empty canvas → `onSelect(null)`.
 *   - Drag from a source handle to another card → wires that slot's
 *     `next_node_key`.
 *   - Backspace / Delete on the selected card → removes it AND clears
 *     every inbound reference (no dangling arrows). Delete on a
 *     selected edge → clears just that slot.
 *   - "Add step" (top-left) drops a new step at the visible centre
 *     and selects it. Zoom out / in / fit sit bottom-right.
 *   - Runs dagre auto-layout once on mount for flows whose
 *     `position_x` / `position_y` are all zero (pre-canvas and
 *     brand-new flows) — otherwise everything would pile at the
 *     origin.
 *
 * Both views share the same `BuilderState` via `useFlowEditor()` —
 * toggling never resets unsaved edits.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyNodeChanges,
  Background,
  BackgroundVariant,
  Handle,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Node as RfNode,
  type Edge as RfEdge,
  type NodeChange,
  type NodeProps,
  type OnNodeDrag,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Maximize, Minus, Plus } from 'lucide-react';

import { useTranslations } from 'next-intl';

import { cn } from '@/lib/utils';
import {
  applyEdgeConnection,
  deriveCanvasEdges,
  outgoingSlots,
} from '@/lib/flows/edges';
import { autoLayout, shouldAutoLayout } from '@/lib/flows/layout';
import {
  StepTile,
  summarizeNode,
  type BuilderNode,
  type NodeType,
} from './shared';
import { AddStepMenu, entryTagClass } from './flow-builder';
import { useFlowEditor } from './flow-editor-state';

const DELETE_KEYS = ['Backspace', 'Delete'];

// React-Flow node `data` payload — the bits our custom renderer needs.
interface NodeData extends Record<string, unknown> {
  node: BuilderNode;
  isEntry: boolean;
  /** The validator reports an error on this step. */
  hasError: boolean;
  /** Validator's "look here" pulse — rings the card for ~1.6s. */
  isFlashed: boolean;
}

const NODE_WIDTH = 208;
// Header row height; handles for the card itself sit at its centre.
const HEADER_HEIGHT = 46;
// Best-effort heights for dagre — it needs SOMETHING to compute rank
// spacing. A card is its header, an optional 2-line preview, and one
// row per option.
const BODY_HEIGHT = 50;
const SLOT_ROW_HEIGHT = 33;
const NODE_HEIGHT = HEADER_HEIGHT + BODY_HEIGHT;

/** Steps that list their options as rows, one source handle each. */
function hasOptionRows(type: NodeType): boolean {
  return (
    type === 'send_buttons' || type === 'send_list' || type === 'condition'
  );
}

function layoutHeight(node: BuilderNode): number {
  return hasOptionRows(node.node_type)
    ? NODE_HEIGHT + outgoingSlots(node).length * SLOT_ROW_HEIGHT
    : NODE_HEIGHT;
}

// ============================================================
// Custom node — one card per step.
// ============================================================

// xyflow's own handle CSS centres a handle on the edge of its nearest
// positioned ancestor, so each handle lives inside the (relative) row
// it belongs to and needs only its look overridden.
const handleClass =
  '!size-[9px] !min-h-0 !min-w-0 !border-[1.5px] !border-muted-foreground !bg-card';

function FlowNodeCard({ data, selected }: NodeProps) {
  const t = useTranslations('Flows.builder');
  const tSummary = useTranslations('Flows.summary');
  const { node, isEntry, hasError, isFlashed } = data as NodeData;
  const summary = summarizeNode(node, tSummary);
  const slots = outgoingSlots(node);
  const optionRows = hasOptionRows(node.node_type);
  // Start steps are entry-only; nothing ever targets them, so they
  // don't need an incoming handle. Every other type accepts incoming
  // edges (including terminal handoff / end).
  const hasTarget = node.node_type !== 'start';
  return (
    <div
      style={{ width: NODE_WIDTH }}
      title={t(`nodes.${node.node_type}.label`)}
      className={cn(
        'bg-card rounded-[12px] border text-left text-sm transition-[border-color,box-shadow]',
        selected
          ? 'border-foreground ring-foreground/[0.08] ring-[3px]'
          : hasError
            ? 'border-destructive'
            : 'border-border hover:border-foreground/25',
        isFlashed && 'ring-status-warning/60 ring-2'
      )}
    >
      <div className="relative flex items-center gap-2 px-3 py-2.5">
        {hasTarget && (
          <Handle
            type="target"
            position={Position.Left}
            className={handleClass}
          />
        )}
        <StepTile type={node.node_type} size={26} />
        <span className="text-foreground min-w-0 flex-1 truncate font-medium">
          {node.node_key}
        </span>
        {isEntry && <span className={entryTagClass}>{t('badgeEntry')}</span>}
        {!optionRows && slots.length === 1 && (
          <Handle
            type="source"
            id={slots[0].id}
            position={Position.Right}
            className={handleClass}
          />
        )}
      </div>
      {summary && (
        <div className="text-muted-foreground mb-2.5 line-clamp-2 px-3 text-[13px] leading-5 break-words">
          {summary}
        </div>
      )}
      {optionRows &&
        slots.map((slot) => (
          <div
            key={slot.id}
            className="border-border text-foreground relative flex items-center border-t px-3 py-1.5 pr-4 text-[13px] leading-5"
          >
            <span className="truncate" title={slot.label}>
              {slot.label}
            </span>
            <Handle
              type="source"
              id={slot.id}
              position={Position.Right}
              className={handleClass}
            />
          </div>
        ))}
    </div>
  );
}

const NODE_TYPES = { flow: FlowNodeCard };

// Theme the xyflow chrome from app tokens, so nothing of its default
// light/dark palette shows through in either mode.
const FLOW_STYLE = {
  '--xy-background-color': 'transparent',
  '--xy-edge-stroke': 'color-mix(in srgb, var(--foreground) 10%, var(--border))',
  '--xy-edge-stroke-width': '1.5',
  '--xy-edge-stroke-selected': 'var(--foreground)',
  '--xy-connectionline-stroke': 'var(--foreground)',
  '--xy-connectionline-stroke-width': '1.5',
  '--xy-handle-background-color': 'var(--card)',
  '--xy-handle-border-color': 'var(--muted-foreground)',
} as React.CSSProperties;

// ============================================================
// Root canvas
// ============================================================

interface CanvasProps {
  selectedKey: string | null;
  onSelect: (key: string | null) => void;
}

/**
 * Outer wrapper provides the React-Flow context to the inner body,
 * so `useReactFlow()` works from anywhere in `FlowCanvasInner`
 * (notably, the pan-to-flash effect). The split is required because
 * useReactFlow() must be called inside a ReactFlowProvider.
 */
export function FlowCanvas(props: CanvasProps) {
  return (
    <ReactFlowProvider>
      <FlowCanvasInner {...props} />
    </ReactFlowProvider>
  );
}

function FlowCanvasInner({ selectedKey, onSelect }: CanvasProps) {
  const t = useTranslations('Flows.builder');
  const {
    state,
    issues,
    updateNodeConfig,
    updateNodePosition,
    updateNodePositions,
    removeNode,
    flashKey,
  } = useFlowEditor();
  const reactFlow = useReactFlow();
  const builderNodes = state.nodes;
  const entryNodeId = state.entry_node_id;

  const errorKeys = useMemo(
    () =>
      new Set(
        issues
          .filter((i) => i.severity === 'error' && i.node_key)
          .map((i) => i.node_key as string)
      ),
    [issues]
  );

  const autoLayoutPositions = useMemo(() => {
    const canvasEdges = deriveCanvasEdges(builderNodes);

    return shouldAutoLayout(builderNodes)
      ? autoLayout(
          builderNodes.map((n) => ({
            id: n.node_key,
            width: NODE_WIDTH,
            // Real height, or dagre stacks the next card on top of the options.
            height: layoutHeight(n),
          })),
          canvasEdges.map((e) => ({ source: e.source, target: e.target })),
          // Left to right: cards take edges in on the left and send
          // them out on the right.
          { direction: 'LR' }
        )
      : null;
  }, [builderNodes]);

  // If dagre had to place an all-zero flow, persist the generated
  // positions into editor state once. Otherwise the next drag would
  // save only the dragged node and every other node would fall back
  // to (0,0), which feels like nodes teleporting around the canvas.
  const persistedAutoLayoutRef = useRef(false);
  useEffect(() => {
    if (!autoLayoutPositions || persistedAutoLayoutRef.current) return;
    persistedAutoLayoutRef.current = true;
    updateNodePositions(
      Object.fromEntries(
        [...autoLayoutPositions].map(([key, pos]) => [key, pos])
      )
    );
  }, [autoLayoutPositions, updateNodePositions]);

  const derivedRfNodes = useMemo(() => {
    const nodes: RfNode<NodeData>[] = builderNodes.map((n) => {
      const fallback = autoLayoutPositions?.get(n.node_key);
      return {
        id: n.node_key,
        type: 'flow',
        position: {
          x: fallback?.x ?? n.position_x ?? 0,
          y: fallback?.y ?? n.position_y ?? 0,
        },
        // Selection is owned by the shell, so it survives the re-derive
        // that every form keystroke triggers and keeps Delete working.
        selected: n.node_key === selectedKey,
        data: {
          node: n,
          isEntry: n.node_key === entryNodeId,
          hasError: errorKeys.has(n.node_key),
          isFlashed: n.node_key === flashKey,
        },
      };
    });

    return nodes;
  }, [
    builderNodes,
    entryNodeId,
    flashKey,
    autoLayoutPositions,
    selectedKey,
    errorKeys,
  ]);

  const [rfNodes, setRfNodes] = useState<RfNode<NodeData>[]>(derivedRfNodes);

  useEffect(() => {
    setRfNodes(derivedRfNodes);
  }, [derivedRfNodes]);

  const rfEdges = useMemo(() => {
    // No edge labels: option rows on the card name each branch, and
    // the handle an edge leaves from sits on its row.
    const rfEdges: RfEdge[] = deriveCanvasEdges(builderNodes).map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle,
      // The selected step's outgoing edges read in the foreground
      // colour; the rest take --xy-edge-stroke (see FLOW_STYLE).
      style:
        e.source === selectedKey ? { stroke: 'var(--foreground)' } : undefined,
      zIndex: e.source === selectedKey ? 1 : 0,
    }));

    return rfEdges;
  }, [builderNodes, selectedKey]);

  const handleNodesChange = useCallback(
    (changes: NodeChange<RfNode<NodeData>>[]) => {
      setRfNodes((nodes) => applyNodeChanges(changes, nodes));
    },
    []
  );

  // Drag-to-position: React-Flow tracks the visual drag internally and
  // fires this once on release. We write the final coordinate back to
  // the editor context (which flips `dirty`); save then ships the new
  // positions in the existing PUT /api/flows/[id] body.
  const handleNodeDragStop = useCallback<OnNodeDrag<RfNode<NodeData>>>(
    (_event, node) => {
      updateNodePosition(node.id, node.position.x, node.position.y);
    },
    [updateNodePosition]
  );

  // Pan to the flashed node when the validation summary requests one.
  // Animate over 400ms; landing zoom is whatever the user already has
  // (don't force a zoom reset — that would be jarring mid-edit).
  useEffect(() => {
    if (!flashKey) return;
    const node = builderNodes.find((n) => n.node_key === flashKey);
    if (!node) return;
    const x = (node.position_x ?? 0) + NODE_WIDTH / 2;
    const y = (node.position_y ?? 0) + NODE_HEIGHT / 2;
    reactFlow.setCenter(x, y, {
      zoom: reactFlow.getZoom(),
      duration: 400,
    });
  }, [flashKey, builderNodes, reactFlow]);

  const handleNodeClick = useCallback(
    (_event: React.MouseEvent, node: RfNode<NodeData>) => {
      onSelect(node.id);
    },
    [onSelect]
  );

  const handlePaneClick = useCallback(() => onSelect(null), [onSelect]);

  // Drag-to-connect: React-Flow fires onConnect when the user drops a
  // handle drag onto a target handle. We look up the source node,
  // compute the right config patch via applyEdgeConnection (matches
  // the same slot scheme as deriveCanvasEdges), and dispatch via
  // updateNodeConfig. The resulting state change re-derives edges on
  // the next render — no need to maintain a separate edge list.
  const handleConnect = useCallback(
    (connection: Connection) => {
      if (
        !connection.source ||
        !connection.target ||
        !connection.sourceHandle
      ) {
        return;
      }
      const sourceNode = builderNodes.find(
        (n) => n.node_key === connection.source
      );
      if (!sourceNode) return;
      // Self-loops are a footgun (a button whose target is its own
      // node = infinite reprompt). Reject silently — the user can
      // still wire one via the per-step dropdown if they really want.
      if (connection.source === connection.target) return;
      const patch = applyEdgeConnection(
        sourceNode,
        connection.sourceHandle,
        connection.target
      );
      if (patch) updateNodeConfig(connection.source, patch);
    },
    [builderNodes, updateNodeConfig]
  );

  // Keyboard delete (Backspace / Delete). React-Flow fires this with
  // the set of deleted-node objects; we route each through the editor
  // context's removeNode (which also unlinks inbound references so no
  // dangling arrows survive) and clear the selection if it went.
  const handleNodesDelete = useCallback(
    (deleted: RfNode<NodeData>[]) => {
      for (const n of deleted) {
        removeNode(n.id);
        if (selectedKey === n.id) onSelect(null);
      }
    },
    [removeNode, selectedKey, onSelect]
  );

  // Edge delete: clear the source node's slot rather than removing
  // anything. Edges are derived from configs, so the only way to
  // "delete" one is to null out its underlying next_node_key.
  const handleEdgesDelete = useCallback(
    (deleted: RfEdge[]) => {
      for (const e of deleted) {
        if (!e.sourceHandle) continue;
        const sourceNode = builderNodes.find((n) => n.node_key === e.source);
        if (!sourceNode) continue;
        const patch = applyEdgeConnection(sourceNode, e.sourceHandle, '');
        if (patch) updateNodeConfig(e.source, patch);
      }
    },
    [builderNodes, updateNodeConfig]
  );

  // True while the last pointer press or focus landed inside the canvas.
  const wrapRef = useRef<HTMLDivElement>(null);
  const [canvasActive, setCanvasActive] = useState(false);
  useEffect(() => {
    const track = (e: Event) => {
      const inside = !!wrapRef.current?.contains(e.target as Node | null);
      setCanvasActive(inside);
    };
    document.addEventListener('pointerdown', track, true);
    document.addEventListener('focusin', track, true);
    return () => {
      document.removeEventListener('pointerdown', track, true);
      document.removeEventListener('focusin', track, true);
    };
  }, []);

  if (rfNodes.length === 0) {
    return (
      <div className="bg-card-2 dark:bg-background text-muted-foreground absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm">
        <p>{t('noNodesYet')}</p>
        <CanvasAddStepButton onAdded={onSelect} />
      </div>
    );
  }

  return (
    <div
      ref={wrapRef}
      className="bg-card-2 dark:bg-background absolute inset-0 overflow-hidden"
    >
      <ReactFlow
        nodes={rfNodes}
        edges={rfEdges}
        nodeTypes={NODE_TYPES}
        style={FLOW_STYLE}
        fitView
        fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
        proOptions={{ hideAttribution: true }}
        onNodesChange={handleNodesChange}
        onNodeDragStop={handleNodeDragStop}
        onNodeClick={handleNodeClick}
        onPaneClick={handlePaneClick}
        onConnect={handleConnect}
        onNodesDelete={handleNodesDelete}
        onEdgesDelete={handleEdgesDelete}
        // Default is "Backspace" only — accept both so Mac users
        // hitting Delete (Fn+Backspace) get the same behavior.
        // Only while the canvas itself was the last thing clicked or
        // focused: a Backspace pressed on a settings-panel button must
        // not delete the selected step.
        deleteKeyCode={canvasActive ? DELETE_KEYS : null}
        // Selection follows clicks (onNodeClick), not drags.
        selectNodesOnDrag={false}
        nodesConnectable={true}
        edgesFocusable={true}
        elementsSelectable={true}
        // Lower default min/max zoom than the lib's defaults; the
        // cards already truncate their preview at a reasonable size,
        // so we don't need to zoom past 1.5x.
        minZoom={0.2}
        maxZoom={1.5}
      >
        {/* Dotted backdrop in the border token, so it follows the theme. */}
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1.5}
          color="var(--border)"
        />
        <Panel position="top-left" className="!m-4">
          <CanvasAddStepButton onAdded={onSelect} />
        </Panel>
        <Panel position="bottom-right" className="!m-4">
          <div className="border-border bg-card flex overflow-hidden rounded-[8px] border">
            <ZoomButton
              label={t('zoomOut')}
              onClick={() => void reactFlow.zoomOut({ duration: 150 })}
            >
              <Minus className="size-4" strokeWidth={1.5} />
            </ZoomButton>
            <ZoomButton
              label={t('zoomIn')}
              onClick={() => void reactFlow.zoomIn({ duration: 150 })}
            >
              <Plus className="size-4" strokeWidth={1.5} />
            </ZoomButton>
            <ZoomButton
              label={t('fitView')}
              onClick={() =>
                void reactFlow.fitView({
                  padding: 0.2,
                  maxZoom: 1,
                  duration: 200,
                })
              }
            >
              <Maximize className="size-4" strokeWidth={1.5} />
            </ZoomButton>
          </div>
        </Panel>
      </ReactFlow>
    </div>
  );
}

function ZoomButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="border-border text-muted-foreground hover:bg-muted hover:text-foreground grid size-8 place-items-center transition-colors [&+&]:border-l"
    >
      {children}
    </button>
  );
}

// ============================================================
// Canvas "Add step" — the shared step-type menu, but the new step is
// dropped at the centre of the visible viewport and selected.
// ============================================================

function CanvasAddStepButton({ onAdded }: { onAdded: (key: string) => void }) {
  const t = useTranslations('Flows.builder');
  const reactFlow = useReactFlow();
  const { addNode, updateNodePosition } = useFlowEditor();

  const handleAdd = (type: NodeType) => {
    const key = addNode(type);
    onAdded(key);
    // Place the new step at the visible canvas centre. If the
    // .react-flow root isn't mounted (empty canvas, test envs),
    // addNode's default (0, 0) is the fallback and the user can drag
    // the card into view.
    const root = document.querySelector('.react-flow') as HTMLElement | null;
    if (!root) return;
    const rect = root.getBoundingClientRect();
    const center = reactFlow.screenToFlowPosition({
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    });
    updateNodePosition(
      key,
      center.x - NODE_WIDTH / 2,
      center.y - NODE_HEIGHT / 2
    );
  };

  return (
    <AddStepMenu
      onAdd={handleAdd}
      triggerClassName="border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground inline-flex h-9 w-auto items-center gap-2 rounded-[8px] border px-3 text-sm transition-colors"
    >
      <Plus className="size-4" strokeWidth={1.5} />
      {t('addNode')}
    </AddStepMenu>
  );
}
