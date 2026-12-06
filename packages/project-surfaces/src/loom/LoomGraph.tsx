import type { LoomGraph as Graph, LoomNodeState, LoomRunView } from '@wrongstack/webui-protocol';
import {
  Background,
  BackgroundVariant,
  Controls,
  type Edge,
  MiniMap,
  type Node,
  Position,
  ReactFlow,
} from '@xyflow/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import '@xyflow/react/dist/style.css';
import { useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';
import { layoutLoomGraph, shortLabel } from './loom-layout';

const STATE_CLASS: Record<LoomNodeState, string> = {
  pending: 'border-border bg-card text-muted-foreground',
  running: 'border-info bg-info/10 text-foreground animate-pulse',
  ok: 'border-success bg-success/10 text-foreground',
  failed: 'border-destructive bg-destructive/10 text-foreground',
  waiting: 'border-warning bg-warning/15 text-foreground',
  skipped: 'border-border bg-muted text-muted-foreground',
};

interface Props {
  graph: Graph;
  /** Absent for a pipeline that is not running (the editor preview). */
  view?: LoomRunView | undefined;
  selected?: string | null | undefined;
  onSelect?: ((node: string) => void) | undefined;
  className?: string | undefined;
}

/** A pipeline graph; with a run view, nodes take their state and taken edges light up. */
export function LoomGraph({ graph, view, selected, onSelect, className }: Props) {
  const { t } = useAppTranslation('activity');
  const wrap = useRef<HTMLDivElement>(null);
  // A MiniMap at its default 200×150 would cover the center of a compact graph
  // and swallow the click that should select the node under it.
  const [roomy, setRoomy] = useState(false);
  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const rect = entry?.contentRect;
      setRoomy(rect !== undefined && rect.width >= 640 && rect.height >= 360);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const { nodes, edges } = useMemo(() => {
    const laid = layoutLoomGraph(graph);
    const types = new Map(graph.nodes.map((n) => [n.id, n.type]));
    const flowNodes: Node[] = laid.nodes.map((n) => {
      const state = view?.nodes[n.id];
      const attempt = state && state.attempt > 1 ? ` ×${state.attempt}` : '';
      return {
        id: n.id,
        position: { x: n.x, y: n.y },
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        data: {
          label: (
            <div className="flex flex-col items-start gap-0.5 text-left">
              <span className="font-medium text-xs">
                {n.id}
                {attempt}
              </span>
              <span className="text-[10px] uppercase tracking-wide opacity-70">
                {types.get(n.id)}
              </span>
            </div>
          ),
        },
        className: cn(
          'rounded-lg border-2 px-3 py-2 shadow-sm',
          STATE_CLASS[state?.state ?? 'pending'],
          selected === n.id && 'ring-2 ring-primary ring-offset-1',
        ),
        style: { width: 170 },
      };
    });
    for (const term of laid.terminals) {
      const success = term.id === 'end.success';
      flowNodes.push({
        id: term.id,
        type: 'output',
        position: { x: term.x, y: term.y },
        targetPosition: Position.Left,
        data: { label: success ? t('loom.graph.success') : t('loom.graph.failure') },
        selectable: false,
        className: cn(
          'rounded-full border px-3 py-1 text-xs',
          success ? 'border-success/60 text-success' : 'border-destructive/60 text-destructive',
        ),
        style: { width: 110 },
      });
    }
    const flowEdges: Edge[] = graph.edges.map((e, i) => {
      const taken = view?.edgesTaken[`${e.from}->${e.to}`] ?? 0;
      const parts = [
        e.when && e.when !== 'else' ? e.when : e.when === 'else' ? 'else' : '',
        e.loopMax !== undefined ? `≤${e.loopMax}` : '',
        taken > 1 ? `×${taken}` : '',
      ].filter(Boolean);
      return {
        id: `${i}:${e.from}->${e.to}`,
        source: e.from,
        target: e.to,
        animated: taken > 0 && view?.status === 'running',
        label: shortLabel(parts.join('  ')),
        labelStyle: { fontSize: 10 },
        labelBgPadding: [4, 2],
        labelBgBorderRadius: 4,
        style: {
          strokeWidth: taken > 0 ? 2.5 : 1.25,
          stroke: taken > 0 ? 'var(--color-primary)' : undefined,
          strokeDasharray: e.loopMax !== undefined ? '6 4' : undefined,
        },
      };
    });
    return { nodes: flowNodes, edges: flowEdges };
  }, [graph, view, selected, t]);

  return (
    <div
      ref={wrap}
      className={cn('h-full min-h-[280px] w-full', className)}
      data-testid="loom-graph"
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        fitView
        nodesDraggable={false}
        nodesConnectable={false}
        // A selected node's lifted edges would cover other nodes and take their clicks.
        elevateEdgesOnSelect={false}
        proOptions={{ hideAttribution: true }}
        onNodeClick={(_event, node) => {
          if (!node.id.startsWith('end.')) onSelect?.(node.id);
        }}
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} />
        <Controls showInteractive={false} />
        {roomy ? <MiniMap pannable zoomable nodeStrokeWidth={2} className="!bg-card/90" /> : null}
      </ReactFlow>
    </div>
  );
}
