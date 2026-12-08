import {
  Activity,
  AlertCircle,
  BarChart3,
  Clock,
  Eye,
  FileWarning,
  Gauge,
  RefreshCw,
  Server,
  TrendingUp,
} from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import { surfaceFetch, useSurfaceHost } from '../host';
import { displayDecimal, displayLocale, useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';
import { PageMotif } from '../ui/PageMotif';
import type { DebugData, FileWatcherMetrics, SystemMetrics } from './DebugDashboardParts.js';
import { formatByteRate, formatBytes, formatUptime, MetricCard } from './DebugDashboardParts.js';

function ProcessCell({
  label,
  children,
  className,
}: {
  label?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <td
      // biome-ignore lint/a11y/noRedundantRoles: Compact layout changes the cell display; retain its table role.
      role="cell"
      className={cn(
        'block min-w-0 border-b border-border/50 px-3 py-2 wrap-anywhere @5xl:table-cell @5xl:border-0 @5xl:py-3',
        className,
      )}
    >
      {label && (
        <div aria-hidden="true" className="mb-1 font-medium text-foreground @5xl:hidden">
          {label}
        </div>
      )}
      {children}
    </td>
  );
}

/**
 * `after` is a host's own section, shown under the engine's diagnostics. `heading` and
 * `subtitle` let a host name the page as its navigation does (the desktop's "Engine diagnostics").
 */
export function DebugDashboard({
  after,
  heading,
  subtitle,
}: {
  after?: ReactNode | undefined;
  heading?: string | undefined;
  subtitle?: string | undefined;
} = {}) {
  const { t } = useAppTranslation();
  const processesHeading = useId();
  const indexHeading = useId();
  const watcherHeading = useId();
  const scrollRef = useSurfaceHost().useScrollRestore<HTMLDivElement>('debug');
  const [data, setData] = useState<DebugData>({
    fileWatcher: null,
    system: null,
    lastUpdated: null,
    error: null,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [refreshInterval, setRefreshInterval] = useState<number>(2000);
  const fetchSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      fetchSeqRef.current += 1;
    };
  }, []);

  const fetchMetrics = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    try {
      const [watcherRes, systemRes] = await Promise.all([
        surfaceFetch('/debug/watcher-metrics'),
        surfaceFetch('/debug/system', { cache: 'no-store' }),
      ]);
      if (!mountedRef.current || fetchSeqRef.current !== seq) return;
      let watcherData: FileWatcherMetrics | null = null;
      const watcherContentType = watcherRes.headers.get('content-type') ?? '';
      if (watcherRes.ok && watcherContentType.includes('application/json')) {
        watcherData = await watcherRes.json();
      }

      if (!systemRes.ok) throw new Error(`System metrics request failed (${systemRes.status})`);
      const systemData = (await systemRes.json()) as SystemMetrics;
      if (!mountedRef.current || fetchSeqRef.current !== seq) return;

      setData({
        fileWatcher: watcherData,
        system: systemData,
        lastUpdated: new Date(),
        error: null,
      });
    } catch (err) {
      if (!mountedRef.current || fetchSeqRef.current !== seq) return;
      setData((prev) => ({
        ...prev,
        // A body that is not JSON says nothing a reader can act on ("Unexpected end of input").
        error:
          err instanceof Error && !(err instanceof SyntaxError)
            ? err.message
            : t('activity:debug.fetchFailed'),
      }));
    } finally {
      if (mountedRef.current && fetchSeqRef.current === seq) setIsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    fetchMetrics();
    const interval = setInterval(fetchMetrics, refreshInterval);
    return () => clearInterval(interval);
  }, [fetchMetrics, refreshInterval]);

  const handleRefresh = () => {
    setIsLoading(true);
    void fetchMetrics();
  };

  // Three states, not two. `fileWatcher === null` means the metrics request
  // itself did not deliver usable JSON (non-OK, 503, unauthorized, or an HTML
  // response from a dev server). That is *not* evidence the watcher stopped —
  // collapsing it into "Stopped" made a stale server build, an auth failure,
  // and a genuinely dead watcher all render identically.
  const watcher = data.fileWatcher;
  const watcherStatus = !watcher
    ? t('activity:debug.unavailable')
    : watcher.watcherActive
      ? t('activity:debug.running')
      : t('activity:debug.stopped');
  const watcherStatusColor = !watcher
    ? 'text-muted-foreground'
    : watcher.watcherActive
      ? 'text-success'
      : 'text-destructive';
  // The three numeric File Watcher cards share the status card's failure mode:
  // with no metrics object there is no reading at all. `?? 0` rendered a
  // failed fetch as a confident zero, so a 503 looked like an idle-but-healthy
  // watcher. They now surface the same unavailable state instead.
  const watcherValue = (reading: number | undefined): string | number =>
    watcher ? (reading ?? 0) : t('activity:debug.unavailable');
  const watcherValueColor = (healthy: string): string =>
    watcher ? healthy : 'text-muted-foreground';
  const indexConnection = data.system?.codebaseIndexServer;
  const indexHealth = indexConnection?.connected ? indexConnection.health : undefined;
  const indexSample = indexHealth?.server;
  const unavailableReading = t('activity:debug.unavailable');
  const indexConnectionDetails = [
    indexConnection?.connected && indexConnection.pid ? `PID ${indexConnection.pid}` : null,
    indexHealth?.latencyMs != null ? `RTT ${indexHealth.latencyMs}ms` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      ref={scrollRef}
      className="h-full min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain bg-[hsl(var(--surface-2)/0.45)] p-4 sm:p-6"
    >
      <div className="mx-auto flex max-w-7xl flex-col gap-5">
        {/* Header */}
        <div className="ws-page-header rounded-xl border border-border/70">
          <PageMotif kind="system" />
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <h1 className="flex items-center gap-2">
                <BarChart3 className="size-5 shrink-0 text-primary" />
                <span className="min-w-0 wrap-anywhere">
                  {heading ?? t('activity:debug.heading')}
                </span>
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {subtitle ?? t('activity:debug.subtitle')}
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <label className="flex min-w-0 items-center gap-2 text-sm">
                <RefreshCw className="w-4 h-4 text-muted-foreground" />
                <span className="shrink-0 text-muted-foreground">
                  {t('activity:debug.refreshLabel')}
                </span>
                <select
                  value={refreshInterval}
                  onChange={(e) => setRefreshInterval(Number(e.target.value))}
                  className="h-9 rounded-md border border-border/70 bg-background/70 px-2 text-sm focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:h-11"
                >
                  <option value={1000}>1s</option>
                  <option value={2000}>2s</option>
                  <option value={5000}>5s</option>
                  <option value={10000}>10s</option>
                </select>
              </label>
              <button
                type="button"
                onClick={handleRefresh}
                disabled={isLoading}
                className="inline-flex min-h-9 items-center justify-center gap-2 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground shadow-sm shadow-primary/15 hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50 pointer-coarse:min-h-11"
              >
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
                {t('common:action.refresh')}
              </button>
            </div>
          </div>
        </div>

        {/* Last Updated */}
        {data.lastUpdated && (
          <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-card/55 px-3 py-2 text-sm text-muted-foreground">
            <Clock className="w-4 h-4" />
            {t('activity:debug.lastUpdated', {
              time: data.lastUpdated.toLocaleTimeString(displayLocale()),
            })}
          </div>
        )}

        {/* Error Display */}
        {data.error && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-destructive/25 bg-destructive/10 p-4 text-destructive"
          >
            <AlertCircle className="w-5 h-5 flex-shrink-0" />
            <div className="min-w-0 wrap-anywhere">
              <p className="font-medium">{t('activity:debug.fetchFailed')}</p>
              {data.error !== t('activity:debug.fetchFailed') && (
                <p className="text-sm opacity-80">{data.error}</p>
              )}
            </div>
          </div>
        )}

        {isLoading && !data.system && !data.fileWatcher && !data.error && (
          <p role="status" className="text-sm text-muted-foreground">
            {t('activity:debug.reading')}
          </p>
        )}
        {/* Nothing read yet: every card would be "Unavailable" or an invented zero. */}
        {!data.system && !data.fileWatcher ? null : (
          <>
            {/* File Watcher Section */}
            <section aria-labelledby={watcherHeading}>
              <h2
                id={watcherHeading}
                className="mb-3 flex items-center gap-2 text-sm font-semibold text-muted-foreground"
              >
                <Eye className="h-4 w-4 text-primary" />
                {t('activity:debug.fileWatcher')}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <MetricCard
                  title={t('activity:debug.watcherStatus')}
                  value={watcherStatus}
                  icon={Server}
                  color={watcherStatusColor}
                />
                <MetricCard
                  title={t('activity:debug.activeProjects')}
                  value={watcherValue(watcher?.activeProjects)}
                  subtitle={t('activity:debug.projectsWatched')}
                  icon={FileWarning}
                  color={watcherValueColor('text-primary')}
                />
                <MetricCard
                  title={t('activity:debug.fileChanges')}
                  value={watcherValue(watcher?.fileChangesDetected)}
                  subtitle={t('activity:debug.totalDetected')}
                  icon={Activity}
                  color={watcherValueColor('text-primary')}
                  trend={watcher ? 'neutral' : undefined}
                />
                <MetricCard
                  title={t('activity:debug.filesProcessed')}
                  value={watcherValue(watcher?.filesProcessed)}
                  subtitle={t('activity:debug.afterHash')}
                  icon={Gauge}
                  color={watcherValueColor('text-success')}
                />
              </div>

              {/* Without watcher metrics these counters have no reading; zeros would claim one. */}
              {watcher && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mt-4">
                  <MetricCard
                    title={t('activity:debug.broadcastsSent')}
                    value={data.fileWatcher?.broadcastsSent ?? 0}
                    subtitle={t('activity:debug.toClients')}
                    icon={TrendingUp}
                    color="text-success"
                  />
                  <MetricCard
                    title={t('activity:debug.debounceResets')}
                    value={data.fileWatcher?.debounceResets ?? 0}
                    subtitle={t('activity:debug.rapidWrites')}
                    icon={RefreshCw}
                    color="text-warning"
                  />
                  <MetricCard
                    title={t('activity:debug.avgDebounce')}
                    value={`${displayDecimal(data.fileWatcher?.averageDebounceDelayMs ?? 0, 1)}ms`}
                    subtitle={t('activity:debug.actualDelay')}
                    icon={Clock}
                    color="text-warning"
                  />
                  <MetricCard
                    title={t('activity:debug.totalDelay')}
                    value={`${displayDecimal(data.fileWatcher?.totalDebounceDelayMs ?? 0, 0)}ms`}
                    subtitle={t('activity:debug.sumDelays')}
                    icon={BarChart3}
                    color="text-primary"
                  />
                </div>
              )}
            </section>

            {/* WebUI server process section */}
            <section>
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-muted-foreground">
                <Gauge className="h-4 w-4 text-primary" />
                {t('activity:debugDash.webuiServerProcess')}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <MetricCard
                  title={t('activity:debugDash.processRamRss')}
                  value={formatBytes(data.system?.memoryUsage?.rss ?? 0)}
                  subtitle={data.system ? `PID ${data.system.pid}` : undefined}
                  icon={Server}
                  color="text-primary"
                />
                <MetricCard
                  title={t('activity:debug.heapUsed')}
                  value={formatBytes(data.system?.memoryUsage?.heapUsed ?? 0)}
                  subtitle={t('activity:debug.jsHeap')}
                  icon={BarChart3}
                  color="text-primary"
                />
                <MetricCard
                  title={t('activity:debug.heapTotal')}
                  value={formatBytes(data.system?.memoryUsage?.heapTotal ?? 0)}
                  subtitle={t('activity:debug.totalHeap')}
                  icon={BarChart3}
                  color="text-success"
                />
                <MetricCard
                  title={t('activity:debugDash.v8HeapLimit')}
                  value={formatBytes(data.system?.heapLimit ?? 0)}
                  subtitle={t('activity:debugDash.oldSpaceCeiling')}
                  icon={Gauge}
                  color="text-warning"
                />
                <MetricCard
                  title={t('activity:debugDash.serverUptime')}
                  value={formatUptime(data.system?.uptime ?? 0)}
                  subtitle={t('activity:debugDash.sinceProcessStart')}
                  icon={Clock}
                  color="text-primary"
                />
              </div>
            </section>

            {/* Cross-process flight recorder: newest heap sample per PID. */}
            <section className="@container">
              <h2
                id={processesHeading}
                className="mb-3 flex items-center gap-2 text-sm font-semibold text-muted-foreground"
              >
                <Activity className="h-4 w-4 text-primary" />
                {t('activity:debugDash.liveWrongstackProcesses')}
              </h2>
              <div className="@5xl:overflow-hidden @5xl:rounded-xl @5xl:border @5xl:border-border/70 @5xl:bg-card/75 @5xl:shadow-sm">
                {/* biome-ignore-start lint/a11y/noRedundantRoles: Keep table navigation when a compact layout changes element display. */}
                <table
                  role="table"
                  aria-labelledby={processesHeading}
                  className={cn(
                    'w-full text-left text-xs',
                    data.system?.processes?.length ? 'block @5xl:table' : 'hidden',
                  )}
                >
                  <thead
                    role="rowgroup"
                    className="sr-only border-b border-border/70 bg-muted/35 text-muted-foreground @5xl:not-sr-only @5xl:table-header-group"
                  >
                    <tr role="row" className="@5xl:table-row">
                      <th scope="col" className="px-3 py-2 font-medium">
                        {t('activity:debugDash.surface')}
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        {t('activity:debugDash.memory')}
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        {t('activity:debugDash.growthSignal')}
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        {t('activity:debugDash.workload')}
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        {t('activity:debugDash.hqOfflineQueue')}
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        {t('activity:debugDash.resourcesHotspot')}
                      </th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup" className="grid gap-3 @5xl:table-row-group">
                    {(data.system?.processes ?? []).map((processSample) => {
                      const workload = [
                        processSample.workload.messages !== undefined
                          ? `${processSample.workload.messages} msgs`
                          : undefined,
                        processSample.workload.messageEstimatedTokens !== undefined
                          ? `${processSample.workload.messageEstimatedTokens.toLocaleString(displayLocale())} ctx tokens`
                          : undefined,
                        processSample.workload.historyEntries !== undefined
                          ? `${processSample.workload.historyMountedEntries ?? 0}/${processSample.workload.historyEntries} history mounted`
                          : undefined,
                        processSample.workload.appRenders !== undefined
                          ? `${processSample.workload.appRenders} renders`
                          : undefined,
                        processSample.workload.metricsDroppedObservations
                          ? `${processSample.workload.metricsDroppedObservations} metric drops`
                          : undefined,
                        processSample.workload.kanbanSyncActive ? 'kanban sync active' : undefined,
                        processSample.workload.kanbanSyncPendingBoards
                          ? `${processSample.workload.kanbanSyncPendingBoards} kanban pending`
                          : undefined,
                        processSample.workload.kanbanSyncFullRescanPending
                          ? 'kanban full rescan pending'
                          : undefined,
                        processSample.workload.kanbanSyncRemoteApplyQueued
                          ? `${processSample.workload.kanbanSyncPendingRemoteBoards ?? 0} remote boards queued`
                          : undefined,
                        processSample.workload.kanbanSyncCoalescedRefreshes
                          ? `${processSample.workload.kanbanSyncCoalescedRefreshes} kanban coalesced`
                          : undefined,
                        processSample.workload.kanbanSupervisorSnapshots
                          ? `${processSample.workload.kanbanSupervisorSnapshots} supervised boards`
                          : undefined,
                        processSample.workload.kanbanSupervisorScheduledBoards
                          ? `${processSample.workload.kanbanSupervisorScheduledBoards} supervisor schedules`
                          : undefined,
                      ]
                        .filter(Boolean)
                        .join(' · ');
                      return (
                        <tr
                          key={processSample.pid}
                          role="row"
                          className="grid min-w-0 grid-cols-1 rounded-xl border border-border/70 bg-card/75 align-top @lg:grid-cols-2 @5xl:table-row @5xl:rounded-none @5xl:border-x-0 @5xl:border-t-0 @5xl:bg-transparent @5xl:last:border-b-0"
                        >
                          <ProcessCell className="col-span-full">
                            <div className="font-medium text-foreground">
                              {processSample.surface}
                            </div>
                            <div className="mt-1 text-muted-foreground">
                              PID {processSample.pid}
                            </div>
                            <div className="text-muted-foreground">
                              {new Date(processSample.ts).toLocaleTimeString(displayLocale())}
                            </div>
                          </ProcessCell>
                          <ProcessCell
                            label={t('activity:debugDash.memory')}
                            className="tabular-nums"
                          >
                            <div>RSS {formatBytes(processSample.memory.rss)}</div>
                            <div className="text-muted-foreground">
                              heap {formatBytes(processSample.memory.heapUsed)}
                              {processSample.memory.retainedHeapUsed !== undefined
                                ? ` · retained ${formatBytes(processSample.memory.retainedHeapUsed)}`
                                : ''}
                            </div>
                            {processSample.memory.nativeResidual !== undefined ? (
                              <div className="text-muted-foreground">
                                native {formatBytes(processSample.memory.nativeResidual)}
                              </div>
                            ) : null}
                            {processSample.memory.external !== undefined ? (
                              <div className="text-muted-foreground">
                                external {formatBytes(processSample.memory.external)}
                                {processSample.memory.arrayBuffers !== undefined
                                  ? ` · buffers ${formatBytes(processSample.memory.arrayBuffers)}`
                                  : ''}
                              </div>
                            ) : null}
                          </ProcessCell>
                          <ProcessCell
                            label={t('activity:debugDash.growthSignal')}
                            className="tabular-nums"
                          >
                            <div
                              className={
                                processSample.signal === 'stable'
                                  ? 'text-success'
                                  : processSample.signal
                                    ? 'text-warning'
                                    : 'text-muted-foreground'
                              }
                            >
                              {processSample.signal ?? 'sampling'}
                            </div>
                            <div className="mt-1 text-muted-foreground">
                              heap {formatByteRate(processSample.heapGrowthBytesPerHour)}
                            </div>
                            <div className="text-muted-foreground">
                              RSS {formatByteRate(processSample.rssGrowthBytesPerHour)}
                            </div>
                          </ProcessCell>
                          <ProcessCell
                            label={t('activity:debugDash.workload')}
                            className="text-muted-foreground"
                          >
                            {workload || '—'}
                          </ProcessCell>
                          <ProcessCell
                            label={t('activity:debugDash.hqOfflineQueue')}
                            className="tabular-nums"
                          >
                            {processSample.hqQueue ? (
                              <>
                                <div>
                                  {processSample.hqQueue.entries} frames ·{' '}
                                  {formatBytes(processSample.hqQueue.bytes)} /{' '}
                                  {formatBytes(processSample.hqQueue.maxBytes)}
                                </div>
                                <div className="mt-1 text-muted-foreground">
                                  {processSample.hqQueue.coalescedFrames} coalesced ·{' '}
                                  {processSample.hqQueue.droppedFrames} dropped
                                </div>
                                {processSample.hqSnapshot ? (
                                  <>
                                    <div className="text-muted-foreground">
                                      snapshot{' '}
                                      {processSample.hqSnapshot.inFlight
                                        ? 'in-flight'
                                        : processSample.hqSnapshot.pending
                                          ? 'pending'
                                          : processSample.hqSnapshot.timerScheduled
                                            ? 'scheduled'
                                            : 'idle'}
                                    </div>
                                    <div className="text-muted-foreground">
                                      events{' '}
                                      {processSample.hqSnapshot.eventInFlight
                                        ? 'in-flight'
                                        : 'idle'}{' '}
                                      · {processSample.hqSnapshot.pendingEvents} pending ·{' '}
                                      {processSample.hqSnapshot.coalescedEvents} coalesced ·{' '}
                                      {processSample.hqSnapshot.droppedEvents} dropped
                                    </div>
                                  </>
                                ) : null}
                              </>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </ProcessCell>
                          <ProcessCell
                            label={t('activity:debugDash.resourcesHotspot')}
                            className="col-span-full border-b-0 text-muted-foreground @5xl:max-w-[360px]"
                          >
                            <div>
                              {processSample.resources.active ?? 0} active
                              {processSample.resources.types
                                ? ` · ${processSample.resources.types}`
                                : ''}
                            </div>
                            {processSample.profileTopStack ? (
                              <div className="mt-1 font-mono">
                                {processSample.profileTopStackBytes !== undefined
                                  ? `${formatBytes(processSample.profileTopStackBytes)} · `
                                  : ''}
                                {processSample.profileTopStack}
                              </div>
                            ) : null}
                          </ProcessCell>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {/* biome-ignore-end lint/a11y/noRedundantRoles: End responsive metrics table. */}
                {!data.system?.processes?.length && (
                  <p className="rounded-xl border border-border/70 bg-card/75 px-3 py-5 text-xs text-muted-foreground @5xl:rounded-none @5xl:border-0 @5xl:bg-transparent">
                    {t('activity:debugDash.waitingForHeapFlightRecorderSamples')}
                  </p>
                )}
              </div>
            </section>

            {/* Detached codebase-index process section */}
            <section aria-labelledby={indexHeading}>
              <h2
                id={indexHeading}
                className="mb-3 flex items-center gap-2 text-sm font-semibold text-muted-foreground"
              >
                <Server className="h-4 w-4 text-primary" />
                {t('activity:debugDash.codebaseIndexServer')}
              </h2>
              {indexSample && (indexHealth?.status !== 'healthy' || data.error) && (
                <p className="mb-3 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
                  {t('activity:debugDash.lastIndexSample')}
                </p>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <MetricCard
                  title={t('activity:debugDash.connection')}
                  value={indexHealth?.status ?? indexConnection?.status ?? unavailableReading}
                  subtitle={indexConnectionDetails || undefined}
                  icon={Activity}
                  color={
                    indexHealth?.status === 'healthy'
                      ? 'text-success'
                      : indexConnection?.status === 'unresponsive' ||
                          indexConnection?.status === 'error'
                        ? 'text-destructive'
                        : 'text-warning'
                  }
                />
                <MetricCard
                  title={t('activity:debugDash.indexRamRss')}
                  value={indexSample ? formatBytes(indexSample.memory.rss) : unavailableReading}
                  subtitle={
                    indexSample &&
                    `Heap ${formatBytes(indexSample.memory.heapUsed)} / ${formatBytes(indexSample.memory.heapTotal)}`
                  }
                  icon={BarChart3}
                  color={indexSample ? 'text-primary' : 'text-muted-foreground'}
                />
                <MetricCard
                  title={t('activity:debugDash.indexWorkload')}
                  value={
                    indexSample ? `${indexSample.activeRequests} requests` : unavailableReading
                  }
                  subtitle={
                    indexSample &&
                    `${indexSample.activeWrites} writes · ${indexSample.queuedWrites} queued`
                  }
                  icon={Gauge}
                  color={indexSample ? 'text-primary' : 'text-muted-foreground'}
                />
                <MetricCard
                  title={t('activity:debugDash.indexWatcher')}
                  value={
                    indexSample
                      ? indexSample.watchingExternal
                        ? 'Active'
                        : 'Off'
                      : unavailableReading
                  }
                  subtitle={
                    indexSample &&
                    `${indexSample.watchingClients ?? '—'} owners · ${indexSample.pendingExternalFiles} pending`
                  }
                  icon={Eye}
                  color={indexSample?.watchingExternal ? 'text-success' : 'text-muted-foreground'}
                />
              </div>
            </section>

            {/* Raw JSON Section */}
            <section>
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-muted-foreground">
                <Activity className="h-4 w-4 text-primary" />
                {t('activity:debug.rawData')}
              </h2>
              <div className="ws-panel rounded-xl border border-border/70 bg-card/75 p-4 shadow-sm">
                <pre className="overflow-x-auto text-xs font-mono text-muted-foreground">
                  {JSON.stringify(
                    {
                      fileWatcher: data.fileWatcher,
                      serverPid: data.system?.pid,
                      serverMemory: data.system?.memoryUsage,
                      serverHeapLimit: data.system?.heapLimit,
                      serverUptime: data.system?.uptime,
                      processes: data.system?.processes,
                      codebaseIndexServer: data.system?.codebaseIndexServer,
                    },
                    null,
                    2,
                  )}
                </pre>
              </div>
            </section>
          </>
        )}
        {after}
      </div>
    </div>
  );
}
