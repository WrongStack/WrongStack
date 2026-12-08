/**
 * AnalyticsDashboard — live analytics view, shared by the WebUI and the desktop app.
 *
 * Fetches from /api/analytics (event buffer), /api/sessions (session
 * registry), and the engine's stats.get reply to render a card-based
 * analytics overview with tool usage, cost, and event breakdowns. Requests
 * go through the application's SurfaceHost.
 *
 * Usage: <AnalyticsDashboard /> — standalone, auto-polls every 10s.
 */
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Cpu,
  DollarSign,
  Loader2,
  MessageSquare,
  Terminal,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { surfaceClient, surfaceFetch, useSurfaceHost } from '../host';
import { displayDecimal, displayLocale, useAppTranslation } from '../lib/i18n';
import { usePagination } from '../lib/usePagination';
import { PageMotif } from '../ui/PageMotif';
import { Pagination } from '../ui/pagination';
import { type LiveSessionRow as LiveSession, LiveSessionsPanel } from './LiveSessionsPanel';

// ── Types ─────────────────────────────────────────────────────────────

interface AnalyticsSummary {
  totalEvents: number;
  uniqueEvents: number;
  uniqueCategories: number;
  eventBreakdown: Record<string, number>;
  categoryBreakdown: Record<string, number>;
  oldestTimestamp: string | null;
  newestTimestamp: string | null;
}

interface AnalyticsEvent {
  event: string;
  category: string;
  label?: string;
  value?: number;
  metadata?: Record<string, unknown>;
  timestamp: string;
  sessionId?: string;
  userAgent?: string;
}

interface StatsPayload {
  sessionId: string;
  provider: string;
  model: string;
  usage: { input: number; output: number; cacheRead?: number };
  cache: {
    readTokens: number;
    writeTokens: number;
    hitRatio: number;
    providers?: Array<{
      provider: string;
      input: number;
      cacheRead: number;
      cacheWrite: number;
      hitRatio: number;
    }>;
  };
  cost: number;
  messages: number;
  readFiles: number;
  tools: number;
  sideEffectCount: number;
  elapsedMs: number;
}

// ── Helpers ────────────────────────────────────────────────────────────

function fmtDuration(ms: number): string {
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ${sec % 60}s`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ${min % 60}m`;
  return `${Math.floor(h / 24)}d`;
}

function fmtTokens(n: number): string {
  if (n >= 999_950) return `${displayDecimal(n / 1_000_000, 1)}M`; // 1000.0K carries to M
  if (n >= 1_000) return `${displayDecimal(n / 1_000, 1)}K`;
  return String(n);
}

function fmtCost(n: number): string {
  // Nothing spent reads as "$0.00"; four decimals only for a real sub-cent cost.
  if (n > 0 && n < 0.01) return `$${displayDecimal(n, 4)}`;
  if (n < 1) return `$${displayDecimal(n, 2)}`;
  return `$${displayDecimal(n, 2)}`;
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString(displayLocale(), {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function eventColor(event: string): string {
  if (event.includes('error') || event.includes('fail')) return 'text-destructive';
  if (event.includes('warn')) return 'text-warning';
  if (event.includes('success') || event.includes('complete')) return 'text-success';
  return 'text-muted-foreground';
}

// ── Card wrappers ──────────────────────────────────────────────────────

function StatCard({
  icon,
  label,
  value,
  sub,
  color = 'text-muted-foreground',
}: {
  icon: React.ReactNode;
  label: string;
  value: string | number;
  sub?: string | undefined;
  color?: string | undefined;
}) {
  return (
    <div className="ws-metric flex min-w-0 flex-col items-start gap-3 border border-border/70 bg-card/75 p-4 shadow-sm sm:flex-row">
      <div className={`ws-metric-icon mt-0.5 ${color}`}>{icon}</div>
      <div className="min-w-0 max-w-full break-words">
        <div className="ws-metric-value text-foreground">{value}</div>
        <div className="mt-0.5 text-xs text-muted-foreground">{label}</div>
        {sub ? <div className="mt-1 text-xs text-muted-foreground/70">{sub}</div> : null}
      </div>
    </div>
  );
}

// ── Main component ─────────────────────────────────────────────────────

/**
 * `heading` lets a host title the page as its navigation does. `uiEvents: false` says the host
 * records no interface events (the desktop): the event sections, empty by construction, are
 * left out. `hostSession: false` says the engine answering is not one the user converses in
 * (the desktop's project engine): its session cost, duration and usage would read as zero, so
 * the live sessions of the project and their agents are shown instead.
 */
export function AnalyticsDashboard({
  heading,
  uiEvents = true,
  hostSession = true,
}: {
  heading?: string | undefined;
  uiEvents?: boolean | undefined;
  hostSession?: boolean | undefined;
} = {}) {
  const { t } = useAppTranslation();
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [events, setEvents] = useState<AnalyticsEvent[]>([]);
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [stats, setStats] = useState<StatsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [, setStatsLoading] = useState(false);

  const summarySeqRef = useRef(0);
  const eventsSeqRef = useRef(0);
  const [eventsError, setEventsError] = useState(false);
  const sessionsSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      summarySeqRef.current += 1;
      eventsSeqRef.current += 1;
      sessionsSeqRef.current += 1;
    };
  }, []);

  // Fetch from /api/analytics/summary
  const fetchSummary = useCallback(async () => {
    const seq = ++summarySeqRef.current;
    try {
      const res = await surfaceFetch('/api/analytics/summary');
      if (summarySeqRef.current !== seq || !mountedRef.current) return;
      if (res.ok) {
        const data = (await res.json()) as AnalyticsSummary;
        if (summarySeqRef.current !== seq || !mountedRef.current) return;
        setSummary(data);
      }
    } catch {
      // silently fail
    }
  }, []);

  // Fetch from /api/analytics
  const fetchEvents = useCallback(async () => {
    const seq = ++eventsSeqRef.current;
    try {
      const res = await surfaceFetch('/api/analytics?limit=50');
      if (eventsSeqRef.current !== seq || !mountedRef.current) return;
      if (!res.ok) {
        setEventsError(true);
        return;
      }
      const data = (await res.json()) as { events: AnalyticsEvent[] };
      if (eventsSeqRef.current !== seq || !mountedRef.current) return;
      setEvents(data.events);
      setEventsError(false);
    } catch {
      if (eventsSeqRef.current === seq && mountedRef.current) setEventsError(true);
    }
  }, []);

  // Fetch from /api/sessions
  const fetchSessions = useCallback(async () => {
    const seq = ++sessionsSeqRef.current;
    try {
      const res = await surfaceFetch('/api/sessions');
      if (sessionsSeqRef.current !== seq || !mountedRef.current) return;
      if (res.ok) {
        const data = (await res.json()) as LiveSession[];
        if (sessionsSeqRef.current !== seq || !mountedRef.current) return;
        setSessions(data);
      }
    } catch {
      // silently fail
    }
  }, []);

  const statsInFlightRef = useRef(false);
  const statsCleanupRef = useRef<(() => void) | null>(null);

  // Request stats.get via WS
  const fetchStats = useCallback(async () => {
    if (statsInFlightRef.current) return;
    statsInFlightRef.current = true;
    setStatsLoading(true);
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cleanup: (() => void) | null = null;
    let settled = false;
    const finish = () => {
      settled = true;
      statsInFlightRef.current = false;
      cleanup?.();
      if (statsCleanupRef.current === finish) statsCleanupRef.current = null;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };
    statsCleanupRef.current = finish;
    try {
      const client = surfaceClient();
      cleanup = client.on('stats.get', (msg: unknown) => {
        const payload = (msg as { payload: StatsPayload }).payload;
        finish();
        if (!mountedRef.current) return;
        setStats(payload);
        setStatsLoading(false);
      });
      client.send?.({ type: 'stats.get', payload: {} }, { echoToChat: false });

      // Timeout guard: clear listener after 8s so stale handlers don't pile up.
      if (!settled) {
        timer = setTimeout(() => {
          finish();
          if (mountedRef.current) setStatsLoading(false);
        }, 8000);
      }
    } catch {
      finish();
      if (mountedRef.current) setStatsLoading(false);
    }
  }, []);

  // Poll all endpoints every 10s
  useEffect(() => {
    const load = () => {
      void Promise.all([fetchSummary(), fetchEvents(), fetchSessions(), fetchStats()]).finally(
        () => {
          if (mountedRef.current) setLoading(false);
        },
      );
    };
    load();
    const id = setInterval(load, 10_000);
    return () => {
      clearInterval(id);
      statsCleanupRef.current?.();
    };
  }, [fetchSummary, fetchEvents, fetchSessions, fetchStats]);

  // Compute derived stats. Memoized to avoid redoing the reduce/sort work on
  // every render — the inputs (sessions, summary) only change once per 10s poll.
  const { totalAgents, activeAgents, totalToolCalls, totalIterations } = useMemo(() => {
    let agents = 0;
    let active = 0;
    let tools = 0;
    let iters = 0;
    for (const s of sessions) {
      for (const a of s.agents) {
        agents++;
        if (a.status === 'running') active++;
        tools += a.toolCalls;
        iters += a.iterations;
      }
    }
    return {
      totalAgents: agents,
      activeAgents: active,
      totalToolCalls: tools,
      totalIterations: iters,
    };
  }, [sessions]);

  // Top event categories for the breakdown (sorted by count)
  const categoryEntries = useMemo(
    () =>
      summary
        ? Object.entries(summary.categoryBreakdown)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 8)
        : [],
    [summary],
  );

  // Top event names
  const eventEntries = useMemo(
    () =>
      summary
        ? Object.entries(summary.eventBreakdown)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10)
        : [],
    [summary],
  );

  // Health counters — error/warning event totals, derived from summary.
  const errorCount = useMemo(() => {
    if (!summary) return 0;
    let total = 0;
    for (const [k, v] of Object.entries(summary.eventBreakdown)) {
      if (k.toLowerCase().includes('error')) total += v;
    }
    return total;
  }, [summary]);

  const warningCount = useMemo(() => {
    if (!summary) return 0;
    let total = 0;
    for (const [k, v] of Object.entries(summary.eventBreakdown)) {
      if (k.toLowerCase().includes('warn')) total += v;
    }
    return total;
  }, [summary]);

  // Recent events reversed for display (newest first). Memoize to avoid
  // allocating a fresh array on every render.
  const reversedEvents = useMemo(() => [...events].reverse(), [events]);
  const eventPage = usePagination(reversedEvents, 20);
  const scrollRef = useSurfaceHost().useScrollRestore<HTMLDivElement>('analytics');

  if (loading) {
    return (
      <div
        ref={scrollRef}
        className="flex h-full min-h-0 items-center justify-center bg-[hsl(var(--surface-2)/0.45)] p-4"
      >
        <div className="ws-surface flex items-center gap-2 rounded-xl px-4 py-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
          {t('activity:analytics.loading')}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={scrollRef}
      className="h-full min-h-0 min-w-0 overflow-y-auto overscroll-contain bg-[hsl(var(--surface-2)/0.45)] p-4 sm:p-6"
    >
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
        {/* ── Header ── */}
        <div className="ws-page-header rounded-xl border border-border/70">
          <PageMotif kind="chart" />
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-2">
              <BarChart3 className="h-4 w-4 text-primary" />
              <h1 className="truncate">{heading ?? t('activity:analytics.heading')}</h1>
            </div>
            <span className="text-xs text-muted-foreground">
              {t('activity:analytics.autoRefresh')}
            </span>
          </div>
        </div>

        {/* ── Scrollable content ── */}
        <div className="min-w-0 space-y-5">
          {/* ── Row 1: Overview cards ── */}
          <div
            className={`grid grid-cols-2 md:grid-cols-3 ${uiEvents && hostSession ? 'lg:grid-cols-6' : 'lg:grid-cols-3'} gap-3`}
          >
            <StatCard
              icon={<Activity className="h-4 w-4" />}
              label={t('activity:analytics.liveSessions')}
              value={sessions.length}
              color="text-primary"
            />
            <StatCard
              icon={<Users className="h-4 w-4" />}
              label={t('activity:analytics.agents')}
              value={`${activeAgents}/${totalAgents}`}
              sub={
                activeAgents > 0
                  ? t('activity:analytics.agentsActive', { count: activeAgents })
                  : undefined
              }
              color="text-success"
            />
            {uiEvents && (
              <StatCard
                icon={<MessageSquare className="h-4 w-4" />}
                label={t('activity:analytics.totalEvents')}
                value={summary?.totalEvents ?? 0}
                sub={t('activity:analytics.categoriesSub', {
                  count: summary?.uniqueCategories ?? 0,
                })}
                color="text-warning"
              />
            )}
            <StatCard
              icon={<Terminal className="h-4 w-4" />}
              label={t('activity:analytics.toolCalls')}
              value={totalToolCalls}
              sub={t('activity:analytics.iterationsSub', { count: totalIterations })}
              color="text-success"
            />
            {hostSession && (
              <>
                <StatCard
                  icon={<DollarSign className="h-4 w-4" />}
                  label={t('activity:analytics.sessionCost')}
                  value={stats ? fmtCost(stats.cost) : '—'}
                  sub={
                    stats
                      ? t('activity:analytics.tokensSub', {
                          input: fmtTokens(stats.usage.input),
                          output: fmtTokens(stats.usage.output),
                        })
                      : undefined
                  }
                  color="text-primary"
                />
                <StatCard
                  icon={<Cpu className="h-4 w-4" />}
                  label={t('activity:analytics.sessionDuration')}
                  value={stats ? fmtDuration(stats.elapsedMs) : '—'}
                  sub={
                    stats
                      ? t('activity:analytics.messagesSub', { count: stats.messages })
                      : undefined
                  }
                  color="text-muted-foreground"
                />
              </>
            )}
          </div>

          {/* ── Row 2: Breakdowns ── */}
          {uiEvents && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Category breakdown */}
              <div className="ws-panel rounded-xl border border-border/70 bg-card/75 p-4 shadow-sm">
                <h2 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase text-muted-foreground">
                  <TrendingUp className="h-3.5 w-3.5 text-primary" />
                  {t('activity:analytics.eventsByCategory')}
                </h2>
                {categoryEntries.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {t('activity:analytics.noEvents')}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {categoryEntries.map(([cat, count]) => {
                      const maxCount = categoryEntries[0]?.[1] ?? 1;
                      const pct = Math.round((count / maxCount) * 100);
                      return (
                        <div
                          key={cat}
                          className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_2.5rem] items-center gap-2 text-xs"
                        >
                          <span className="min-w-0 truncate text-foreground">{cat}</span>
                          <div className="h-4 overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-primary/70 transition-all"
                              style={{ width: `${Math.max(pct, 4)}%` }}
                            />
                          </div>
                          <span className="text-right tabular-nums text-muted-foreground">
                            {count}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Tool usage / Event breakdown */}
              <div className="ws-panel rounded-xl border border-border/70 bg-card/75 p-4 shadow-sm">
                <h2 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase text-muted-foreground">
                  <BarChart3 className="h-3.5 w-3.5 text-warning" />
                  {t('activity:analytics.topEvents')}
                </h2>
                {eventEntries.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {t('activity:analytics.noEvents')}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {eventEntries.map(([evt, count]) => {
                      const maxCount = eventEntries[0]?.[1] ?? 1;
                      const pct = Math.round((count / maxCount) * 100);
                      return (
                        <div
                          key={evt}
                          className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_2.5rem] items-center gap-2 text-xs"
                        >
                          <span className={`min-w-0 truncate ${eventColor(evt)}`}>{evt}</span>
                          <div className="h-4 overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-warning/70 transition-all"
                              style={{ width: `${Math.max(pct, 4)}%` }}
                            />
                          </div>
                          <span className="text-right tabular-nums text-muted-foreground">
                            {count}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── Row 3: Current session stats & error alert ── */}
          {hostSession && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Session usage detail */}
              <div className="ws-panel rounded-xl border border-border/70 bg-card/75 p-4 shadow-sm">
                <h2 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase text-muted-foreground">
                  <DollarSign className="h-3.5 w-3.5 text-primary" />
                  {t('activity:analytics.activeSessionUsage')}
                </h2>
                {stats ? (
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="min-w-0 rounded-lg border border-border/70 bg-background/50 px-3 py-2">
                      <span className="text-muted-foreground">
                        {t('activity:analytics.provider')}
                      </span>
                      <p className="mt-0.5 truncate font-mono text-foreground">{stats.provider}</p>
                    </div>
                    <div className="min-w-0 rounded-lg border border-border/70 bg-background/50 px-3 py-2">
                      <span className="text-muted-foreground">{t('activity:analytics.model')}</span>
                      <p className="mt-0.5 truncate font-mono text-foreground">{stats.model}</p>
                    </div>
                    <div className="rounded-lg border border-border/70 bg-background/50 px-3 py-2">
                      <span className="text-muted-foreground">
                        {t('activity:analytics.inputTokens')}
                      </span>
                      <p className="mt-0.5 tabular-nums text-foreground">
                        {fmtTokens(stats.usage.input)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border/70 bg-background/50 px-3 py-2">
                      <span className="text-muted-foreground">
                        {t('activity:analytics.outputTokens')}
                      </span>
                      <p className="mt-0.5 tabular-nums text-foreground">
                        {fmtTokens(stats.usage.output)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border/70 bg-background/50 px-3 py-2">
                      <span className="text-muted-foreground">
                        {t('activity:analytics.cacheRatio')}
                      </span>
                      <p className="mt-0.5 tabular-nums text-foreground">
                        {displayDecimal(stats.cache.hitRatio * 100, 1)}%
                      </p>
                    </div>
                    <div className="rounded-lg border border-border/70 bg-background/50 px-3 py-2">
                      <span className="text-muted-foreground">
                        {t('activity:analytics.filesRead')}
                      </span>
                      <p className="mt-0.5 tabular-nums text-foreground">{stats.readFiles}</p>
                    </div>
                    {(stats.cache.providers?.length ?? 0) > 0 ? (
                      <div className="col-span-2 rounded-lg border border-border/70 bg-background/50 px-3 py-2">
                        <span className="text-muted-foreground">
                          {t('activity:analytics.providerCacheBreakdown')}
                        </span>
                        <div className="mt-1.5 space-y-1">
                          {stats.cache.providers?.map((provider) => (
                            <div
                              key={provider.provider}
                              className="flex flex-wrap items-center justify-between gap-x-3 font-mono"
                            >
                              <span className="text-foreground">{provider.provider}</span>
                              <span className="tabular-nums text-success">
                                {t('activity:contextText.cacheHit', {
                                  pct: displayDecimal(provider.hitRatio * 100, 1),
                                })}
                              </span>
                              <span className="tabular-nums text-muted-foreground">
                                {t('activity:contextText.cacheReadWrite', {
                                  read: fmtTokens(provider.cacheRead),
                                  write: fmtTokens(provider.cacheWrite),
                                })}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {t('activity:analytics.noSession')}
                  </p>
                )}
              </div>

              {/* Error/warning indicator */}
              {uiEvents && (
                <div className="ws-panel rounded-xl border border-border/70 bg-card/75 p-4 shadow-sm">
                  <h2 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase text-muted-foreground">
                    <AlertTriangle className="h-3.5 w-3.5 text-warning" />
                    {t('activity:analytics.healthErrors')}
                  </h2>
                  <div className="space-y-2 text-xs">
                    {summary ? (
                      <>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">
                            {t('activity:analytics.errorEvents')}
                          </span>
                          <span className="tabular-nums text-destructive">{errorCount}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">
                            {t('activity:analytics.warningEvents')}
                          </span>
                          <span className="tabular-nums text-warning">{warningCount}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">
                            {t('activity:analytics.cacheHitRate')}
                          </span>
                          <span className="tabular-nums text-success">
                            {stats ? `${displayDecimal(stats.cache.hitRatio * 100, 1)}%` : '—'}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">
                            {t('activity:analytics.totalCategories')}
                          </span>
                          <span className="tabular-nums text-foreground">
                            {summary.uniqueCategories}
                          </span>
                        </div>
                      </>
                    ) : (
                      <p className="text-muted-foreground">{t('activity:analytics.waitingData')}</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {!hostSession && <LiveSessionsPanel sessions={sessions} />}

          {/* ── Row 4: Recent events stream ── */}
          {uiEvents && (
            <div className="ws-panel rounded-xl border border-border/70 bg-card/75 p-4 shadow-sm">
              <h2 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase text-muted-foreground">
                <Activity className="h-3.5 w-3.5 text-primary" />
                {t('activity:analytics.recentEvents')}
              </h2>
              {eventsError && (
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <p role="alert" className="text-destructive">
                    {t('activity:analytics.eventsUnavailable')}
                  </p>
                  <button
                    type="button"
                    className="rounded border border-border px-2 py-1 focus-visible:outline-ring pointer-coarse:min-h-11"
                    onClick={() => void fetchEvents()}
                  >
                    {t('common:action.retry')}
                  </button>
                </div>
              )}
              {events.length === 0 ? (
                !eventsError && (
                  <p className="text-xs text-muted-foreground">
                    {uiEvents
                      ? t('activity:analytics.noRecentEvents')
                      : t('activity:analytics.noEvents')}
                  </p>
                )
              ) : (
                <div className="max-h-64 space-y-1 overflow-y-auto">
                  {eventPage.pageItems.map((evt, i) => (
                    <div
                      key={`${evt.timestamp}-${i}`}
                      className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2 gap-y-1 rounded px-2 py-1 text-xs hover:bg-muted/60 md:grid-cols-[4rem_minmax(0,7rem)_minmax(0,6rem)_minmax(0,1fr)]"
                    >
                      <span className="tabular-nums text-muted-foreground/70">
                        {fmtTime(evt.timestamp)}
                      </span>
                      <span className={`min-w-0 wrap-anywhere ${eventColor(evt.event)}`}>
                        {evt.event}
                      </span>
                      <span className="col-start-2 min-w-0 wrap-anywhere text-muted-foreground md:col-start-auto">
                        {evt.category}
                      </span>
                      <span className="col-start-2 min-w-0 wrap-anywhere text-foreground/80 md:col-start-auto">
                        {evt.label ?? evt.sessionId ?? ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <Pagination
                page={eventPage.page}
                pageSize={eventPage.pageSize}
                totalItems={eventPage.totalItems}
                onPageChange={eventPage.setPage}
                compact
                itemLabel="events"
                className="mt-3 rounded-lg border"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
