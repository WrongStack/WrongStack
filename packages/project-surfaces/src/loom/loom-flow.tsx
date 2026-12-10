import {
  BaseEdge,
  type Edge,
  type EdgeProps,
  type FitViewOptions,
  MarkerType,
  type Node,
  Position,
  type ReactFlowInstance,
} from '@xyflow/react';
import type { CSSProperties, ReactNode } from 'react';
import { useAppTranslation } from '../lib/i18n';
import { type LaidOutNode, LOOM_STEP_WIDTH, LOOM_TERMINAL_WIDTH } from './loom-layout';

// Long top-to-bottom pipelines need a lower overview zoom without changing step focus.
export const LOOM_FIT_OPTIONS = { padding: 0.18, minZoom: 0.05, maxZoom: 1 };
const RETURN_STEM = 18;
const RETURN_GUTTER = 28;
const RETURN_LANE_GAP = 36;

export function showLoomStep(
  flow: ReactFlowInstance | null,
  id: string | null,
  overview: FitViewOptions,
) {
  if (!flow) return;
  if (!id) {
    void flow.fitView(overview);
    return;
  }
  // Center directly: the selection re-render can replace queued fitView options
  // with the graph's overview options before the queued fit runs.
  const { x, y, width, height } = flow.getNodesBounds([id]);
  if (width > 0 && height > 0) {
    void flow.setCenter(x + width / 2, y + height / 2, { zoom: LOOM_FIT_OPTIONS.maxZoom });
  }
}

function LoomReturnEdge({ sourceX, sourceY, targetX, targetY, data, ...props }: EdgeProps) {
  const laneX =
    typeof data?.['laneX'] === 'number'
      ? data['laneX']
      : Math.max(sourceX, targetX) + LOOM_STEP_WIDTH / 2 + RETURN_GUTTER;
  const below = sourceY + RETURN_STEM;
  const above = targetY - RETURN_STEM;
  const labelOffset = typeof data?.['labelOffset'] === 'number' ? data['labelOffset'] : 0;
  const path = `M ${sourceX} ${sourceY} V ${below} H ${laneX} V ${above} H ${targetX} V ${targetY}`;
  return (
    <BaseEdge
      path={path}
      labelX={labelOffset ? laneX : (laneX + targetX) / 2}
      labelY={Math.min(above + labelOffset, below - 8)}
      style={props.style}
      label={props.label}
      {...(props.labelStyle ? { labelStyle: props.labelStyle } : {})}
      {...(props.labelBgStyle ? { labelBgStyle: props.labelBgStyle } : {})}
      {...(props.labelBgPadding ? { labelBgPadding: props.labelBgPadding } : {})}
      {...(props.markerEnd ? { markerEnd: props.markerEnd } : {})}
    />
  );
}

export const LOOM_EDGE_TYPES = { 'loom-return': LoomReturnEdge };

/** Route upward or same-row links outside the cards crossed by their return span. */
export function routeLoomEdges(
  nodes: Node[],
  edges: Edge[],
): { edges: Edge[]; fitOptions: FitViewOptions } {
  const boxes = nodes.map(({ id, type, position }) => ({
    id,
    y: position.y,
    right: position.x + (type === 'output' ? LOOM_TERMINAL_WIDTH : LOOM_STEP_WIDTH),
  }));
  const byId = new Map(boxes.map((box) => [box.id, box]));
  const returns = edges.flatMap((edge, index) => {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    return source && target && target.y <= source.y
      ? [{ index, top: target.y, bottom: source.y }]
      : [];
  });
  if (!returns.length) return { edges, fitOptions: LOOM_FIT_OPTIONS };

  // Put short returns on the inside. Disjoint spans can share a lane; touching
  // spans cannot, because the path extends past both endpoint rows.
  returns.sort((a, b) => a.bottom - a.top - (b.bottom - b.top) || a.index - b.index);
  const placed: { top: number; bottom: number; laneX: number }[] = [];
  const labelsByRow = new Map<number, number>();
  const routed = [...edges];
  let furthest = -Infinity;
  for (const { index, top, bottom } of returns) {
    const edge = edges[index];
    if (!edge) continue;
    const cardEdge = boxes.reduce(
      (max, box) => (box.y >= top && box.y <= bottom ? Math.max(max, box.right) : max),
      -Infinity,
    );
    const laneX = placed.reduce(
      (x, lane) =>
        lane.top <= bottom + RETURN_STEM && lane.bottom >= top - RETURN_STEM
          ? Math.max(x, lane.laneX + RETURN_LANE_GAP)
          : x,
      cardEdge + RETURN_GUTTER,
    );
    placed.push({ top, bottom, laneX });
    furthest = Math.max(furthest, laneX);
    const labelIndex = labelsByRow.get(top) ?? 0;
    labelsByRow.set(top, labelIndex + 1);
    routed[index] = {
      ...edge,
      data: { ...edge.data, laneX, labelOffset: labelIndex * 20 },
      type: 'loom-return',
    };
  }

  const leftmost = nodes.reduce((min, node) => Math.min(min, node.position.x), Infinity);
  const rightmost = boxes.reduce((max, box) => Math.max(max, box.right), -Infinity);
  const overhang = Math.max(0, furthest - rightmost + RETURN_GUTTER);
  // Reserve only the proportion that the lanes occupy, not their unscaled
  // width in screen pixels (which can exceed a narrow viewport).
  const rightPercent = 5 + (90 * overhang) / (rightmost - leftmost + overhang);
  const fitOptions: FitViewOptions = {
    ...LOOM_FIT_OPTIONS,
    padding: { left: '5%', right: `${rightPercent}%`, top: '24px', bottom: '24px' },
  };
  return { edges: routed, fitOptions };
}

export function stepPosition(node: LaidOutNode) {
  return { x: node.x - LOOM_STEP_WIDTH / 2, y: node.y };
}

export function terminalNode(node: LaidOutNode, label: string): Node {
  const success = node.id === 'end.success';
  return {
    id: node.id,
    type: 'output',
    position: { x: node.x - LOOM_TERMINAL_WIDTH / 2, y: node.y },
    targetPosition: Position.Top,
    selectable: false,
    draggable: false,
    deletable: false,
    focusable: false,
    data: { label },
    style: {
      ...stepStyle(success ? 'success' : 'destructive'),
      width: LOOM_TERMINAL_WIDTH,
      paddingBlock: 5,
      fontWeight: 600,
    },
  };
}

/** Default React Flow nodes set these properties in unlayered CSS. */
export function stepStyle(
  tint: 'info' | 'success' | 'destructive' | 'warning' | 'border' = 'border',
): CSSProperties {
  return {
    width: LOOM_STEP_WIDTH,
    padding: '7px 10px',
    borderRadius: 0,
    border: `2px solid var(--color-${tint})`,
    color: 'var(--color-foreground)',
    backgroundColor:
      tint === 'border'
        ? 'var(--color-card)'
        : `color-mix(in oklab, var(--color-${tint}) 10%, var(--color-card))`,
  };
}

export function routeAppearance(loop: boolean, highlighted: boolean): Partial<Edge> {
  const color = highlighted ? 'var(--color-primary)' : 'var(--color-muted-foreground)';
  return {
    markerEnd: { type: MarkerType.ArrowClosed, color, width: 15, height: 15 },
    labelStyle: { fontSize: 11, fill: 'var(--color-foreground)' },
    labelBgStyle: { fill: 'var(--color-card)' },
    labelBgPadding: [4, 2],
    style: {
      strokeWidth: highlighted ? 2.5 : 1.25,
      stroke: color,
      strokeDasharray: loop ? '6 4' : undefined,
    },
  };
}

export function LoomStepLabel({
  id,
  title,
  type,
  indicator,
}: {
  id: string;
  title?: string | undefined;
  type: string;
  indicator?: ReactNode;
}) {
  const { t } = useAppTranslation('activity');
  return (
    <div title={title && title !== id ? `${title} (${id})` : id} className="min-w-0 text-left">
      <div className="flex min-w-0 items-center justify-between gap-2 text-[10px] text-muted-foreground">
        <span className="min-w-0 truncate">
          {t(`loom.nodeType.${type}`, { defaultValue: type })}
        </span>
        {indicator ? <span className="flex shrink-0 items-center gap-1.5">{indicator}</span> : null}
      </div>
      <div className="truncate font-semibold text-[13px]">{title || id}</div>
      {title && title !== id ? (
        <div className="truncate font-mono text-[10px] text-muted-foreground">{id}</div>
      ) : null}
    </div>
  );
}

export function LoomStepPicker({
  steps,
  selected,
  onSelect,
}: {
  steps: { id: string; label: string }[];
  selected: string | null | undefined;
  onSelect(id: string | null): void;
}) {
  const { t } = useAppTranslation('activity');
  return (
    <label className="flex min-w-0 flex-1 items-center gap-2 text-xs">
      <span className="shrink-0">{t('loom.graph.step', { defaultValue: 'Step' })}</span>
      <select
        className="h-8 min-w-0 flex-1 truncate border border-input bg-background px-2 focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:h-11"
        value={selected ?? ''}
        onChange={(event) => onSelect(event.target.value || null)}
      >
        <option value="">{t('loom.graph.overview', { defaultValue: 'Overview' })}</option>
        {steps.map(({ id, label }) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
