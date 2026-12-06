import { expectDefined } from '@wrongstack/core/utils/expect-defined';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  GitCompareArrows,
  Loader2,
  Terminal,
  XCircle,
} from 'lucide-react';
import { memo, useEffect, useMemo, useState } from 'react';
import { useAppTranslation } from '@/i18n';
import { getToolVisual } from '@/lib/tool-icon';
import { summarizeToolInput, toolDisplayName } from '@/lib/tool-summary';
import { cn } from '@/lib/utils';
import { showPanel } from '@/lib/view-navigation';
import type { ChatMessage } from '@/stores';
import { MessageBubble } from './MessageBubble';
import { ToolLedgerCard } from './MessageBubble/ToolLedgerCard.js';
import {
  type ChangedFileSummary,
  changedFilesFromTools,
  errorExcerpt,
  groupConsecutiveLookups,
  type LookupVerb,
  pathParts,
  toolFamily,
} from './MessageBubble/tool-steps-model.js';

interface ToolGroupProps {
  /** A run of consecutive tool messages (>=1). Rendered as one unified timeline
   *  card while collapsed or expanded. */
  tools: ChatMessage[];
  /** Force-expand the latest group so newly-running tools are visible by
   *  default (otherwise users see "5 tool calls" pop in and have to click to
   *  understand what's running). Older groups stay collapsed. */
  defaultOpen?: boolean | undefined;
  /** When false, renders the unified timeline card directly without the outer
   *  collapsible header or consecutive-lookup folding (mirrors Desktop v2's
   *  ungrouped mode). Defaults to true. */
  grouped?: boolean | undefined;
  /** Render as a continuation of the previous item in the same agent turn —
   *  hides the avatar column (replaced with a transparent spacer) and the
   *  group's chrome stitches into the same flow as the surrounding text /
   *  tool items instead of standing alone. */
  isContinuation?: boolean | undefined;
  /** Observation-only rendering (the subagent tabs) — see MessageBubble. */
  readOnly?: boolean | undefined;
}

type ToolGroupFilter = 'all' | 'failed' | 'running';

const SPECTRUM_LIMIT = 80;
const GROUP_CHIPS = 4;

const LOOKUP_GROUP_KEY: Record<LookupVerb, { key: string; fallback: string }> = {
  read: { key: 'activity:toolSteps.groupRead', fallback: 'Read {{count}} files' },
  searched: { key: 'activity:toolSteps.groupSearched', fallback: 'Ran {{count}} searches' },
  listed: { key: 'activity:toolSteps.groupListed', fallback: 'Listed {{count}} folders' },
};

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) {
    const secs = (ms / 1000).toFixed(ms < 10_000 ? 2 : 1);
    // 59.95s rounds to "60.0": past the unit, so it reads as the next minute.
    return Number(secs) < 60 ? `${secs}s` : '1m0s';
  }
  const m = Math.floor(ms / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${m}m${s}s`;
}

function formatDataSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

function StepSpectrum({ tools }: { tools: readonly ChatMessage[] }) {
  if (tools.length < 2) return null;
  const slice = tools.slice(-SPECTRUM_LIMIT);
  return (
    <span className="ws-turn-spectrum" aria-hidden="true">
      {slice.map((tool) => {
        const status = tool.toolResult === undefined ? 'running' : tool.isError ? 'error' : 'ok';
        return (
          <i key={tool.id} data-family={toolFamily(tool.toolName ?? '')} data-status={status} />
        );
      })}
    </span>
  );
}

function LookupStepGroup({
  verb,
  messages,
  readOnly,
  forceExpandSignal,
}: {
  verb: LookupVerb;
  messages: readonly ChatMessage[];
  readOnly: boolean;
  forceExpandSignal?: { open: boolean; seq: number } | undefined;
}) {
  const { t } = useAppTranslation();
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (forceExpandSignal && forceExpandSignal.seq > 0) {
      setExpanded(forceExpandSignal.open);
    }
  }, [forceExpandSignal]);
  const first = messages[0];
  const toolName = first?.toolName ?? '';
  const family = toolFamily(toolName);
  const { Icon: ToolIcon } = getToolVisual(toolName);
  const totalMs = messages.reduce((sum, m) => sum + (m.toolDurationMs ?? 0), 0);
  const chips = messages.slice(0, GROUP_CHIPS);
  const labelSpec = LOOKUP_GROUP_KEY[verb];

  return (
    <div data-family={family} className="min-w-0">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="flex w-full min-h-[36px] items-center gap-2.5 px-3 py-1.5 text-left font-mono text-xs select-none transition-colors hover:bg-muted/35"
      >
        <span className="ws-step-icon" aria-hidden="true">
          <ToolIcon className="h-3.5 w-3.5" />
        </span>
        <strong className="shrink-0 font-semibold text-foreground">
          {t(labelSpec.key, { count: messages.length, defaultValue: labelSpec.fallback })}
        </strong>
        <span className="ws-step-chips">
          {chips.map((msg) => {
            const rawTarget = summarizeToolInput(msg.toolName ?? '', msg.toolInput);
            const chipLabel = verb === 'read' ? pathParts(rawTarget).name : rawTarget;
            return chipLabel ? (
              <code key={msg.id} className="ws-step-chip" title={rawTarget}>
                {chipLabel}
              </code>
            ) : null;
          })}
          {messages.length > GROUP_CHIPS ? (
            <span className="shrink-0 text-[10px] text-muted-foreground">
              +{messages.length - GROUP_CHIPS}
            </span>
          ) : null}
        </span>
        {totalMs > 0 && (
          <span className="ml-auto shrink-0 text-[10px] text-muted-foreground/75 tabular-nums">
            {formatDuration(totalMs)}
          </span>
        )}
        <Check className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
        )}
      </button>
      {expanded && (
        <div className="ws-lookup-group-body border-t border-border/30 bg-muted/10">
          {messages.map((msg) => (
            <ToolLedgerCard
              key={msg.id}
              message={msg}
              readOnly={readOnly}
              inTimeline
              forceExpandSignal={forceExpandSignal}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function TurnChangesBar({ files }: { files: readonly ChangedFileSummary[] }) {
  const { t } = useAppTranslation();
  if (files.length === 0) return null;
  const added = files.reduce((sum, f) => sum + f.added, 0);
  const removed = files.reduce((sum, f) => sum + f.removed, 0);

  const openFile = (filePath: string) => {
    window.dispatchEvent(new CustomEvent('wrongstack:open-file', { detail: { filePath } }));
  };

  return (
    <section
      className="ws-turn-changes"
      aria-label={t('activity:toolSteps.changesLabel', 'Files this turn changed')}
    >
      <GitCompareArrows className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <strong className="font-medium text-foreground">
        {t(
          files.length === 1 ? 'activity:toolSteps.fileChanged' : 'activity:toolSteps.filesChanged',
          {
            count: files.length,
            defaultValue: files.length === 1 ? '{{count}} file changed' : '{{count}} files changed',
          },
        )}
      </strong>
      {(added > 0 || removed > 0) && (
        <span className="ws-step-counts">
          {added > 0 && <span className="added">+{added}</span>}
          {removed > 0 && <span className="removed">-{removed}</span>}
        </span>
      )}
      <span className="flex flex-wrap items-center gap-1 min-w-0">
        {files.slice(0, 6).map((file) => (
          <button
            key={file.path}
            type="button"
            title={file.path}
            onClick={() => openFile(file.path)}
            className="rounded border border-border/50 bg-background/60 px-1.5 py-0.5 font-mono text-[11px] text-foreground/90 transition-colors hover:border-primary/40 hover:bg-muted/60"
          >
            {pathParts(file.path).name}
          </button>
        ))}
        {files.length > 6 && (
          <span className="text-[11px] text-muted-foreground">+{files.length - 6}</span>
        )}
      </span>
      <button
        type="button"
        onClick={() => showPanel('changes')}
        className="ml-auto rounded border border-border/60 bg-secondary/50 px-2 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:bg-secondary"
      >
        {t('activity:toolSteps.review', 'Review changes')}
      </button>
    </section>
  );
}

export const ToolGroup = memo(function ToolGroup({
  tools,
  defaultOpen = false,
  grouped = true,
  isContinuation = false,
  readOnly = false,
}: ToolGroupProps) {
  const { t } = useAppTranslation();
  const [open, setOpen] = useState(defaultOpen);
  const [filter, setFilter] = useState<ToolGroupFilter>('all');
  const [expandAllSignal, setExpandAllSignal] = useState<{ open: boolean; seq: number }>({
    open: false,
    seq: 0,
  });

  const running = tools.filter((tool) => tool.toolResult === undefined).length;
  const errored = tools.filter((tool) => tool.isError).length;
  const succeeded = tools.length - running - errored;
  const totalMs = tools.reduce((acc, tool) => acc + (tool.toolDurationMs ?? 0), 0);
  const totalOutputBytes = tools.reduce((acc, tool) => acc + (tool.toolOutputBytes ?? 0), 0);
  const filteredTools = tools.filter((tool) => {
    if (filter === 'failed') return !!tool.isError;
    if (filter === 'running') return tool.toolResult === undefined;
    return true;
  });

  const timelineItems = useMemo(
    () => groupConsecutiveLookups(filteredTools, grouped && filter === 'all'),
    [filteredTools, grouped, filter],
  );
  const changedFiles = useMemo(
    () => (running === 0 ? changedFilesFromTools(tools) : []),
    [running, tools],
  );

  // Single tool? Render as a normal bubble — grouping overhead is just noise,
  // but still show the changed-files summary bar underneath a finished edit/write.
  if (tools.length === 1) {
    return (
      <>
        <MessageBubble
          message={expectDefined(tools[0])}
          isFirst
          isContinuation={isContinuation}
          readOnly={readOnly}
        />
        {!readOnly && changedFiles.length > 0 && (
          <div className="ws-tool-group flex gap-3">
            <div className="flex-shrink-0 w-8" aria-hidden />
            <div className="max-w-[85%] sm:max-w-[52rem] flex-1 min-w-0">
              <TurnChangesBar files={changedFiles} />
            </div>
          </div>
        )}
      </>
    );
  }

  // While running, show the newest active tool right in the group header.
  const currentRunning =
    running > 0 ? [...tools].reverse().find((tool) => tool.toolResult === undefined) : undefined;
  const currentRunningHint = currentRunning
    ? summarizeToolInput(currentRunning.toolName ?? '', currentRunning.toolInput)
    : '';
  const CurrentRunningIcon = currentRunning
    ? getToolVisual(currentRunning.toolName ?? '').Icon
    : null;

  // Show a concise counted breakdown of the tools inside ("read ×4, edit ×2, bash")
  // so long turns communicate their shape without opening the group.
  const nameCounts = new Map<string, number>();
  for (const tool of tools) {
    if (!tool.toolName) continue;
    const label = toolDisplayName(tool.toolName, tool.toolInput);
    nameCounts.set(label, (nameCounts.get(label) ?? 0) + 1);
  }
  const countedNames = [...nameCounts.entries()].map(([name, count]) =>
    count > 1 ? `${name} ×${count}` : name,
  );
  const preview = countedNames.slice(0, 3).join(', ');
  const more = countedNames.length > 3 ? ` +${countedNames.length - 3}` : '';
  const showBody = !grouped || open;
  const firstFailed = errored > 0 ? tools.find((tool) => tool.isError) : undefined;
  const collapsedErrorLine =
    grouped && !open && firstFailed
      ? errorExcerpt(firstFailed.toolResult, 1, toolFamily(firstFailed.toolName ?? '') === 'shell')
      : '';
  const showToolbar = grouped && (errored > 0 || running > 0 || timelineItems.length > 1);

  return (
    <div className="ws-tool-group flex gap-3 animate-message">
      {isContinuation ? (
        <div className="flex-shrink-0 w-8 h-8" aria-hidden />
      ) : (
        <div className="flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center bg-secondary text-secondary-foreground ring-2 ring-offset-2 ring-offset-background ring-secondary/20">
          <Terminal className="h-4 w-4" />
        </div>
      )}

      <div className="flex flex-col max-w-[85%] sm:max-w-[52rem] flex-1 min-w-0">
        <div className="ws-tool-group-card">
          {grouped && (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              className={cn(
                'ws-tool-group-header flex w-full flex-wrap items-center gap-2 px-3 py-2 text-left text-sm font-medium cursor-pointer select-none transition-colors hover:bg-muted/35',
                open && 'border-b border-border/45',
              )}
            >
              {open ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              )}
              <span className="font-mono text-xs font-semibold text-foreground">
                {t('activity:toolGroup.toolCalls', { count: tools.length })}
              </span>
              {running > 0 ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-warning" />
              ) : errored > 0 ? (
                <XCircle className="h-3.5 w-3.5 shrink-0 text-destructive" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" />
              )}
              {succeeded > 0 && (
                <span className="rounded-full border border-success/30 bg-success/[0.07] px-1.5 py-0.5 font-mono text-[10px] font-medium text-success">
                  {t('activity:toolGroup.succeeded', {
                    count: succeeded,
                    defaultValue: '{{count}} succeeded',
                  })}
                </span>
              )}
              {errored > 0 && (
                <span className="rounded-full border border-destructive/30 bg-destructive/[0.08] px-1.5 py-0.5 font-mono text-[10px] font-medium text-destructive">
                  {t('activity:toolGroup.failed', {
                    count: errored,
                    defaultValue: '{{count}} failed',
                  })}
                </span>
              )}
              {running > 0 && (
                <span className="rounded-full border border-warning/30 bg-warning/[0.08] px-1.5 py-0.5 font-mono text-[10px] font-medium text-warning">
                  {t('activity:toolGroup.running', {
                    count: running,
                    defaultValue: '{{count}} running',
                  })}
                </span>
              )}
              {totalMs > 0 && (
                <span className="text-[11px] text-muted-foreground tabular-nums font-normal">
                  {formatDuration(totalMs)}
                </span>
              )}
              {totalOutputBytes > 0 && (
                <span className="text-[11px] text-muted-foreground tabular-nums font-normal">
                  {formatDataSize(totalOutputBytes)}
                </span>
              )}
              {currentRunning && CurrentRunningIcon ? (
                <span
                  className="inline-flex items-center gap-1.5 min-w-0 truncate font-mono text-[11px] text-muted-foreground"
                  title={currentRunningHint || currentRunning.toolName}
                >
                  <CurrentRunningIcon className="h-3 w-3 shrink-0 text-warning" />
                  <span className="font-medium text-foreground/90 shrink-0">
                    {toolDisplayName(currentRunning.toolName ?? '', currentRunning.toolInput)}
                  </span>
                  {currentRunningHint ? (
                    <code className="truncate text-muted-foreground/80">{currentRunningHint}</code>
                  ) : null}
                </span>
              ) : preview ? (
                <span className="text-[11px] text-muted-foreground/80 font-mono truncate">
                  · {preview}
                  {more}
                </span>
              ) : null}
              <StepSpectrum tools={tools} />
            </button>
          )}

          {collapsedErrorLine && firstFailed && (
            <div
              className="flex items-center gap-2 border-t border-destructive/20 bg-destructive/[0.04] px-3 py-1.5 font-mono text-[11px] text-destructive"
              data-testid="tool-group-error-peek"
            >
              <span className="shrink-0 font-semibold">
                {toolDisplayName(firstFailed.toolName ?? '', firstFailed.toolInput)}:
              </span>
              <span className="truncate">{collapsedErrorLine}</span>
            </div>
          )}

          {showBody && (
            <div className="tool-details">
              {showToolbar && (
                <div
                  aria-label={t('activity:toolGroup.filterLabel', 'Filter tool calls')}
                  className="flex flex-wrap items-center gap-1 border-b border-border/35 bg-muted/15 px-3 py-1.5"
                  role="toolbar"
                >
                  {(errored > 0 || running > 0) &&
                    (
                      [
                        ['all', tools.length, 'filterAll', 'All ({{count}})'],
                        ['failed', errored, 'filterFailed', 'Failed ({{count}})'],
                        ['running', running, 'filterRunning', 'Running ({{count}})'],
                      ] as const
                    )
                      .filter(([, count]) => count > 0)
                      .map(([nextFilter, count, key, defaultValue]) => (
                        <button
                          aria-pressed={filter === nextFilter}
                          className={cn(
                            'rounded-full border px-2 py-0.5 font-mono text-[10px] transition-colors',
                            filter === nextFilter
                              ? 'border-primary/40 bg-primary/10 text-primary font-medium'
                              : 'border-border/50 bg-background/50 text-muted-foreground hover:text-foreground',
                          )}
                          key={nextFilter}
                          onClick={() => setFilter(nextFilter)}
                          type="button"
                        >
                          {t(`activity:toolGroup.${key}`, { count, defaultValue })}
                        </button>
                      ))}
                  {timelineItems.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandAllSignal((prev) => ({ open: !prev.open, seq: prev.seq + 1 }))
                      }
                      className="ml-auto inline-flex items-center gap-1 rounded-full border border-border/50 bg-background/50 px-2 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {expandAllSignal.open ? (
                        <>
                          <ChevronsDownUp className="h-3 w-3" aria-hidden="true" />
                          <span>{t('activity:toolResult.collapse', 'collapse')}</span>
                        </>
                      ) : (
                        <>
                          <ChevronsUpDown className="h-3 w-3" aria-hidden="true" />
                          <span>{t('activity:toolResult.expand', 'expand')}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}

              {timelineItems.length > 0 ? (
                <div className="ws-tool-timeline py-1">
                  {timelineItems.map((item) =>
                    item.kind === 'lookup-group' ? (
                      <LookupStepGroup
                        key={item.id}
                        verb={item.verb}
                        messages={item.messages}
                        readOnly={readOnly}
                        forceExpandSignal={expandAllSignal}
                      />
                    ) : (
                      <ToolLedgerCard
                        key={item.message.id}
                        message={item.message}
                        readOnly={readOnly}
                        inTimeline
                        forceExpandSignal={expandAllSignal}
                      />
                    ),
                  )}
                </div>
              ) : (
                <p className="px-3 py-2 font-mono text-[11px] italic text-muted-foreground">
                  {t('activity:toolGroup.noMatchingCalls', 'No matching tool calls')}
                </p>
              )}
            </div>
          )}
        </div>

        {!readOnly && <TurnChangesBar files={changedFiles} />}
      </div>
    </div>
  );
});
