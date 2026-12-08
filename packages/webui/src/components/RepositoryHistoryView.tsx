import { ChevronRight, GitCommitHorizontal, GitMerge, Loader2 } from 'lucide-react';
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWebSocket } from '@/hooks/useWebSocket';
import { useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import { showPanel } from '@/lib/view-navigation';
import { useConfigStore, useGitChangesStore } from '@/stores';
import { CommitDetail, refTone } from './RepositoryCommitDetail';
import { RepositoryFileDiffDialog } from './RepositoryFileDiffDialog';
import { RepositoryHistoryHeader } from './RepositoryHistoryHeader';
import { RepositoryRefList } from './RepositoryRefList';
import {
  type DetailPayload,
  type FileDiffPayload,
  type GraphLayout,
  type HistoryCommit,
  type HistoryPayload,
  initials,
  LANE_GAP,
  layoutCommitGraph,
  ROW_HEIGHT,
  relativeTime,
  shortHash,
} from './repository-history-model';

export { COMMIT_DETAIL_PANEL_CLASS, layoutCommitGraph } from './repository-history-model';

const LANE_COLORS = ['#9b87f5', '#37c9a2', '#f2b95f', '#67a7ff', '#e879b8', '#f07178'];
const COMMIT_COLUMNS =
  'grid grid-cols-[minmax(0,1fr)_3.5rem] items-center sm:grid-cols-[minmax(0,1fr)_6rem_4rem_3rem] lg:grid-cols-[minmax(0,1fr)_9rem_5rem_4rem]';

function GraphCanvas({ commits, layout }: { commits: HistoryCommit[]; layout: GraphLayout }) {
  const { t } = useAppTranslation();
  const width = 22 + layout.laneCount * LANE_GAP;
  return (
    <svg
      aria-label={t('activity:repositoryHistory.commitTopology')}
      className="pointer-events-none absolute inset-y-0 left-0"
      width={width}
      height={commits.length * ROW_HEIGHT}
      viewBox={`0 0 ${width} ${commits.length * ROW_HEIGHT}`}
    >
      {layout.edges.map((edge, index) => {
        const x1 = 14 + edge.fromLane * LANE_GAP;
        const x2 = 14 + edge.toLane * LANE_GAP;
        const y1 = edge.fromRow * ROW_HEIGHT + ROW_HEIGHT / 2;
        const y2 = edge.toRow * ROW_HEIGHT + ROW_HEIGHT / 2;
        const bend = Math.min(18, Math.max(8, (y2 - y1) * 0.35));
        return (
          <path
            key={`${edge.fromRow}-${edge.toRow}-${index}`}
            d={`M ${x1} ${y1} C ${x1} ${y1 + bend}, ${x2} ${y2 - bend}, ${x2} ${y2}`}
            fill="none"
            stroke={LANE_COLORS[edge.fromLane % LANE_COLORS.length]}
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.9"
          />
        );
      })}
      {commits.map((commit, row) => {
        const lane = layout.lanes[row] ?? 0;
        const merge = commit.parents.length > 1;
        return (
          <g key={commit.hash}>
            <circle
              cx={14 + lane * LANE_GAP}
              cy={row * ROW_HEIGHT + ROW_HEIGHT / 2}
              r={merge ? 5 : 4}
              fill="hsl(var(--background))"
              stroke={LANE_COLORS[lane % LANE_COLORS.length]}
              strokeWidth={merge ? 2.5 : 2}
            />
            {!merge && (
              <circle
                cx={14 + lane * LANE_GAP}
                cy={row * ROW_HEIGHT + ROW_HEIGHT / 2}
                r="1.5"
                fill={LANE_COLORS[lane % LANE_COLORS.length]}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}
export function RepositoryHistoryView() {
  const { t } = useAppTranslation();
  const { client } = useWebSocket();
  const connected = useConfigStore((state) => state.wsConnected);
  const changedFiles = useGitChangesStore((state) => state.files);
  const [history, setHistory] = useState<HistoryPayload | null>(null);
  const [detail, setDetail] = useState<DetailPayload | null>(null);
  const [selectedHash, setSelectedHash] = useState<string | null>(null);
  const [activeRef, setActiveRef] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [fileDiff, setFileDiff] = useState<FileDiffPayload | null>(null);
  const [fileDiffOpen, setFileDiffOpen] = useState(false);
  const [fileDiffLoading, setFileDiffLoading] = useState(false);
  const selectedHashRef = useRef<string | null>(null);
  const fileDiffTargetRef = useRef<string | null>(null);
  const fileDiffTriggerRef = useRef<HTMLButtonElement | null>(null);
  const commitRows = useRef(new Map<string, HTMLButtonElement>());
  selectedHashRef.current = selectedHash;

  const requestHistory = useCallback(
    (ref: string, skip = 0) => {
      if (!client || !connected) return;
      setLoading(true);
      client.getGitHistory({ ...(ref ? { ref } : {}), limit: 160, skip });
      client.getGitChanges();
    },
    [client, connected],
  );

  useEffect(() => {
    if (!client) return;
    const offHistory = client.on('git.history', (message) => {
      setHistory((previous) =>
        message.payload.skip > 0 && previous
          ? {
              ...message.payload,
              commits: [...previous.commits, ...message.payload.commits],
              refs: previous.refs,
            }
          : message.payload,
      );
      setLoading(false);
      const first = message.payload.commits[0]?.hash ?? null;
      setSelectedHash((current) =>
        message.payload.skip > 0
          ? current
          : current && message.payload.commits.some((commit) => commit.hash === current)
            ? current
            : first,
      );
    });
    const offDetail = client.on('git.commit_detail', (message) => {
      if (message.payload.hash !== selectedHashRef.current) return;
      setDetail(message.payload);
      setDetailLoading(false);
    });
    const offFileDiff = client.on('git.commit_file_diff', (message) => {
      if (`${message.payload.hash}:${message.payload.path}` !== fileDiffTargetRef.current) return;
      setFileDiff(message.payload);
      setFileDiffLoading(false);
    });
    requestHistory('');
    return () => {
      offHistory();
      offDetail();
      offFileDiff();
    };
  }, [client, requestHistory]);

  useEffect(() => {
    if (!selectedHash || !client) return;
    setDetail(null);
    setDetailLoading(true);
    client.getGitCommitDetail(selectedHash);
  }, [client, selectedHash]);

  const visibleCommits = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return history?.commits ?? [];
    return (history?.commits ?? []).filter((commit) =>
      `${commit.subject} ${commit.author} ${commit.email} ${commit.hash} ${commit.refs.join(' ')}`
        .toLowerCase()
        .includes(needle),
    );
  }, [history?.commits, query]);
  const layout = useMemo(() => layoutCommitGraph(visibleCommits), [visibleCommits]);
  const graphGutter = 32 + layout.laneCount * LANE_GAP;
  const selected = history?.commits.find((commit) => commit.hash === selectedHash) ?? null;
  const insights = useMemo(() => {
    const commits = history?.commits ?? [];
    return {
      commits: commits.length,
      contributors: new Set(commits.map((commit) => commit.email || commit.author)).size,
      merges: commits.filter((commit) => commit.parents.length > 1).length,
      branches: (history?.refs ?? []).filter((ref) => ref.kind !== 'tag').length,
    };
  }, [history]);

  const selectRef = (ref: string) => {
    setActiveRef(ref);
    setSelectedHash(null);
    setDetail(null);
    requestHistory(ref);
  };
  const moveSelection = (row: number, direction: number) => {
    const target =
      visibleCommits[Math.max(0, Math.min(visibleCommits.length - 1, row + direction))];
    if (!target) return;
    setSelectedHash(target.hash);
    commitRows.current.get(target.hash)?.focus();
  };
  const openCommitFile = (
    file: NonNullable<DetailPayload['files']>[number],
    trigger: HTMLButtonElement,
  ) => {
    if (!client || !selectedHash) return;
    fileDiffTriggerRef.current = trigger;
    fileDiffTargetRef.current = `${selectedHash}:${file.path}`;
    setFileDiff(null);
    setFileDiffLoading(true);
    setFileDiffOpen(true);
    client.getGitCommitFileDiff(selectedHash, file.path, file.previousPath);
  };

  return (
    <div
      className="ws-history-view relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-[radial-gradient(circle_at_48%_-20%,hsl(var(--primary)/0.10),transparent_42%),hsl(var(--background))]"
      data-testid="repository-history-view"
    >
      <div className="ws-history-browser flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <RepositoryRefList refs={history?.refs ?? []} activeRef={activeRef} onSelect={selectRef} />
        <section className="flex min-h-0 min-w-0 flex-1 flex-col">
          <RepositoryHistoryHeader
            currentBranch={history?.currentBranch}
            loading={loading}
            onRefresh={() => requestHistory(activeRef)}
            query={query}
            setQuery={setQuery}
            activeRef={activeRef}
            refs={history?.refs}
            onSelectRef={selectRef}
          />

          <div className="grid min-h-10 shrink-0 grid-cols-4 divide-x divide-border/60 border-b border-border/70 bg-card/20">
            {[
              [t('activity:repositoryHistory.statCommits'), insights.commits],
              [t('activity:repositoryHistory.statBranches'), insights.branches],
              [t('activity:repositoryHistory.statContributors'), insights.contributors],
              [t('activity:repositoryHistory.statMerges'), insights.merges],
            ].map(([label, value]) => (
              <div
                key={label}
                className="flex min-w-0 flex-col items-center justify-center gap-0.5 px-1 py-1 text-center sm:flex-row sm:gap-2 sm:px-2"
              >
                <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                  {value}
                </span>
                <span className="min-w-0 wrap-anywhere text-[9px] leading-tight font-semibold text-muted-foreground sm:tracking-wide sm:uppercase">
                  {label}
                </span>
              </div>
            ))}
          </div>

          {changedFiles.length > 0 && (
            <button
              type="button"
              onClick={() => showPanel('changes')}
              className="group flex min-h-10 shrink-0 items-center gap-2 border-b border-border/70 bg-primary/[0.055] px-3 py-1 text-left text-xs hover:bg-primary/[0.09] focus-visible:-outline-offset-2 pointer-coarse:min-h-11 sm:gap-3 sm:px-4"
            >
              <span className="size-2 shrink-0 rounded-full border border-primary bg-background" />
              <span className="font-medium">{t('activity:repositoryHistory.workingChanges')}</span>
              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                {changedFiles.length}
              </span>
              <span className="hidden text-muted-foreground sm:inline">
                {t('activity:repositoryHistory.nextChapter')}
              </span>
              <ChevronRight className="ml-auto size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </button>
          )}

          <div className="min-h-0 flex-1 overflow-auto">
            <div
              className={cn(
                'flex min-h-full flex-col',
                visibleCommits.length > 0 &&
                  'min-w-[calc(var(--history-graph-gutter)+9rem)] sm:min-w-[calc(var(--history-graph-gutter)+20rem)] lg:min-w-[calc(var(--history-graph-gutter)+25rem)]',
              )}
              style={{ '--history-graph-gutter': `${graphGutter}px` } as CSSProperties}
            >
              <div
                className={cn(
                  COMMIT_COLUMNS,
                  'sticky top-0 z-10 h-7 shrink-0 border-b border-border/70 bg-card pr-3 text-[9px] font-bold uppercase tracking-[0.14em] text-muted-foreground',
                )}
              >
                <span
                  className="truncate"
                  style={{ paddingLeft: visibleCommits.length ? graphGutter : 12 }}
                >
                  {t('activity:repositoryHistory.colGraph')}
                </span>
                <span className="hidden sm:block">{t('activity:repositoryHistory.colAuthor')}</span>
                <span>{t('activity:repositoryHistory.colCommit')}</span>
                <span className="hidden sm:block">{t('activity:repositoryHistory.colWhen')}</span>
              </div>
              {loading && !history ? (
                <div
                  role="status"
                  className="flex flex-1 items-center justify-center gap-2 text-xs text-muted-foreground"
                >
                  <Loader2 className="h-4 w-4 animate-spin text-primary" />
                  {t('activity:repositoryHistory.loading')}
                </div>
              ) : history?.error ? (
                <div
                  role="alert"
                  className="flex flex-1 items-center justify-center p-8 wrap-anywhere text-sm text-destructive"
                >
                  {history.error}
                </div>
              ) : visibleCommits.length === 0 ? (
                <div
                  role="status"
                  className="flex flex-1 flex-col items-center justify-center gap-2 text-sm text-muted-foreground"
                >
                  <GitCommitHorizontal className="h-7 w-7 opacity-45" />
                  {t('activity:repositoryHistory.noCommits')}
                </div>
              ) : (
                <div className="relative" style={{ height: visibleCommits.length * ROW_HEIGHT }}>
                  <GraphCanvas commits={visibleCommits} layout={layout} />
                  {visibleCommits.map((commit, row) => {
                    const active = commit.hash === selectedHash;
                    return (
                      <button
                        key={commit.hash}
                        type="button"
                        aria-current={active || undefined}
                        ref={(button) => {
                          if (button) commitRows.current.set(commit.hash, button);
                          else commitRows.current.delete(commit.hash);
                        }}
                        onClick={() => setSelectedHash(commit.hash)}
                        onKeyDown={(event) => {
                          if (event.key === 'ArrowDown' || event.key === 'j') {
                            event.preventDefault();
                            moveSelection(row, 1);
                          }
                          if (event.key === 'ArrowUp' || event.key === 'k') {
                            event.preventDefault();
                            moveSelection(row, -1);
                          }
                        }}
                        className={cn(
                          COMMIT_COLUMNS,
                          'absolute left-0 w-full scroll-mt-7 border-b border-border/45 pr-3 text-left transition-colors focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                          active
                            ? 'bg-primary/[0.075] shadow-[inset_2px_0_hsl(var(--primary))]'
                            : 'hover:bg-muted/35',
                        )}
                        style={{ top: row * ROW_HEIGHT, height: ROW_HEIGHT }}
                      >
                        <div
                          className="flex min-w-0 items-center gap-2"
                          style={{ paddingLeft: graphGutter }}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-1.5 pr-2">
                            {commit.refs.slice(0, 2).map((ref) => (
                              <span
                                key={ref}
                                className={cn(
                                  'hidden max-w-1/4 truncate rounded-md border px-1.5 py-0.5 text-[9px] font-medium lg:inline',
                                  refTone(ref),
                                )}
                              >
                                {ref.replace(/^tag: /, '')}
                              </span>
                            ))}
                            <span
                              className={cn(
                                'truncate text-xs',
                                active ? 'font-semibold text-foreground' : 'text-foreground/90',
                              )}
                            >
                              {commit.subject}
                            </span>
                            {commit.parents.length > 1 && (
                              <GitMerge className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                            )}
                          </div>
                        </div>
                        <div className="hidden min-w-0 items-center gap-2 pr-2 sm:flex">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-[8px] font-bold text-muted-foreground">
                            {initials(commit.author)}
                          </span>
                          <span className="truncate text-[10px] text-muted-foreground">
                            {commit.author}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {shortHash(commit.hash)}
                        </span>
                        <span className="hidden text-[10px] text-muted-foreground sm:block">
                          {relativeTime(commit.authoredAt)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          <footer className="flex min-h-7 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/70 bg-card/25 px-3 py-1 text-[9px] text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-violet-400" />
              {t('activity:repositoryHistory.legendCommit')}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full border border-emerald-400" />
              {t('activity:repositoryHistory.legendMerge')}
            </span>
            <span className="ml-auto font-mono">
              {t('activity:repositoryHistory.commitsCount', {
                count: visibleCommits.length,
              })}
            </span>
            {history?.hasMore && !query && (
              <button
                type="button"
                onClick={() => requestHistory(activeRef, history.commits.length)}
                disabled={loading}
                className="min-h-8 rounded border border-border/70 px-2 font-sans text-[9px] font-semibold uppercase tracking-wider hover:border-primary/40 hover:bg-primary/10 disabled:opacity-50 pointer-coarse:min-h-11"
              >
                {t('activity:repositoryHistory.loadMore')}
              </button>
            )}
          </footer>
        </section>
      </div>
      <CommitDetail
        commit={selected}
        detail={detail}
        loading={detailLoading}
        onOpenFile={openCommitFile}
      />{' '}
      <RepositoryFileDiffDialog
        open={fileDiffOpen}
        onOpenChange={setFileDiffOpen}
        fileDiff={fileDiff}
        loading={fileDiffLoading}
        triggerRef={fileDiffTriggerRef}
      />
    </div>
  );
}
