import type { LoomGraph as Graph, LoomNodeState, LoomRunView } from '@wrongstack/webui-protocol';
import {
  Background,
  BackgroundVariant,
  Controls,
  type Edge,
  type Node,
  Position,
  ReactFlow,
  type ReactFlowInstance,
} from '@xyflow/react';
import { useMemo, useRef } from 'react';
import '@xyflow/react/dist/style.css';
import { useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';
import {
  LOOM_EDGE_TYPES,
  LOOM_FIT_OPTIONS,
  LoomStepLabel,
  LoomStepPicker,
  routeAppearance,
  routeLoomEdges,
  showLoomStep,
  stepPosition,
  stepStyle,
  terminalNode,
} from './loom-flow';
import { layoutLoomGraph, shortLabel } from './loom-layout';

const STATE_TINT = {
  pending: 'border',
  running: 'info',
  ok: 'success',
  failed: 'destructive',
  waiting: 'warning',
  skipped: 'border',
} as const satisfies Record<LoomNodeState, Parameters<typeof stepStyle>[0]>;

interface Props {
  graph: Graph;
  /** Absent for a pipeline that is not running (the editor preview). */
  view?: LoomRunView | undefined;
  selected?: string | null | undefined;
  onSelect?: ((node: string | null) => void) | undefined;
  className?: string | undefined;
}

/** A pipeline graph; with a run view, nodes take their state and taken edges light up. */
export function LoomGraph({ graph, view, selected, onSelect, className }: Props) {
  const { t } = useAppTranslation('activity');
  const flow = useRef<ReactFlowInstance | null>(null);
  const layout = useMemo(() => layoutLoomGraph(graph), [graph]);
  const { nodes, edges, steps, fitOptions } = useMemo(() => {
    const definitions = new Map(graph.nodes.map((node) => [node.id, node]));
    const steps: { id: string; label: string }[] = [];
    const flowNodes: Node[] = layout.nodes.map((node) => {
      const def = definitions.get(node.id);
      const state = view?.nodes[node.id];
      const status = view ? t(`loom.node.${state?.state ?? 'pending'}`) : '';
      const attempt = state && state.attempt > 1 ? ` ×${state.attempt}` : '';
      const marker =
        graph.entry === node.id ? t('loom.graph.start', { defaultValue: 'Start' }) : '';
      const label = [
        def?.description && def.description !== node.id
          ? `${def.description} (${node.id})`
          : node.id,
        marker,
        status,
      ]
        .filter(Boolean)
        .join(' · ');
      steps.push({ id: node.id, label });
      return {
        id: node.id,
        position: stepPosition(node),
        sourcePosition: Position.Bottom,
        targetPosition: Position.Top,
        selected: selected === node.id,
        ariaLabel: label,
        data: {
          label: (
            <LoomStepLabel
              id={node.id}
              type={def?.type ?? ''}
              title={def?.description}
              indicator={status ? `${status}${attempt}` : marker}
            />
          ),
        },
        className: selected === node.id ? 'outline-2 outline-offset-2 outline-primary' : '',
        style: stepStyle(STATE_TINT[state?.state ?? 'pending']),
      };
    });
    for (const terminal of layout.terminals) {
      flowNodes.push(
        terminalNode(
          terminal,
          t(terminal.id === 'end.success' ? 'loom.graph.success' : 'loom.graph.failure'),
        ),
      );
    }
    const visible = new Set(flowNodes.map((node) => node.id));
    const routeCounts = new Map<string, number>();
    for (const edge of graph.edges) {
      const key = `${edge.from}->${edge.to}`;
      routeCounts.set(key, (routeCounts.get(key) ?? 0) + 1);
    }
    const flowEdges: Edge[] = graph.edges.flatMap((edge, index) => {
      if (!visible.has(edge.from) || !visible.has(edge.to)) return [];
      const key = `${edge.from}->${edge.to}`;
      // A journal count can't identify which guard won when routes share endpoints.
      const taken = routeCounts.get(key) === 1 ? (view?.edgesTaken[key] ?? 0) : 0;
      const parts = [
        edge.when,
        edge.loopMax !== undefined ? `≤${edge.loopMax}` : '',
        taken > 1 ? `×${taken}` : '',
      ].filter(Boolean);
      return [
        {
          ...routeAppearance(edge.loopMax !== undefined, taken > 0),
          id: `${index}:${edge.from}->${edge.to}`,
          source: edge.from,
          target: edge.to,
          label: shortLabel(parts.join('  ')),
          selectable: false,
          focusable: false,
        },
      ];
    });
    return { nodes: flowNodes, steps, ...routeLoomEdges(flowNodes, flowEdges) };
  }, [graph, layout, view, selected, t]);

  return (
    <div
      className={cn('flex h-full min-h-[280px] w-full flex-col', className)}
      data-testid="loom-graph"
    >
      {onSelect && steps.length ? (
        <div className="flex shrink-0 border-border/60 border-b bg-card p-2">
          <LoomStepPicker
            steps={steps}
            selected={selected}
            onSelect={(id) => {
              onSelect(id);
              showLoomStep(flow.current, id, fitOptions);
            }}
          />
        </div>
      ) : null}
      {nodes.length ? (
        <div className="min-h-[236px] flex-1">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            edgeTypes={LOOM_EDGE_TYPES}
            onInit={(instance) => {
              flow.current = instance;
            }}
            fitView
            minZoom={LOOM_FIT_OPTIONS.minZoom}
            fitViewOptions={fitOptions}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={Boolean(onSelect)}
            deleteKeyCode={null}
            elevateEdgesOnSelect={false}
            proOptions={{ hideAttribution: true }}
            onNodeClick={(_event, node) => {
              if (node.type !== 'output') onSelect?.(node.id);
            }}
            onPaneClick={() => onSelect?.(null)}
            onNodesChange={(changes) => {
              for (const change of changes) {
                if (change.type === 'select' && change.selected) onSelect?.(change.id);
              }
            }}
          >
            <Background variant={BackgroundVariant.Dots} gap={16} size={1} />
            <Controls showInteractive={false} fitViewOptions={fitOptions} />
          </ReactFlow>
        </div>
      ) : (
        <p className="m-auto p-3 text-muted-foreground text-sm">
          {t('loom.graph.empty', { defaultValue: 'No steps to display.' })}
        </p>
      )}
    </div>
  );
}
