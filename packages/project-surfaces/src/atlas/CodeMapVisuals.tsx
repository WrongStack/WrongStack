import { Handle, type NodeTypes, Position } from '@xyflow/react';
import { Activity, Box, ExternalLink, FileCode, Network, Package, Radio } from 'lucide-react';
import { memo } from 'react';
import { useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';
import type { ActivityType, FileActivity } from './codemap-activity-store';
import type { GraphNodeData, GraphRefType } from './codemap-model';
import { relativeFilePath } from './codemap-model';

export const NODE_STYLE: Record<
  GraphNodeData['kind'],
  { icon: typeof Package; accent: string; iconStyle: string }
> = {
  package: { icon: Package, accent: 'border-l-primary', iconStyle: 'bg-primary/12 text-primary' },
  file: { icon: FileCode, accent: 'border-l-info', iconStyle: 'bg-info/12 text-info' },
  symbol: { icon: Box, accent: 'border-l-success', iconStyle: 'bg-success/12 text-success' },
};

/**
 * Centrality tiers.
 *
 * Node width is fixed at 236px because every layout positions on that grid, so
 * rank is encoded in the parts of the card that can vary: the thickness of the
 * accent border, a meter across the bottom, and a badge on the hubs. That
 * reads at a glance without moving anything the layout depends on.
 */
export const HUB_RANK = 0.6;
const STRONG_RANK = 0.25;

export function rankAccentWidth(rank: number | undefined): string {
  if (rank === undefined) return 'border-l-[3px]';
  if (rank >= HUB_RANK) return 'border-l-[7px]';
  if (rank >= STRONG_RANK) return 'border-l-[5px]';
  return 'border-l-[3px]';
}

export const EDGE_COLOR: Record<GraphRefType, string> = {
  call: 'hsl(var(--primary))',
  import: 'hsl(var(--info))',
  type_ref: 'hsl(var(--success))',
  inherit: 'hsl(var(--warning))',
  implement: 'hsl(var(--destructive))',
};

const ACTIVITY_GLOW: Record<ActivityType, string> = {
  read: 'ring-2 ring-info/60 shadow-info/20',
  write: 'ring-2 ring-warning/70 shadow-warning/30',
  edit: 'ring-2 ring-warning/80 shadow-warning/40',
  delete: 'ring-2 ring-destructive/70 shadow-destructive/30',
  search: 'ring-2 ring-primary/55 shadow-primary/20',
  memory: 'ring-2 ring-success/60 shadow-success/30',
  index: 'ring-2 ring-info/50 shadow-info/20',
  execute: 'ring-2 ring-primary/55 shadow-primary/25',
};

const AGENT_COLORS = [
  'bg-primary text-primary-foreground',
  'bg-info text-info-foreground',
  'bg-success text-success-foreground',
  'bg-warning text-warning-foreground',
  'bg-destructive text-destructive-foreground',
] as const;

export function agentInitials(name: string): string {
  const parts = name
    .trim()
    .split(/[\s:_-]+/)
    .filter(Boolean);
  return (
    parts.length > 1 ? `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}` : name.slice(0, 2)
  ).toLocaleUpperCase();
}

export function agentColor(key: string): (typeof AGENT_COLORS)[number] {
  let hash = 0;
  for (const character of key) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return AGENT_COLORS[Math.abs(hash) % AGENT_COLORS.length] ?? AGENT_COLORS[0];
}

export function agentTrailColor(key: string): string {
  let hash = 0;
  for (const character of key) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return `hsl(${Math.abs(hash) % 360} 82% 58%)`;
}

/**
 * Workspace directories that make a good display anchor, widest-first.
 *
 * `packages/` and `apps/` are the npm-monorepo pair this started with; the
 * rest let a Go module, Cargo workspace or Maven project anchor somewhere
 * meaningful instead of falling back to a blind last-three-segments cut.
 */
const PATH_ANCHORS = ['/packages/', '/apps/', '/crates/', '/cmd/', '/internal/', '/pkg/', '/src/'];

export function shortPath(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const start = PATH_ANCHORS.reduce(
    (best, anchor) => Math.max(best, normalized.lastIndexOf(anchor)),
    -1,
  );
  return start >= 0 ? normalized.slice(start + 1) : normalized.split('/').slice(-3).join('/');
}

export function activityLabel(activity: FileActivity): string {
  const symbol = activity.symbol?.name;
  const line = activity.line ? `L${activity.line}` : undefined;
  return [symbol, line].filter(Boolean).join(' · ');
}

export interface CodeMapNodeData extends Record<string, unknown> {
  graphNode: GraphNodeData;
  selected: boolean;
  dimmed: boolean;
  blastHop?: 0 | 1 | 2;
  incoming: number;
  outgoing: number;
  isActive: boolean;
  activityType?: ActivityType;
  activeOperations: FileActivity[];
  onSelect: (node: GraphNodeData) => void;
  onOpen: (node: GraphNodeData) => void;
  onShowHistory: (filePath: string) => void;
}

function CodeMapNodeView({ data }: { data: CodeMapNodeData }): React.ReactElement {
  const { t } = useAppTranslation();
  const {
    graphNode,
    selected,
    dimmed,
    blastHop,
    incoming,
    outgoing,
    isActive,
    activityType,
    activeOperations,
  } = data;
  const style = NODE_STYLE[graphNode.kind];
  const Icon = style.icon;
  const canOpen = graphNode.kind === 'package' || (graphNode.kind === 'file' && !!graphNode.file);
  const openLabel = t(
    graphNode.kind === 'package'
      ? 'activity:codeMapTree.openFileMap'
      : 'activity:codeMap.openSymbolMap',
  );
  const subtitle =
    graphNode.kind === 'symbol'
      ? `${graphNode.symbolKind ?? 'symbol'}${graphNode.line ? ` · L${graphNode.line}` : ''}`
      : graphNode.kind === 'file'
        ? relativeFilePath(graphNode)
        : t('activity:codeMapText.filesSymbols', {
            files: t('activity:codeMapText.fileCount', { count: graphNode.fileCount ?? 0 }),
            symbols: t('activity:codeMapText.symbolCount', { count: graphNode.symbolCount ?? 0 }),
          });

  return (
    <div
      className={cn(
        'group relative w-[236px] motion-reduce:transition-none focus-within:opacity-100 focus-within:grayscale-0 hover:border-primary [&_button:focus-visible]:outline-2 [&_button:focus-visible]:-outline-offset-2 [&_button:focus-visible]:outline-foreground pointer-events-auto border bg-card text-card-foreground shadow-[0_8px_24px_hsl(var(--shadow-color)/0.08)] transition-[opacity,box-shadow,border-color,background-color]',
        style.accent,
        rankAccentWidth(graphNode.rank),
        selected &&
          'border-primary ring-2 ring-primary ring-offset-2 ring-offset-background shadow-[0_0_0_2px_hsl(var(--primary)/0.18),0_16px_36px_hsl(var(--shadow-color)/0.18)]',
        !selected && blastHop === 1 && 'ring-1 ring-warning/60',
        !selected && blastHop === 2 && 'ring-1 ring-info/45 opacity-80',
        graphNode.external && 'border-dashed bg-muted/75',
        dimmed && 'opacity-50 grayscale hover:opacity-100 hover:grayscale-0',
        isActive && activityType && ACTIVITY_GLOW[activityType],
      )}
    >
      {activeOperations.length > 0 && (
        <div className="absolute -top-5 left-2 z-20 flex max-w-[210px] items-center gap-1">
          {activeOperations.slice(0, 4).map((activity) => {
            const name = activity.agentName ?? activity.agent ?? 'External';
            const key = `${activity.sessionId ?? 'none'}:${activity.agentId ?? name}`;
            return (
              <span
                key={activity.id ?? `${key}:${activity.filePath}`}
                className={cn(
                  'flex h-6 items-center gap-1 border-2 border-background px-1.5 font-mono text-[8px] font-bold shadow-md',
                  agentColor(key),
                )}
                title={`${name} · ${activity.type} ${activityLabel(activity)}`}
              >
                <span className="h-1.5 w-1.5 motion-safe:animate-pulse bg-current" />
                {agentInitials(name)}
                {activity.symbol && (
                  <span className="max-w-[80px] truncate">{activity.symbol.name}</span>
                )}
              </span>
            );
          })}
          {activeOperations.length > 4 && (
            <span className="border bg-card px-1 font-mono text-[8px] shadow">
              +{activeOperations.length - 4}
            </span>
          )}
        </div>
      )}
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-card !bg-muted-foreground"
      />
      <button
        type="button"
        className="nodrag nopan block w-full cursor-pointer text-left"
        onClick={(event) => {
          if (event.shiftKey && graphNode.file) {
            data.onShowHistory(graphNode.file);
            return;
          }
          if (canOpen) data.onOpen(graphNode);
          else data.onSelect(graphNode);
        }}
        // Named by the card's own text (kind, label, path, counts), as speech input expects.
      >
        <div className="flex items-start gap-3 p-3">
          <span
            className={cn(
              'flex h-8 w-8 shrink-0 items-center justify-center border',
              style.iconStyle,
            )}
          >
            <Icon className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              <span>{graphNode.kind}</span>
              {graphNode.external && (
                <span className="border border-border px-1 py-0.5 text-[8px] text-warning">
                  {t('activity:codeMapText.external')}
                </span>
              )}
              {graphNode.rank !== undefined && graphNode.rank >= HUB_RANK && (
                <span className="border border-primary/40 bg-primary/10 px-1 py-0.5 text-[8px] text-foreground">
                  {t('activity:codeMap.hub')}
                </span>
              )}
              {blastHop === 1 && (
                <span className="border border-warning/50 bg-warning/10 px-1 py-0.5 font-mono text-[8px] text-warning">
                  1-HOP
                </span>
              )}
              {blastHop === 2 && (
                <span className="border border-info/50 bg-info/10 px-1 py-0.5 font-mono text-[8px] text-info">
                  2-HOP
                </span>
              )}
              {(graphNode.memoryCount ?? graphNode.memories?.length ?? 0) > 0 && (
                <span
                  className="border border-success/50 bg-success/10 px-1 py-0.5 font-mono text-[8px] text-success"
                  title={
                    graphNode.memories?.[0]?.text ??
                    `${graphNode.memoryCount ?? graphNode.memories?.length} SAGE memories`
                  }
                >
                  SAGE ×{graphNode.memoryCount ?? graphNode.memories?.length}
                </span>
              )}
              {graphNode.isFragile && (
                <span
                  className="border border-destructive/50 bg-destructive/10 px-1 py-0.5 font-mono text-[8px] text-destructive"
                  title={`${t('activity:codeMapText.fragileFile')}${
                    graphNode.healthScore !== undefined
                      ? ` (${t('activity:codeMapText.fragileScore', { score: graphNode.healthScore })})`
                      : ''
                  }${
                    graphNode.thrashingCount
                      ? ` · ${t('activity:codeMapText.thrashCycles', { count: graphNode.thrashingCount })}`
                      : ''
                  }`}
                >
                  FRAGILE
                </span>
              )}
              {graphNode.lockOwner && (
                <span
                  className="border border-warning/50 bg-warning/10 px-1 py-0.5 font-mono text-[8px] text-warning"
                  title={t('activity:codeMapText.lockedBy', { owner: graphNode.lockOwner })}
                >
                  LOCK
                </span>
              )}
              {graphNode.lang && (
                <span className="ml-auto font-mono normal-case tracking-normal">
                  {graphNode.lang}
                </span>
              )}
            </div>
            <div className="truncate font-mono text-[13px] font-semibold" title={graphNode.label}>
              {graphNode.label}
            </div>
            <div className="mt-1 truncate text-[10px] text-muted-foreground" title={subtitle}>
              {subtitle}
            </div>
            {graphNode.concept && (
              <div
                className="mt-1 line-clamp-2 text-[9px] leading-snug text-muted-foreground/80"
                title={graphNode.concept}
              >
                {graphNode.concept}
              </div>
            )}
          </div>
        </div>
        {graphNode.rank !== undefined && (
          <div
            className="h-[3px] w-full bg-muted"
            title={t('activity:codeMap.centrality', { value: Math.round(graphNode.rank * 100) })}
          >
            <div
              className="h-full bg-primary/70"
              style={{ width: `${Math.max(2, Math.round(graphNode.rank * 100))}%` }}
            />
          </div>
        )}
        <div className="flex items-center gap-3 border-t bg-muted/30 px-3 py-1.5 font-mono text-[9px] text-muted-foreground">
          <span title={t('activity:codeMapVisuals.incomingRelationships')}>← {incoming}</span>
          <span title={t('activity:codeMapVisuals.outgoingRelationships')}>→ {outgoing}</span>
          {graphNode.symbolCount !== undefined && graphNode.kind === 'file' && (
            <span className="ml-auto">
              {t('activity:codeMapText.symbols', { count: graphNode.symbolCount })}
            </span>
          )}
          {isActive && (
            <span className="ml-auto flex items-center gap-1 font-bold text-warning">
              <Radio className="h-2.5 w-2.5 motion-safe:animate-pulse" /> LIVE
            </span>
          )}
        </div>
      </button>
      <div className="nodrag nopan flex items-center border-t bg-muted/20">
        <button
          type="button"
          className="flex h-8 cursor-pointer items-center gap-1 px-2 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:font-semibold"
          onClick={(event) => {
            event.stopPropagation();
            data.onSelect(graphNode);
          }}
          aria-label={`${t('activity:codeMap.relations')}: ${graphNode.label}`}
          aria-pressed={selected}
        >
          <Network className="h-3.5 w-3.5" /> {t('activity:codeMap.relations')}
          {selected && <span aria-hidden="true">✓</span>}
        </button>
        {canOpen && (
          <button
            type="button"
            className="ml-auto flex h-8 min-w-0 cursor-pointer items-center gap-1 rounded px-2 text-[10px] text-foreground hover:bg-primary/20"
            onClick={(event) => {
              event.stopPropagation();
              data.onOpen(graphNode);
            }}
            title={openLabel}
            aria-label={`${openLabel}: ${graphNode.label}`}
          >
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />{' '}
            <span className="truncate">{openLabel}</span>
          </button>
        )}
        {graphNode.file && (
          <button
            type="button"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={(event) => {
              event.stopPropagation();
              data.onShowHistory(graphNode.file!);
            }}
            aria-label={`${t('activity:codeMap.activity')}: ${graphNode.label}`}
            title={t('activity:codeMap.activity')}
          >
            <Activity className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-card !bg-muted-foreground"
      />
    </div>
  );
}

function sameNodeActivities(left: FileActivity[], right: FileActivity[]): boolean {
  return left.length === right.length && left.every((activity, index) => activity === right[index]);
}

export function sameCodeMapNodeData(left: CodeMapNodeData, right: CodeMapNodeData): boolean {
  return (
    left.graphNode === right.graphNode &&
    left.selected === right.selected &&
    left.dimmed === right.dimmed &&
    left.blastHop === right.blastHop &&
    left.incoming === right.incoming &&
    left.outgoing === right.outgoing &&
    left.isActive === right.isActive &&
    left.activityType === right.activityType &&
    left.onSelect === right.onSelect &&
    left.onOpen === right.onOpen &&
    left.onShowHistory === right.onShowHistory &&
    sameNodeActivities(left.activeOperations, right.activeOperations)
  );
}

const CodeMapNode = memo(CodeMapNodeView, (previous, next) =>
  sameCodeMapNodeData(previous.data, next.data),
);

export const nodeTypes: NodeTypes = { codemap: CodeMapNode };
