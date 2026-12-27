import {
  Background,
  BackgroundVariant,
  Controls,
  type Edge,
  MiniMap,
  type Node,
  type OnEdgesChange,
  type OnNodesChange,
  ReactFlow,
} from '@xyflow/react';
import { Loader2, Network } from 'lucide-react';
import type React from 'react';
import { useAppTranslation } from '../lib/i18n';
import { MINIMAP_NODE_LIMIT } from './CodeMapConfig';
import { type CodeMapNodeData, EDGE_COLOR, nodeTypes } from './CodeMapVisuals';
import type { CodeMapGraphResponse, GraphRefType } from './codemap-model';

/** The engine is publishing a refreshed index: it exists, it is not readable for a moment. */
export function isRefreshing(message: string): boolean {
  return message === 'CodeMap index refresh in progress';
}
/** The WrongIndex service owns the index and this engine is not set to use it. */
function isOwnedExternally(message: string): boolean {
  return message === 'CodeMap index is owned by the WrongIndex service';
}

/**
 * What a failed read says: the WrongIndex service owning the index, a missing index with the
 * command that builds it, or the loader's own message. The canvas shows it over an empty map,
 * and the Atlas shows it alone when nothing at all could be read.
 */
export function CodeMapLoadProblem({ error }: { error: string }): React.ReactElement {
  const { t } = useAppTranslation();
  return isOwnedExternally(error) ? (
    <>
      <Network className="h-10 w-10 text-muted-foreground" />
      <p className="text-sm text-foreground">{t('activity:codeMapText.ownedExternally')}</p>
      <p className="max-w-md text-xs text-muted-foreground">
        {t('activity:codeMapText.ownedExternallyHint')}{' '}
        <code className="border bg-muted px-1.5 py-0.5">indexing.service: "auto"</code>
      </p>
    </>
  ) : (
    <>
      <Network className="h-10 w-10 text-destructive" />
      <p className="max-w-full wrap-anywhere text-sm leading-relaxed text-destructive sm:max-w-md">
        {error}
      </p>
      {error === 'CodeMap index unavailable' && (
        <p className="max-w-md text-xs text-muted-foreground">
          {t('activity:codeMapText.needsIndex')}{' '}
          <code className="border bg-muted px-1.5 py-0.5">codebase-index</code>{' '}
          {t('activity:codeMap.onceThenReopenThisView')}
        </p>
      )}
    </>
  );
}

export function CodeMapCanvasSurface({
  loading,
  error,
  graph,
  canvasNodeCount,
  flowNodes,
  flowEdges,
  onNodesChange,
  onEdgesChange,
  onNodeClick,
  agentTrailCount,
}: {
  loading: boolean;
  error: string | null;
  graph: CodeMapGraphResponse;
  canvasNodeCount: number;
  flowNodes: Node[];
  flowEdges: Edge[];
  onNodesChange: OnNodesChange<Node>;
  onEdgesChange: OnEdgesChange<Edge>;
  onNodeClick?: ((event: React.MouseEvent, node: Node) => void) | undefined;
  agentTrailCount: number;
}): React.ReactElement {
  const { t } = useAppTranslation();
  return (
    <div className="absolute inset-0 @container">
      {loading && (
        <div
          role="status"
          className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-background/75 backdrop-blur-sm"
        >
          <Loader2 className="h-7 w-7 motion-safe:animate-spin text-primary" />
          <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            {t('activity:codeMap.mappingRelationships')}
          </span>
        </div>
      )}
      {error && !loading && isRefreshing(error) && (
        <div
          role="status"
          className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 p-8 text-center"
        >
          <Loader2 className="h-7 w-7 motion-safe:animate-spin text-primary" />
          <p className="text-sm text-foreground">{t('activity:codeMapText.refreshing')}</p>
          <p className="max-w-md text-xs text-muted-foreground">
            {t('activity:codeMapText.refreshingHint')}
          </p>
        </div>
      )}
      {error && !loading && !isRefreshing(error) && (
        <div
          role="status"
          className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 p-8 text-center"
        >
          <CodeMapLoadProblem error={error} />
        </div>
      )}
      {!loading && !error && graph.nodes.length === 0 && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-muted-foreground">
          <Network className="h-8 w-8 opacity-40" />
          <p className="text-xs">{t('activity:codeMap.noIndexedNodesAtThisLevel')}</p>
        </div>
      )}
      {!loading && !error && graph.nodes.length > 1 && graph.edges.length === 0 && (
        <div className="pointer-events-none absolute left-1/2 top-14 z-10 -translate-x-1/2 border border-warning/40 bg-warning/10 px-3 py-2 text-center shadow backdrop-blur">
          <div className="font-mono text-[9px] font-bold uppercase tracking-wider text-warning">
            {t('activity:codeMap.noResolvedRelationsInThisScope')}
          </div>
          <div className="mt-0.5 text-[8px] text-muted-foreground">
            {t('activity:codeMap.theUpgradedIndexWillRebuildAnd')}
          </div>
        </div>
      )}
      {!error && graph.nodes.length > 0 && (
        <ReactFlow
          nodes={flowNodes}
          edges={flowEdges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          {...(onNodeClick ? { onNodeClick } : {})}
          nodeTypes={nodeTypes}
          nodesConnectable={false}
          nodesDraggable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          onlyRenderVisibleElements
          minZoom={0.08}
          maxZoom={2.2}
          proOptions={{ hideAttribution: true }}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={canvasNodeCount > 60 ? 32 : 22}
            size={1}
            color="hsl(var(--muted-foreground))"
            className="!opacity-25"
          />
          <Controls
            position="bottom-left"
            showInteractive={false}
            className="!border !border-border !bg-card !shadow-md [&_button]:!size-8 [&_button:focus-visible]:outline-2 [&_button:focus-visible]:-outline-offset-2 [&_button:focus-visible]:outline-primary [&>button]:!border-border [&>button]:!bg-card [&>button]:!fill-foreground"
          />
          {canvasNodeCount <= MINIMAP_NODE_LIMIT && (
            <MiniMap
              position="bottom-right"
              pannable
              zoomable
              className="!h-[72px] !w-[108px] @lg:!h-[112px] @lg:!w-[180px] !border !border-border !bg-card !shadow-md"
              maskColor="hsl(var(--background) / 0.72)"
              nodeColor={(node) => {
                const kind = (node.data as CodeMapNodeData | undefined)?.graphNode.kind;
                return kind === 'package'
                  ? 'hsl(var(--primary))'
                  : kind === 'file'
                    ? 'hsl(var(--info))'
                    : 'hsl(var(--success))';
              }}
            />
          )}
        </ReactFlow>
      )}
      {/* Between the zoom controls (bottom left) and the minimap (bottom right). */}
      <div className="pointer-events-none absolute bottom-3 left-16 right-32 @lg:right-[204px] z-10 mx-auto hidden @2xl:flex max-w-fit flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-lg border bg-card/90 px-3 py-1.5 text-[10px] text-muted-foreground shadow backdrop-blur">
        {(Object.entries(EDGE_COLOR) as [GraphRefType, string][]).map(([kind, color]) => (
          <span key={kind} className="flex items-center gap-1">
            <span className="h-0.5 w-3" style={{ backgroundColor: color }} />
            {t(`activity:codeMapText.edgeKind.${kind}`, { defaultValue: kind.replace('_', ' ') })}
          </span>
        ))}
        <span className="flex items-center gap-1 text-primary" data-testid="agent-trail-count">
          <span className="w-4 border-t-2 border-dashed border-primary" />
          {t('activity:codeMapText.agentTrail')}
          {agentTrailCount > 0 ? ` ×${agentTrailCount}` : ''}
        </span>
      </div>
    </div>
  );
}
