/**
 * TechStackView — cross-language dependency intelligence for the open project.
 *
 * Answers four questions about the active workdir, in one place: what is here,
 * what is out of date, what is vulnerable, and what should be done about it.
 *
 * Data flow (unchanged from the original design, and worth preserving):
 * commands go out over REST, progress comes back over the WebSocket into
 * `useTechStackStore`.
 *
 * - `Refresh`  → POST /api/techstack/inventory — offline, manifests + lockfiles
 * - `Analyze`  → POST /api/techstack/analyze   — + registries, OSV, and LLM research
 * - Deep dive  → POST /api/techstack/deps/:id/research — one package, on demand
 *
 * @see docs/archive/specs/techstack-sdd.md §4.2, §6
 */
import { toErrorMessage } from '@wrongstack/core/utils/error';
import {
  Download,
  FileCode,
  FileText,
  Loader2,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PageMotif } from '@/components/PageMotif';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import {
  type TechStackDependency,
  type TechStackFinding,
  type TechStackSnapshot,
  useSessionStore,
  useTechStackStore,
} from '@/stores';
import { AnalyzeControls } from './AnalyzeControls';
import { DependencyDetail } from './DependencyDetail';
import { DependencyTable } from './DependencyTable';
import { FindingsPanel } from './FindingsPanel';
import { RemediationTab } from './RemediationTab';
import { downloadReport, MetricCard, needsAttention, statusMeta, versionDrift } from './shared';
import { type DependencySort, TechStackToolbar } from './TechStackToolbar';
import { TrendsTab } from './TrendsTab';
import { EmptyState, LoadingState, WorkspaceList } from './WorkspaceList.js';

interface DeepDive {
  readonly status: 'idle' | 'loading' | 'error';
  readonly error: string | null;
  readonly findings: readonly TechStackFinding[];
}
const NO_DEEP_DIVE: DeepDive = { status: 'idle', error: null, findings: [] };

/** How often a running job is asked for its state, in case the socket missed its end. */
const JOB_CHECK_MS = 10_000;

/** The analysis after an upgrade asks no model and sends no report to the chat. */
const AFTER_APPLY = { selectedDepth: 'enrich', selectedModel: null } as const;

interface SnapshotResponse {
  snapshot: TechStackSnapshot | null;
  stale: boolean;
}

type MainTab = 'dependencies' | 'findings' | 'workspaces' | 'trends' | 'remediation';

const TABS: ReadonlyArray<{ id: MainTab; labelKey: string }> = [
  { id: 'dependencies', labelKey: 'activity:techStack.tabDependencies' },
  { id: 'findings', labelKey: 'activity:techStack.tabFindings' },
  { id: 'workspaces', labelKey: 'activity:techStack.tabWorkspaces' },
  { id: 'trends', labelKey: 'activity:techStack.tabTrends' },
  { id: 'remediation', labelKey: 'activity:techStack.tabRemediation' },
];

export function TechStackView() {
  const { t } = useAppTranslation();
  const snapshot = useTechStackStore((state) => state.snapshot);
  const stale = useTechStackStore((state) => state.stale);
  const loading = useTechStackStore((state) => state.loading);
  const error = useTechStackStore((state) => state.error);
  const activeJob = useTechStackStore((state) => state.activeJob);

  const [tab, setTab] = useState<MainTab>('dependencies');
  const [searchQuery, setSearchQuery] = useState('');
  const [ecosystemFilter, setEcosystemFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [directOnly, setDirectOnly] = useState(false);
  const [sort, setSort] = useState<DependencySort>('attention');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedRowRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  /** Deep dives of the shown snapshot, by the package they were asked for. */
  const [deepDives, setDeepDives] = useState<Readonly<Record<string, DeepDive>>>({});

  // ── Data ────────────────────────────────────────────────────────────────

  const fetchSnapshot = useCallback(async () => {
    const store = useTechStackStore.getState();
    store.setLoading(true);
    store.setError(null);
    try {
      const response = await fetch('/api/techstack/snapshot');
      if (response.status === 404) {
        store.setSnapshot(null, false);
        return;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      const data = (await response.json()) as SnapshotResponse;
      store.setSnapshot(data.snapshot, data.stale);
    } catch (cause) {
      const raw = toErrorMessage(cause);
      // A static/dev server answers an unknown /api route with index.html, so the
      // JSON parse fails with "Unexpected token '<' …" — meaningless to operators.
      // Collapse that one shape to a state claim; real server errors stay verbatim.
      const htmlNotJson = /unexpected token/i.test(raw) && /<!doctype|<html/i.test(raw);
      store.setError(
        htmlNotJson
          ? t('activity:techStack.snapshotUnavailable', {
              defaultValue: 'TechStack service unavailable — start the WebUI server to scan.',
            })
          : raw,
      );
    }
  }, [t]);

  const startJob = useCallback(async (kind: 'inventory' | 'analyze', afterApply = false) => {
    const store = useTechStackStore.getState();
    store.setLoading(true);
    store.setError(null);
    try {
      const headers: Record<string, string> = {};
      let body: string | undefined;
      if (kind === 'analyze') {
        const { selectedDepth, selectedModel } = afterApply ? AFTER_APPLY : store;
        if (selectedDepth || selectedModel) {
          headers['Content-Type'] = 'application/json';
          body = JSON.stringify({
            ...(selectedDepth ? { depth: selectedDepth } : {}),
            ...(selectedModel ? { model: selectedModel } : {}),
          });
        }
      }
      // The report of an analysis also goes to the conversation that is open here.
      const chat =
        kind === 'analyze' && !afterApply ? useSessionStore.getState().session?.id : undefined;
      const query = chat ? `?sessionId=${encodeURIComponent(chat)}` : '';
      const response = await fetch(`/api/techstack/${kind}${query}`, {
        method: 'POST',
        ...(body ? { body } : {}),
        ...(Object.keys(headers).length > 0 ? { headers } : {}),
      });
      const responseBody = (await response.json()) as {
        jobId?: string;
        error?: string;
      };
      if (!response.ok || !responseBody.jobId) {
        throw new Error(responseBody.error ?? `HTTP ${response.status}: ${response.statusText}`);
      }
      const { selectedDepth, selectedModel } = afterApply ? AFTER_APPLY : store;
      store.jobStarted(
        responseBody.jobId,
        kind,
        kind === 'analyze' && (selectedDepth || selectedModel)
          ? {
              ...(selectedDepth ? { depth: selectedDepth } : {}),
              ...(selectedModel ? { model: selectedModel } : {}),
            }
          : undefined,
      );
    } catch (cause) {
      store.setError(toErrorMessage(cause));
    }
  }, []);

  /** Show how a job ended, when the engine says so in an answer instead of on the socket. */
  const showJobEnd = useCallback(
    async (jobId: string, status: string | undefined, error?: string) => {
      if (status === 'completed') {
        await fetchSnapshot();
        useTechStackStore.getState().jobEnded(jobId);
      } else if (status === 'failed') {
        useTechStackStore.getState().jobFailed(jobId, error ?? 'TechStack job failed');
      } else if (status === 'cancelled') useTechStackStore.getState().jobCancelled(jobId);
    },
    [fetchSnapshot],
  );

  const cancelJob = useCallback(async () => {
    const job = useTechStackStore.getState().activeJob;
    if (!job) return;
    try {
      const response = await fetch(`/api/techstack/jobs/${encodeURIComponent(job.id)}/cancel`, {
        method: 'POST',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      // The job can have ended before the click; its result then still needs to be shown.
      const { status } = (await response.json()) as { status?: string };
      await showJobEnd(job.id, status ?? 'cancelled');
    } catch (cause) {
      useTechStackStore.getState().setError(toErrorMessage(cause));
    }
  }, [showJobEnd]);

  const exportSnapshot = useCallback(
    async (format: Parameters<typeof downloadReport>[1]) => {
      if (!snapshot) return;
      try {
        await downloadReport(snapshot, format);
      } catch (cause) {
        useTechStackStore.getState().setError(toErrorMessage(cause));
      }
    },
    [snapshot],
  );

  const runDeepDive = useCallback(async (dependency: TechStackDependency) => {
    const asked = useTechStackStore.getState().snapshot?.id;
    const update = (change: (old: DeepDive) => DeepDive) => {
      // An answer about an older snapshot may be about a version that is gone.
      if (useTechStackStore.getState().snapshot?.id !== asked) return;
      setDeepDives((old) => ({
        ...old,
        [dependency.id]: change(old[dependency.id] ?? NO_DEEP_DIVE),
      }));
    };
    update((old) => ({ ...old, status: 'loading', error: null }));
    try {
      const response = await fetch(
        `/api/techstack/deps/${encodeURIComponent(dependency.id)}/research`,
        { method: 'POST' },
      );
      const body = (await response.json()) as {
        findings?: TechStackFinding[];
        error?: string;
      };
      if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
      update(() => ({ status: 'idle', error: null, findings: body.findings ?? [] }));
    } catch (cause) {
      update((old) => ({ ...old, status: 'error', error: toErrorMessage(cause) }));
    }
  }, []);

  useEffect(() => {
    void fetchSnapshot();
  }, [fetchSnapshot]);

  // A new snapshot invalidates the ad-hoc deep-dive results — they were about
  // versions that may no longer be installed.
  useEffect(() => {
    setDeepDives({});
  }, [snapshot?.id]);

  // ── Derived ─────────────────────────────────────────────────────────────

  const dependencies = useMemo(() => snapshot?.dependencies ?? [], [snapshot]);
  const findings = useMemo(() => snapshot?.findings ?? [], [snapshot]);

  const dependenciesById = useMemo(
    () => new Map(dependencies.map((dep) => [dep.id, dep])),
    [dependencies],
  );

  const ecosystems = useMemo(() => tally(dependencies.map((dep) => dep.ecosystem)), [dependencies]);
  const statuses = useMemo(() => tally(dependencies.map((dep) => dep.status)), [dependencies]);

  const coverageByWorkspaceId = useMemo(
    () => new Map(snapshot?.workspaces.map((w) => [w.id, w.coverage]) ?? []),
    [snapshot],
  );

  const visible = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const filtered = dependencies.filter((dep) => {
      if (query && !dep.name.toLowerCase().includes(query)) return false;
      if (ecosystemFilter !== 'all' && dep.ecosystem !== ecosystemFilter) return false;
      if (statusFilter !== 'all' && dep.status !== statusFilter) return false;
      if (directOnly && !dep.direct) return false;
      return true;
    });

    const sorted = [...filtered];
    if (sort === 'name') {
      sorted.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sort === 'drift') {
      sorted.sort(
        (a, b) =>
          versionDrift(b).majorsBehind - versionDrift(a).majorsBehind ||
          a.name.localeCompare(b.name),
      );
    } else {
      sorted.sort(
        (a, b) =>
          statusMeta(b.status).weight - statusMeta(a.status).weight ||
          Number(b.direct) - Number(a.direct) ||
          a.name.localeCompare(b.name),
      );
    }
    return sorted;
  }, [dependencies, searchQuery, ecosystemFilter, statusFilter, directOnly, sort]);

  const selected = selectedId ? dependenciesById.get(selectedId) : undefined;
  const visibleDetailId = tab === 'dependencies' ? selected?.id : undefined;
  useLayoutEffect(() => {
    if (visibleDetailId && backRef.current?.getClientRects().length) backRef.current.focus();
    if (selectedId === null) {
      selectedRowRef.current?.focus();
      selectedRowRef.current = null;
    }
  }, [selectedId, visibleDetailId]);

  const selectedDive = (selected && deepDives[selected.id]) ?? NO_DEEP_DIVE;
  const selectedFindings = useMemo(() => {
    if (!selected) return [];
    const own = findings.filter((f) => f.dependencyId === selected.id);
    // A stored answer can repeat what the analysis already put into the snapshot.
    const known = new Set(own.map((f) => f.id));
    return [...own, ...selectedDive.findings.filter((f) => !known.has(f.id))];
  }, [findings, selectedDive, selected]);

  const attentionCount = useMemo(() => dependencies.filter(needsAttention).length, [dependencies]);
  const outdatedCount = useMemo(
    () => dependencies.filter((dep) => versionDrift(dep).majorsBehind > 0).length,
    [dependencies],
  );
  const vulnerableCount = useMemo(
    () => dependencies.filter((dep) => dep.status === 'vulnerable').length,
    [dependencies],
  );

  const hasFilters =
    searchQuery.trim() !== '' || ecosystemFilter !== 'all' || statusFilter !== 'all' || directOnly;

  const clearFilters = useCallback(() => {
    setSearchQuery('');
    setEcosystemFilter('all');
    setStatusFilter('all');
    setDirectOnly(false);
  }, []);

  const jobRunning = Boolean(
    activeJob && !['completed', 'failed', 'cancelled'].includes(activeJob.status),
  );

  const runningJobId = jobRunning ? activeJob?.id : undefined;
  useEffect(() => {
    if (!runningJobId) return;
    const timer = setInterval(() => {
      void fetch(`/api/techstack/jobs/${encodeURIComponent(runningJobId)}`)
        .then(async (response) => {
          if (!response.ok) return;
          const { job } = (await response.json()) as { job?: { status?: string; error?: string } };
          await showJobEnd(runningJobId, job?.status, job?.error);
        })
        // The next check asks again; the socket usually answers first.
        .catch(() => undefined);
    }, JOB_CHECK_MS);
    return () => clearInterval(timer);
  }, [runningJobId, showJobEnd]);

  const selectDependencyById = useCallback((dependencyId: string) => {
    selectedRowRef.current = null;
    setSelectedId(dependencyId);
    setTab('dependencies');
  }, []);

  // ── Render ──────────────────────────────────────────────────────────────

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header
        className={cn(
          'ws-page-header shrink-0 border-b border-border/70',
          visibleDetailId && 'hidden md:block',
        )}
      >
        <PageMotif kind="system" />
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1 basis-48">
            <div className="flex flex-wrap items-center gap-2">
              <h1 ref={headingRef} tabIndex={-1}>
                {t('activity:techStack.techstack')}
              </h1>
              <span className="border border-info/35 bg-info/10 px-2 py-0.5 font-mono text-[9px] font-bold uppercase text-info">
                {snapshot
                  ? t('activity:techStack.workspaceCount', { count: snapshot.workspaces.length })
                  : t('activity:techStack.noScanYet')}
              </span>
              {stale && (
                <span className="border border-warning/35 bg-warning/10 px-2 py-0.5 font-mono text-[9px] font-bold uppercase text-warning">
                  {t('activity:techStack.staleGt24h')}
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-[10px] text-muted-foreground sm:text-xs">
              {snapshot
                ? t('activity:techStack.scannedAt', {
                    root: snapshot.targetRoot,
                    when: new Date(snapshot.createdAt).toLocaleString(),
                  })
                : t('activity:techStack.scanHint')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void startJob('inventory')}
              disabled={jobRunning}
              aria-label={t('activity:techStack.refresh')}
              title={t('activity:techStack.offlineReReadManifestsAndLockfiles')}
            >
              <RefreshCw className={cn('size-3.5', jobRunning && 'animate-spin')} />
              <span className="hidden sm:inline">{t('activity:techStack.refresh')}</span>
            </Button>
            <Button
              size="sm"
              onClick={() => void startJob('analyze')}
              disabled={jobRunning}
              title={t(
                'activity:techStack.checkRegistriesAndAdvisoriesThenInterpretTheResultsWithTheModel',
              )}
            >
              <Sparkles className="size-3.5" />
              {t('activity:techStack.analyze')}
            </Button>
            {jobRunning && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => void cancelJob()}
                aria-label={t('activity:techStack.cancelJob')}
              >
                <X className="size-4" />
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={!snapshot}
                  aria-label={t('activity:techStack.exportOptions')}
                  title={t('activity:techStack.exportOptions')}
                >
                  <Download className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuItem onClick={() => void exportSnapshot('json')}>
                  <FileCode className="mr-2 size-4" />
                  {t('activity:techStack.exportSnapshotAsJson')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void exportSnapshot('spdx')}>
                  <Shield className="mr-2 size-4" />
                  {t('activity:techStack.exportSbomSpdx')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void exportSnapshot('cyclonedx')}>
                  <ShieldCheck className="mr-2 size-4" />
                  {t('activity:techStack.exportSbomCycloneDx')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void exportSnapshot('md')}>
                  <FileText className="mr-2 size-4" />
                  {t('activity:techStack.exportReportMd')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {/* Metrics */}
      {snapshot && (
        <div
          className={cn(
            'ws-metric-grid shrink-0 grid-cols-2 border-b border-border/70 sm:grid-cols-4',
            visibleDetailId ? 'hidden md:grid' : 'grid',
          )}
        >
          <MetricCard
            label={t('activity:techStack.dependencies')}
            value={dependencies.length}
            hint={`${visible.length} visible`}
          />
          <MetricCard
            label={t('activity:techStack.outdated')}
            value={outdatedCount}
            hint={t('activity:techStack.majorsBehind')}
            tone={outdatedCount > 0 ? 'warning' : 'success'}
          />
          <MetricCard
            label={t('activity:techStack.vulnerable')}
            value={vulnerableCount}
            hint={t('activity:techStack.knownAdvisories')}
            tone={vulnerableCount > 0 ? 'destructive' : 'success'}
          />
          <MetricCard
            label={t('activity:techStack.findings')}
            value={findings.length}
            hint={`${attentionCount} need attention`}
            tone={findings.length > 0 ? 'info' : 'default'}
          />
        </div>
      )}

      {/* Status band */}
      {(jobRunning || error) && (
        <div className="shrink-0 border-b border-border/70 px-4 py-2" aria-live="polite">
          {jobRunning && activeJob && (
            <div role="status" className="flex items-center gap-2 text-xs text-info">
              <Loader2 className="size-3.5 animate-spin" />
              <span className="font-mono">{activeJob.status}</span>
              {activeJob.progress && (
                <span className="text-muted-foreground">
                  {activeJob.progress.completed}/{activeJob.progress.total}
                </span>
              )}
            </div>
          )}
          {error && (
            <div className="flex items-center gap-2 text-xs text-destructive">
              <p role="alert" className="max-h-24 min-w-0 flex-1 overflow-y-auto wrap-anywhere">
                {error}
              </p>
              <button
                type="button"
                onClick={() => {
                  const back = backRef.current;
                  if (back?.getClientRects().length) back.focus();
                  else headingRef.current?.focus();
                  void fetchSnapshot();
                }}
                className="shrink-0 rounded px-2 underline underline-offset-2 pointer-coarse:min-h-11"
              >
                {t('activity:techStack.retry')}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Body */}
      {loading && !snapshot ? (
        <LoadingState />
      ) : !snapshot ? (
        <EmptyState onScan={() => void startJob('inventory')} disabled={jobRunning} />
      ) : (
        <>
          <div className={cn('shrink-0', visibleDetailId && 'hidden md:block')}>
            <AnalyzeControls
              busy={jobRunning}
              onAnalyze={() => void startJob('analyze')}
              onInventory={() => void startJob('inventory')}
            />
          </div>
          <nav
            className={cn(
              'shrink-0 gap-1 overflow-x-auto border-b border-border/70 px-2',
              visibleDetailId ? 'hidden md:flex' : 'flex',
            )}
          >
            {TABS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => setTab(entry.id)}
                aria-current={tab === entry.id}
                className={cn(
                  'shrink-0 border-b-2 px-3 py-2 text-xs font-medium transition-colors focus-visible:-outline-offset-2 pointer-coarse:min-h-11',
                  tab === entry.id
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {t(entry.labelKey)}
                {entry.id === 'findings' && findings.length > 0 && (
                  <span className="ml-1.5 font-mono text-[10px] tabular-nums text-muted-foreground">
                    {findings.length}
                  </span>
                )}
              </button>
            ))}
          </nav>

          {tab === 'dependencies' && (
            <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(340px,1fr)_minmax(0,1.15fr)]">
              <section
                className={cn(
                  'min-h-0 min-w-0 border-r border-border/70',
                  selected ? 'hidden md:flex md:flex-col' : 'flex flex-col',
                )}
                aria-label={t('activity:techStack.dependencyList')}
              >
                <TechStackToolbar
                  searchQuery={searchQuery}
                  ecosystemFilter={ecosystemFilter}
                  statusFilter={statusFilter}
                  directOnly={directOnly}
                  sort={sort}
                  hasFilters={hasFilters}
                  ecosystems={ecosystems}
                  statuses={statuses}
                  visibleCount={visible.length}
                  totalCount={dependencies.length}
                  onSearchChange={setSearchQuery}
                  onEcosystemFilterChange={setEcosystemFilter}
                  onStatusFilterChange={setStatusFilter}
                  onToggleDirectOnly={() => setDirectOnly((value) => !value)}
                  onSortChange={setSort}
                  onClearFilters={clearFilters}
                />
                <DependencyTable
                  dependencies={visible}
                  selectedId={selectedId}
                  hasDependencies={dependencies.length > 0}
                  listKey={JSON.stringify([
                    searchQuery,
                    ecosystemFilter,
                    statusFilter,
                    directOnly,
                    sort,
                  ])}
                  coverageByWorkspaceId={coverageByWorkspaceId}
                  onSelect={(dependency, trigger) => {
                    selectedRowRef.current = trigger;
                    setSelectedId(dependency.id);
                  }}
                />
              </section>
              <section
                className={cn(
                  'min-h-0 min-w-0',
                  selected ? 'flex flex-col' : 'hidden md:flex md:flex-col',
                )}
                aria-label={t('activity:techStack.dependencyDetail')}
              >
                {selected ? (
                  <DependencyDetail
                    dependency={selected}
                    findings={selectedFindings}
                    deepDive={selectedDive}
                    onDeepDive={runDeepDive}
                    backRef={backRef}
                    onBack={() => setSelectedId(null)}
                    coverage={coverageByWorkspaceId.get(selected.workspaceId)}
                  />
                ) : (
                  <div className="flex flex-1 items-center justify-center p-8 text-center">
                    <p className="max-w-xs text-xs text-muted-foreground">
                      {t('activity:techStack.selectADependencyToSeeIts')}
                    </p>
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === 'findings' && (
            <FindingsPanel
              findings={findings}
              dependenciesById={dependenciesById}
              onSelectDependency={selectDependencyById}
            />
          )}

          {tab === 'workspaces' && <WorkspaceList snapshot={snapshot} />}
          {tab === 'trends' && <TrendsTab />}
          {tab === 'remediation' && (
            <RemediationTab onApplied={() => void startJob('analyze', true)} busy={jobRunning} />
          )}
        </>
      )}
    </div>
  );
}

// ── Helpers ───────────────────────────────────────────────────────────────

/** Count occurrences, ordered by frequency then name. */
function tally(values: readonly string[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
