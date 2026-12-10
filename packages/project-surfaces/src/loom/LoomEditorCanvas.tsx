import type { EditModel } from '@wrongstack/loom/edit';
import type { LoomGraph } from '@wrongstack/webui-protocol';
import {
  Background,
  BackgroundVariant,
  Controls,
  type Edge,
  type Node,
  type NodeChangeset,
  Position,
  ReactFlow,
  type ReactFlowInstance,
} from '@xyflow/react';
import { useMemo, useRef, useState } from 'react';
import '@xyflow/react/dist/style.css';
import { useAppTranslation } from '../lib/i18n';
import { Button } from '../ui/button';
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

export type CanvasSelection = { kind: 'node'; id: string } | { kind: 'edge'; index: number } | null;

interface Props {
  model: EditModel;
  selection: CanvasSelection;
  onSelect(selection: CanvasSelection): void;
  onConnect(from: string, to: string): void;
  onDelete(nodes: string[], edges: number[]): void;
  problems: Map<string, 'error' | 'warning'>;
  readOnly: boolean;
}

function graphOf(model: EditModel): LoomGraph {
  return {
    entry: model.entry ?? Object.keys(model.nodes)[0] ?? '',
    nodes: Object.entries(model.nodes).map(([id, def]) => ({ id, type: String(def['type']) })),
    edges: model.edges.map((e) => ({
      from: e.from,
      to: e.to,
      ...(e.when ? { when: e.when } : {}),
      ...(e.loop ? { loopMax: e.loop.max } : {}),
    })),
  };
}

/** Drag a bottom handle to a top handle to add a route. Positions are local to the canvas. */
export function LoomEditorCanvas({
  model,
  selection,
  onSelect,
  onConnect,
  onDelete,
  problems,
  readOnly,
}: Props) {
  const { t } = useAppTranslation('activity');
  const [moved, setMoved] = useState<Record<string, { x: number; y: number }>>({});
  const [arrangement, setArrangement] = useState(0);
  const flow = useRef<ReactFlowInstance | null>(null);
  const graph = useMemo(() => graphOf(model), [model]);
  const laid = useMemo(() => layoutLoomGraph(graph, true), [graph]);
  const steps: { id: string; label: string }[] = [];
  const selectedNode = selection?.kind === 'node' ? selection.id : null;
  const nodes: Node[] = laid.nodes.map((node) => {
    const def = model.nodes[node.id];
    const problem = problems.get(node.id);
    const title = typeof def?.['title'] === 'string' ? def['title'] : undefined;
    const markers = [
      graph.entry === node.id ? t('loom.graph.start', { defaultValue: 'Start' }) : '',
      !node.reachable ? t('loom.graph.disconnected', { defaultValue: 'Unreachable' }) : '',
      problem ? t(`loom.editor.${problem}`) : '',
    ].filter(Boolean);
    const label = [title && title !== node.id ? `${title} (${node.id})` : node.id, ...markers].join(
      ' · ',
    );
    steps.push({ id: node.id, label });
    return {
      id: node.id,
      position: moved[node.id] ?? stepPosition(node),
      sourcePosition: Position.Bottom,
      targetPosition: Position.Top,
      selected: selectedNode === node.id,
      ariaLabel: label,
      data: {
        // Select before blur commits an inspector field and may change its node id.
        label: (
          <div
            onPointerDown={(event) => {
              if (event.button === 0) onSelect({ kind: 'node', id: node.id });
            }}
          >
            <LoomStepLabel
              id={node.id}
              type={String(def?.['type'])}
              title={title}
              indicator={markers.join(' · ')}
            />
          </div>
        ),
      },
      className: selectedNode === node.id ? 'outline-2 outline-offset-2 outline-primary' : '',
      style: stepStyle(problem === 'error' ? 'destructive' : (problem ?? 'border')),
    };
  });
  for (const terminal of laid.terminals) {
    nodes.push(
      terminalNode(
        terminal,
        t(terminal.id === 'end.success' ? 'loom.graph.success' : 'loom.graph.failure'),
      ),
    );
  }
  const visible = new Set(nodes.map((node) => node.id));
  const sources = new Set(steps.map((step) => step.id));
  const flowEdges: Edge[] = model.edges.flatMap((edge) => {
    if (!sources.has(edge.from) || !visible.has(edge.to)) return [];
    const highlighted = selection?.kind === 'edge' && selection.index === edge.index;
    return [
      {
        ...routeAppearance(Boolean(edge.loop), highlighted),
        id: String(edge.index),
        source: edge.from,
        target: edge.to,
        selected: highlighted,
        label: shortLabel(
          [edge.when, edge.loop ? `≤${edge.loop.max}` : ''].filter(Boolean).join('  '),
        ),
      },
    ];
  });

  const { edges, fitOptions } = routeLoomEdges(nodes, flowEdges);

  const onNodesChange = (changes: NodeChangeset) => {
    const next: Record<string, { x: number; y: number }> = {};
    for (const change of changes) {
      if (change.type === 'select' && change.selected) onSelect({ kind: 'node', id: change.id });
      if (change.type === 'position' && change.position) next[change.id] = change.position;
    }
    if (Object.keys(next).length) setMoved((previous) => ({ ...previous, ...next }));
  };

  return (
    <div className="flex h-full min-h-[320px] w-full flex-col" data-testid="loom-editor-canvas">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-border/60 border-b bg-card p-2">
        <LoomStepPicker
          steps={steps}
          selected={selectedNode}
          onSelect={(id) => {
            onSelect(id ? { kind: 'node', id } : null);
            showLoomStep(flow.current, id, fitOptions);
          }}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="pointer-coarse:min-h-11"
          onClick={() => {
            setMoved({});
            // Reinitialize just the canvas to fit the arranged graph, not the editor or inspector.
            flow.current = null;
            setArrangement((current) => current + 1);
          }}
        >
          {t('loom.graph.autoArrange', { defaultValue: 'Auto arrange' })}
        </Button>
      </div>
      <div className="min-h-[264px] flex-1">
        <ReactFlow
          key={arrangement}
          nodes={nodes}
          edges={edges}
          edgeTypes={LOOM_EDGE_TYPES}
          onInit={(instance) => {
            flow.current = instance;
          }}
          fitView
          minZoom={LOOM_FIT_OPTIONS.minZoom}
          fitViewOptions={fitOptions}
          nodesDraggable={!readOnly}
          nodesConnectable={!readOnly}
          elevateEdgesOnSelect={false}
          deleteKeyCode={readOnly ? null : ['Delete', 'Backspace']}
          proOptions={{ hideAttribution: true }}
          onNodesChange={onNodesChange}
          onEdgesChange={(changes) => {
            for (const change of changes) {
              if (change.type === 'select' && change.selected)
                onSelect({ kind: 'edge', index: Number(change.id) });
            }
          }}
          onConnect={({ source, target }) => {
            if (source && target && !source.startsWith('end.')) onConnect(source, target);
          }}
          onNodeClick={(_event, node) => {
            if (node.type !== 'output') onSelect({ kind: 'node', id: node.id });
          }}
          onEdgeClick={(_event, edge) => onSelect({ kind: 'edge', index: Number(edge.id) })}
          onPaneClick={() => onSelect(null)}
          onDelete={({ nodes, edges }) =>
            onDelete(
              nodes.map((node) => node.id),
              edges.map((edge) => Number(edge.id)),
            )
          }
        >
          <Background variant={BackgroundVariant.Dots} gap={16} size={1} />
          <Controls showInteractive={false} fitViewOptions={fitOptions} />
        </ReactFlow>
      </div>
    </div>
  );
}
