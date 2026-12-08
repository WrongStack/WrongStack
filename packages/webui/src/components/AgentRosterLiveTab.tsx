import {
  Bot,
  CheckCircle2,
  Clock,
  Crown,
  LayoutGrid,
  Trash2,
  Wrench,
  XCircle,
  Zap,
} from 'lucide-react';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { openAgentsSurface } from '@/components/activity-bar/nav';
import { useIsFullChrome } from '@/hooks/useChromeLevel';
import { useAppTranslation } from '@/i18n';
import { agentBelongsToSession } from '@/lib/agent-session';
import { cn } from '@/lib/utils';
import type { SubagentView } from '@/stores';
import { useActiveSessionId, useFleetStore, useSessionLeaderId, useUIStore } from '@/stores';
import { onLaneDisposed } from '@/stores/chat-lanes';
import { EmptyState } from './ui/empty-state';

const STATUS_META: Record<
  string,
  { led: string; badge: string; icon: React.ReactNode; color: string }
> = {
  running: {
    led: 'bg-success',
    badge: 'bg-success/12 text-success',
    icon: <span className="led text-success led-pulse" />,
    color: 'text-success',
  },
  completed: {
    led: 'bg-success',
    badge: 'bg-success/12 text-success',
    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
    color: 'text-success',
  },
  failed: {
    led: 'bg-destructive',
    badge: 'bg-destructive/15 text-destructive',
    icon: <XCircle className="h-3.5 w-3.5" />,
    color: 'text-destructive',
  },
  timeout: {
    led: 'bg-warning',
    badge: 'bg-muted text-muted-foreground',
    icon: <Clock className="h-3.5 w-3.5" />,
    color: 'text-warning',
  },
  stopped: {
    led: 'bg-muted-foreground',
    badge: 'bg-muted text-muted-foreground',
    icon: <span className="led text-muted-foreground" />,
    color: 'text-muted-foreground',
  },
  idle: {
    led: 'bg-muted-foreground',
    badge: 'bg-muted text-muted-foreground',
    icon: <span className="led text-muted-foreground" />,
    color: 'text-muted-foreground',
  },
};

type LiveFleetTabChrome = {
  selectedId: string | null;
  filter: 'all' | 'running' | 'done' | 'failed';
};

const LIVE_FLEET_NO_SESSION = '__no_session__';
const liveFleetChromeBySession = new Map<string, LiveFleetTabChrome>();
const disposedLiveFleetSessions = new Set<string>();

onLaneDisposed((sessionId) => {
  liveFleetChromeBySession.delete(sessionId);
  disposedLiveFleetSessions.add(sessionId);
});

function fmtElapsed(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const totalMin = Math.floor(totalSec / 60);
  if (totalMin < 60) return `${totalMin}m ${totalSec % 60}s`;
  const totalH = Math.floor(totalMin / 60);
  if (totalH < 24) return `${totalH}h ${totalMin % 60}m`;
  return `${Math.floor(totalH / 24)}d`;
}

function fmtCost(n: number | undefined | null): string {
  if (n == null || !Number.isFinite(n) || n <= 0) return '$0';
  if (n < 0.01) {
    const s = n.toFixed(5);
    if (s === '0.00000') return '$0';
    return '$' + s.replace(/(\d)0+$/, '$1').replace(/\.$/, '');
  }
  return '$' + n.toFixed(3);
}

// `sendRosterMessage` lives in `@/lib/roster-ws` and is shared with `CustomRosterPanel.tsx`.

// ══════════════════════════════════════════════════════════════════════
//  TAB: Live Fleet
// ══════════════════════════════════════════════════════════════════════

export function LiveFleetTab({ nowTick }: { nowTick: number }) {
  const { t } = useAppTranslation();
  const fullChrome = useIsFullChrome();
  const fleetAgents = useFleetStore((s) => s.agents);
  const currentSessionId = useActiveSessionId();
  // This tab's leader. The process-wide pointer put the crown on whichever
  // session promoted a leader last, in every tab's roster at once.
  // `useActiveSessionId` yields null pre-session; the hook takes undefined.
  const leaderId = useSessionLeaderId(currentSessionId ?? undefined);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const agentTrigger = useRef<HTMLButtonElement>(null);
  const backToList = useRef<HTMLButtonElement>(null);
  const [filter, setFilter] = useState<'all' | 'running' | 'done' | 'failed'>('all');
  const chromeSessionRef = useRef<string>(currentSessionId ?? LIVE_FLEET_NO_SESSION);

  useLayoutEffect(() => {
    const previous = chromeSessionRef.current;
    if (!disposedLiveFleetSessions.has(previous)) {
      liveFleetChromeBySession.set(previous, { selectedId, filter });
    }

    const next = currentSessionId ?? LIVE_FLEET_NO_SESSION;
    const parked = liveFleetChromeBySession.get(next);
    disposedLiveFleetSessions.delete(next);
    setSelectedId(parked?.selectedId ?? null);
    setFilter(parked?.filter ?? 'all');
    chromeSessionRef.current = next;
  }, [currentSessionId]);

  const sessionAgents = useMemo(() => {
    return Array.from(fleetAgents.values()).filter((a) =>
      agentBelongsToSession(a.sessionId, currentSessionId),
    );
  }, [fleetAgents, currentSessionId]);

  const list = useMemo(() => {
    const arr = [...sessionAgents];
    arr.sort((a, b) => {
      const aActive = a.status === 'running' ? 0 : 1;
      const bActive = b.status === 'running' ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return b.startedAt - a.startedAt;
    });
    if (filter === 'all') return arr;
    if (filter === 'running') return arr.filter((a) => a.status === 'running');
    if (filter === 'done') return arr.filter((a) => a.status === 'completed');
    if (filter === 'failed')
      return arr.filter((a) => a.status === 'failed' || a.status === 'timeout');
    return arr;
  }, [sessionAgents, filter]);

  const counts = useMemo(() => {
    let running = 0,
      completed = 0,
      failed = 0;
    for (const a of sessionAgents) {
      if (a.status === 'running') running++;
      else if (a.status === 'completed') completed++;
      else if (a.status === 'failed' || a.status === 'timeout') failed++;
    }
    return { running, completed, failed, total: sessionAgents.length };
  }, [sessionAgents]);

  const clearFinished = useFleetStore((s) => s.clearFinishedAgents);

  const selected = selectedId ? list.find((a) => a.id === selectedId) : null;
  const detailOpen = Boolean(selected);
  useLayoutEffect(() => {
    if (detailOpen) {
      if (backToList.current?.getClientRects().length) backToList.current.focus();
    } else {
      agentTrigger.current?.focus();
      agentTrigger.current = null;
    }
  }, [detailOpen]);

  useLayoutEffect(() => {
    if (selectedId && !sessionAgents.some((agent) => agent.id === selectedId)) {
      setSelectedId(null);
    }
  }, [selectedId, sessionAgents]);

  const openInspector = useCallback((agentId?: string) => {
    const ui = useUIStore.getState();
    if (agentId) {
      ui.setInspectorFocusedAgentId(agentId);
      ui.setInspectorTab('agents');
    } else {
      ui.setInspectorTab('fleet');
    }
    ui.setInspectorOpen(true);
  }, []);

  if (list.length === 0) {
    return (
      <EmptyState
        icon={<Bot />}
        title={t('activity:agentRoster.noActiveFleetAgents')}
        description={t('activity:agentRoster.liveEmpty')}
        panel={false}
      />
    );
  }

  return (
    <div className="ws-live-fleet flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:flex-row">
      {/* Left: agent list */}
      <div
        className={cn(
          'flex flex-col min-h-0 min-w-0 overflow-hidden',
          selected
            ? 'hidden shrink-0 md:flex md:w-64 md:border-r md:border-border/50 xl:w-80'
            : 'flex-1',
        )}
      >
        {/* Filter bar */}
        <div className="ws-toolbar flex flex-wrap items-center gap-1 shrink-0 px-3 py-2 border-b border-border/50">
          {(['all', 'running', 'done', 'failed'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={cn(
                'rounded px-2 py-0.5 text-[10px] font-medium transition-colors',
                filter === f
                  ? 'bg-primary/10 text-foreground'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/50',
              )}
            >
              {f === 'all' && t('activity:agentRoster.filterAll', { count: counts.total })}
              {f === 'running' &&
                t('activity:agentRoster.filterRunning', { count: counts.running })}
              {f === 'done' && t('activity:agentRoster.filterDone', { count: counts.completed })}
              {f === 'failed' && t('activity:agentRoster.filterFailed', { count: counts.failed })}
            </button>
          ))}
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => openAgentsSurface(fullChrome)}
            className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
            title={t('activity:agentRoster.openAgentsPanel')}
          >
            <Bot className="h-3 w-3" />
            {t('activity:agentRoster.openAgentsPanel')}
          </button>
          {counts.completed + counts.failed > 0 && (
            <button
              type="button"
              onClick={() => clearFinished(currentSessionId)}
              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
            >
              <Trash2 className="h-2.5 w-2.5" /> {t('activity:agentRoster.clear')}
            </button>
          )}
        </div>

        {/* Agent list */}
        <div className="min-h-0 flex-1 overflow-y-auto p-2 space-y-1">
          {list.map((agent) => (
            <button
              key={agent.id}
              type="button"
              aria-pressed={selectedId === agent.id}
              onClick={(event) => {
                agentTrigger.current = event.currentTarget;
                setSelectedId(selectedId === agent.id ? null : agent.id);
              }}
              className={cn(
                'w-full text-left rounded-lg border px-3 py-2 transition-colors flex flex-wrap items-center gap-2',
                selectedId === agent.id
                  ? 'border-primary/50 bg-primary/[0.06]'
                  : 'border-border/60 hover:border-primary/30 hover:bg-primary/[0.03]',
              )}
            >
              <span
                className={cn(
                  'led shrink-0',
                  STATUS_META[agent.status]?.led ?? 'bg-muted-foreground',
                  agent.status === 'running' && 'led-pulse',
                )}
              />
              <span className="text-xs font-semibold min-w-0 truncate max-w-[7rem]">
                {agent.name}
              </span>
              {agent.id === leaderId && <Crown className="h-3 w-3 shrink-0 text-warning" />}
              {agent.model && (
                <span className="text-[10px] sm:text-[9px] text-muted-foreground font-mono truncate max-w-[6rem] shrink-0">
                  {agent.model}
                </span>
              )}
              <span className="text-[10px] sm:text-[9px] text-muted-foreground tabular-nums shrink-0">
                {agent.iteration}it · {agent.toolCalls}t
              </span>
              {agent.status === 'running' && (
                <span className="text-[10px] sm:text-[9px] text-foreground tabular-nums shrink-0 ml-auto">
                  {fmtElapsed(Date.now() - agent.startedAt)}
                </span>
              )}
              {agent.status !== 'running' && (
                <span
                  className={cn(
                    'text-[10px] sm:text-[9px] tabular-nums shrink-0 ml-auto',
                    STATUS_META[agent.status]?.color ?? 'text-muted-foreground',
                  )}
                >
                  {agent.status}
                </span>
              )}
              {agent.costUsd > 0 && (
                <span className="text-[10px] sm:text-[9px] text-success tabular-nums font-medium shrink-0">
                  {fmtCost(agent.costUsd)}
                </span>
              )}
              {agent.status === 'running' && agent.currentTool && (
                <span className="text-[10px] sm:text-[9px] text-foreground font-mono truncate max-w-[6rem] shrink-0">
                  → {agent.currentTool}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Bottom bar */}
        <div className="shrink-0 border-t border-border/50 px-3 py-2 flex items-center gap-2 text-[10px] text-muted-foreground">
          <span className="font-medium tabular-nums">{counts.total}</span>{' '}
          {t('activity:agentRoster.agentsTotal')}
          <span className="text-muted-foreground/50">·</span>
          <span className="text-success tabular-nums">{counts.running}</span> running
          <span className="text-muted-foreground/50">·</span>
          <span className="tabular-nums">{counts.completed}</span> done
          {counts.failed > 0 && (
            <>
              <span className="text-muted-foreground/50">·</span>
              <span className="text-destructive tabular-nums">{counts.failed}</span> failed
            </>
          )}
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => openInspector()}
            className="inline-flex items-center gap-1 rounded border border-border/50 px-2 py-1 hover:bg-accent transition-colors"
          >
            <LayoutGrid className="h-3 w-3" />
            {t('activity:agentRoster.fleetInspector')}
          </button>
        </div>
      </div>

      {/* Right: selected agent detail */}
      {selected && (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="shrink-0 border-b border-border/50 px-3 md:hidden">
            <button
              ref={backToList}
              type="button"
              onClick={() => setSelectedId(null)}
              className="min-h-11 rounded px-2 text-sm focus-visible:outline-ring"
            >
              {t('common:action.back')}
            </button>
          </div>
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4">
            <AgentDetailCard agent={selected} nowTick={nowTick} />
          </div>
        </div>
      )}
    </div>
  );
}

function AgentDetailCard({ agent, nowTick }: { agent: SubagentView; nowTick: number }) {
  const { t } = useAppTranslation();
  const elapsed =
    agent.status === 'running'
      ? fmtElapsed(nowTick - agent.startedAt)
      : agent.completedAt
        ? fmtElapsed(agent.completedAt - agent.startedAt)
        : '-';
  const ctxPct = Math.min(100, Math.max(0, agent.ctxPct));
  const hasTool = agent.currentTool || agent.lastTool;
  const leaderId = useSessionLeaderId(agent.sessionId);

  return (
    <div className="min-w-0 space-y-4 wrap-anywhere">
      {/* Identity header */}
      <div className="flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
          <Bot className="h-5 w-5 text-primary" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-base font-semibold">{agent.name}</span>
            {agent.id === leaderId && (
              <span className="inline-flex items-center gap-1 rounded border border-warning/30 bg-warning/10 px-1.5 py-0.5 text-[10px] sm:text-[9px] font-medium text-warning">
                <Crown className="h-2.5 w-2.5" /> {t('activity:agentRoster.leader')}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
            <span
              className={cn(
                'led',
                STATUS_META[agent.status]?.led,
                agent.status === 'running' && 'led-pulse',
              )}
            />
            <span>{agent.status}</span>
            {agent.model && (
              <span>
                · {agent.provider}/{agent.model}
              </span>
            )}
            <span>· {elapsed}</span>
          </div>
        </div>
      </div>

      {/* Stats grid */}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <div className="ws-metric rounded-lg border bg-card p-2">
          <span className="text-[10px] sm:text-[9px] text-muted-foreground uppercase tracking-wider">
            {t('activity:agentRoster.iterations')}
          </span>
          <div className="text-lg font-mono font-semibold mt-0.5">{agent.iteration}</div>
        </div>
        <div className="ws-metric rounded-lg border bg-card p-2">
          <span className="text-[10px] sm:text-[9px] text-muted-foreground uppercase tracking-wider">
            {t('activity:agentRoster.toolCalls')}
          </span>
          <div className="text-lg font-mono font-semibold mt-0.5">{agent.toolCalls}</div>
        </div>
        <div className="ws-metric rounded-lg border bg-card p-2">
          <span className="text-[10px] sm:text-[9px] text-muted-foreground uppercase tracking-wider">
            {t('activity:agentRoster.cost')}
          </span>
          <div className="text-lg font-mono font-semibold mt-0.5 text-success">
            {fmtCost(agent.costUsd)}
          </div>
        </div>
        <div className="ws-metric rounded-lg border bg-card p-2">
          <span className="text-[10px] sm:text-[9px] text-muted-foreground uppercase tracking-wider">
            {t('activity:agentRoster.context')}
          </span>
          <div className="text-lg font-mono font-semibold mt-0.5">{ctxPct}%</div>
        </div>
      </div>

      {/* Context bar */}
      {agent.maxContext > 0 && (
        <div className="space-y-1">
          <div className="flex justify-between text-[10px]">
            <span className="text-muted-foreground">{t('activity:agentRoster.contextWindow')}</span>
            <span
              className={cn(
                'tabular font-medium',
                ctxPct >= 85 ? 'text-destructive' : ctxPct >= 70 ? 'text-warning' : 'text-success',
              )}
            >
              {agent.ctxTokens.toLocaleString()} / {agent.maxContext.toLocaleString()} tokens
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                'h-full rounded-full transition-all',
                ctxPct >= 85 ? 'bg-destructive' : ctxPct >= 70 ? 'bg-warning' : 'bg-primary',
              )}
              style={{ width: `${Math.max(2, ctxPct)}%` }}
            />
          </div>
        </div>
      )}

      {/* Current tool */}
      {hasTool && (
        <div
          className={cn(
            'flex items-center gap-2 rounded-lg border px-3 py-2',
            agent.status === 'running'
              ? 'border-primary/30 bg-primary/[0.04]'
              : 'border-border bg-muted/30',
          )}
        >
          <Wrench
            className={cn(
              'h-4 w-4',
              agent.status === 'running' ? 'text-primary animate-pulse' : 'text-muted-foreground',
            )}
          />
          <span className="text-sm font-mono">{agent.currentTool ?? agent.lastTool}</span>
          <span className="text-[10px] text-muted-foreground ml-auto">
            {agent.currentTool ? t('activity:agentRoster.running') : 'Last tool'}
          </span>
        </div>
      )}

      {/* Error */}
      {agent.error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3">
          <span className="text-[10px] font-semibold text-destructive uppercase tracking-wider">
            {t('activity:agentRoster.error')}
          </span>
          <p className="text-xs text-destructive/90 mt-1">{agent.error.message}</p>
        </div>
      )}

      {/* Tool log */}
      {agent.toolLog.length > 0 && (
        <div className="space-y-1">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
            Tool Log ({agent.toolLog.length})
          </span>
          <div className="space-y-0.5">
            {agent.toolLog.slice(0, 10).map((tl, i) => (
              <div
                key={`${tl.name}-${i}`}
                className={cn(
                  'flex items-center gap-2 rounded px-2 py-1 text-[10px] font-mono',
                  tl.ok ? 'bg-muted/30' : 'bg-destructive/5 border border-destructive/20',
                )}
              >
                <span className={cn('led shrink-0', tl.ok ? 'text-success' : 'text-destructive')} />
                <span className="truncate flex-1">{tl.name}</span>
                <span className="tabular text-muted-foreground">{tl.durationMs}ms</span>
                {!tl.ok && <span className="text-destructive">✗</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Budget warning */}
      {agent.budgetWarning && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-warning/10 border border-warning/25 text-xs">
          <Zap className="h-3.5 w-3.5 text-warning shrink-0" />
          <span className="text-warning">
            Budget: {agent.budgetWarning.kind} limit ({agent.budgetWarning.used}/
            {agent.budgetWarning.limit})
          </span>
        </div>
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════
//  TAB: Roster Catalog
// ══════════════════════════════════════════════════════════════════════
