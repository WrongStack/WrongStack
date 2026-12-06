import type { EditModel } from '@wrongstack/loom/edit';
import type { LoomGraph } from '@wrongstack/webui-protocol';
import {
  Background,
  BackgroundVariant,
  type Connection,
  Controls,
  type Edge,
  type Node,
  type NodeChangeset,
  Position,
  ReactFlow,
} from '@xyflow/react';
import { useMemo, useState } from 'react';
import '@xyflow/react/dist/style.css';
import { useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';
import { layoutLoomGraph, shortLabel } from './loom-layout';

export type CanvasSelection = { kind: 'node'; id: string } | { kind: 'edge'; index: number } | null;

interface Props {
  model: EditModel;
  selection: CanvasSelection;
  onSelect(selection: CanvasSelection): void;
  onConnect(from: string, to: string): void;
  onRemoveNode(id: string): void;
  onRemoveEdge(index: number): void;
  /** Node ids with validation errors (and warnings). */
  problems: Map<string, 'error' | 'warning'>;
  readOnly: boolean;
}

const TERMINALS = ['end.success', 'end.failure'] as const;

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

/**
 * The editable graph: drag from a node's right handle to another node to add
 * a route, Delete removes the selection. Positions are laid out from the
 * graph; a dragged node keeps its place while the editor is open (positions
 * are never written to the pipeline, so moving a node does not change it).
 */
export function LoomEditorCanvas({
  model,
  selection,
  onSelect,
  onConnect,
  onRemoveNode,
  onRemoveEdge,
  problems,
  readOnly,
}: Props) {
  const { t } = useAppTranslation('activity');
  const [moved, setMoved] = useState<Record<string, { x: number; y: number }>>({});

  const { nodes, edges } = useMemo(() => {
    const graph = graphOf(model);
    const laid = layoutLoomGraph(graph);
    const flowNodes: Node[] = laid.nodes.map((n) => {
      const def = model.nodes[n.id] ?? {};
      const problem = problems.get(n.id);
      const isEntry = graph.entry === n.id;
      return {
        id: n.id,
        position: moved[n.id] ?? { x: n.x, y: n.y },
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        selected: selection?.kind === 'node' && selection.id === n.id,
        data: {
          label: (
            // Selected on pointer-down: a field losing focus re-renders the canvas between
            // press and release, which would drop a click.
            <div
              className="flex flex-col items-start gap-0.5 text-left"
              onPointerDown={() => onSelect({ kind: 'node', id: n.id })}
            >
              <span className="flex w-full items-center gap-1 font-medium text-xs">
                {isEntry ? <span className="text-primary">▸</span> : null}
                <span className="truncate">{n.id}</span>
                {problem ? (
                  <span
                    className={cn(
                      'ml-auto h-2 w-2 shrink-0 rounded-full',
                      problem === 'error' ? 'bg-destructive' : 'bg-warning',
                    )}
                    title={t(`loom.editor.${problem}`)}
                  />
                ) : null}
              </span>
              <span className="text-[10px] uppercase tracking-wide opacity-70">
                {String(def['type'])}
              </span>
              {typeof def['title'] === 'string' ? (
                <span className="truncate text-[10px] opacity-70">{def['title']}</span>
              ) : null}
            </div>
          ),
        },
        className: cn(
          'rounded-lg border-2 bg-card px-3 py-2 shadow-sm',
          problem === 'error' ? 'border-destructive/70' : 'border-border',
          selection?.kind === 'node' && selection.id === n.id && 'ring-2 ring-primary',
        ),
        style: { width: 170 },
      };
    });
    const lastX = Math.max(0, ...flowNodes.map((n) => n.position.x)) + 240;
    TERMINALS.forEach((id, i) => {
      const success = id === 'end.success';
      flowNodes.push({
        id,
        type: 'output',
        position: moved[id] ?? { x: lastX, y: i * 120 },
        targetPosition: Position.Left,
        selectable: false,
        data: { label: success ? t('loom.graph.success') : t('loom.graph.failure') },
        className: cn(
          'rounded-full border px-3 py-1 text-xs',
          success ? 'border-success/60 text-success' : 'border-destructive/60 text-destructive',
        ),
        style: { width: 110 },
      });
    });
    const flowEdges: Edge[] = model.edges.map((e) => ({
      id: String(e.index),
      source: e.from,
      target: e.to,
      selected: selection?.kind === 'edge' && selection.index === e.index,
      label: shortLabel([e.when ?? '', e.loop ? `≤${e.loop.max}` : ''].filter(Boolean).join('  ')),
      labelStyle: { fontSize: 10 },
      labelBgPadding: [4, 2],
      labelBgBorderRadius: 4,
      style: {
        strokeWidth: selection?.kind === 'edge' && selection.index === e.index ? 2.5 : 1.5,
        strokeDasharray: e.loop ? '6 4' : undefined,
      },
    }));
    return { nodes: flowNodes, edges: flowEdges };
  }, [model, moved, selection, problems, t, onSelect]);

  const onNodesChange = (changes: NodeChangeset) => {
    const next: Record<string, { x: number; y: number }> = {};
    for (const change of changes) {
      if (change.type === 'position' && change.position) next[change.id] = change.position;
    }
    if (Object.keys(next).length) setMoved((m) => ({ ...m, ...next }));
  };

  return (
    <div className="h-full min-h-[320px] w-full" data-testid="loom-editor-canvas">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        fitView
        nodesDraggable
        nodesConnectable={!readOnly}
        elementsSelectable
        // Lifted edges pass over the nodes they cross and take their clicks, so
        // Delete would remove a route instead of the node that was clicked.
        elevateEdgesOnSelect={false}
        deleteKeyCode={readOnly ? null : ['Delete', 'Backspace']}
        proOptions={{ hideAttribution: true }}
        onNodesChange={onNodesChange}
        onConnect={(c: Connection) => {
          if (c.source && c.target && !c.source.startsWith('end.')) onConnect(c.source, c.target);
        }}
        onNodeClick={(_e, node) => {
          if (!node.id.startsWith('end.')) onSelect({ kind: 'node', id: node.id });
        }}
        onEdgeClick={(_e, edge) => onSelect({ kind: 'edge', index: Number(edge.id) })}
        onPaneClick={() => onSelect(null)}
        onNodesDelete={(deleted) => {
          for (const node of deleted) if (!node.id.startsWith('end.')) onRemoveNode(node.id);
        }}
        onEdgesDelete={(deleted) => {
          // Highest index first, so earlier indexes stay valid.
          for (const index of deleted.map((e) => Number(e.id)).sort((a, b) => b - a)) {
            onRemoveEdge(index);
          }
        }}
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
