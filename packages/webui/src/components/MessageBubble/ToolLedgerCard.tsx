import {
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileCode2,
  ListChecks,
  Loader2,
  XCircle,
} from 'lucide-react';
import { memo, useEffect, useMemo, useState } from 'react';
import { useAppTranslation } from '@/i18n';
import { getToolTooltip, getToolVisual } from '@/lib/tool-icon';
import { summarizeToolInput, toolDisplayName, toolFlowMetricsLabel } from '@/lib/tool-summary';
import { cn } from '@/lib/utils';
import type { ChatMessage } from '@/stores';
import { diffFromToolInput, ToolDiffView } from '../DiffView';
import { ToolResult } from '../ToolResult';
import { BrowserOriginApproval, browserBlockedOrigin } from './BrowserOriginApproval.js';
import { CopyButton } from './CopyButton.js';
import { DesignReferenceCard } from './DesignReferenceCard.js';
import { GeneratedImagePreview } from './GeneratedImagePreview.js';
import { ToolCallOverview } from './ToolCallOverview.js';
import { ToolInputView } from './ToolInputView.js';
import './ledger.css';
import {
  errorExcerpt,
  extractDiffSummary,
  extractFilePath,
  extractHttpUrl,
  extractTodoPlan,
  FILE_VERBS,
  type PlanItem,
  parseMcpToolName,
  pathParts,
  stepVerbFor,
  toolFamily,
} from './tool-steps-model.js';
import {
  downloadTextFile,
  extractExitCode,
  fileExtensionFor,
  formatToolDuration,
} from './utils.js';

type Status = 'running' | 'error' | 'ok';

function statusOf(message: ChatMessage): Status {
  if (message.toolResult === undefined) return 'running';
  return message.isError ? 'error' : 'ok';
}

function formatOutputBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

function StepSummaryTarget({
  verb,
  summary,
  filePath,
}: {
  verb: ReturnType<typeof stepVerbFor>;
  summary: string;
  filePath?: string | null | undefined;
}) {
  if (!verb || !FILE_VERBS.has(verb)) {
    return (
      <span className="ws-tool-summary min-w-0 basis-full order-2 truncate text-muted-foreground/85 sm:order-none sm:flex-1">
        {summary}
      </span>
    );
  }
  const primaryPath =
    filePath && summary.includes(filePath) ? filePath : !summary.includes(' ') ? summary : null;
  if (!primaryPath) {
    return (
      <span className="ws-tool-summary min-w-0 basis-full order-2 truncate text-muted-foreground/85 sm:order-none sm:flex-1">
        {summary}
      </span>
    );
  }
  const idx = summary.indexOf(primaryPath);
  const rest = summary.slice(idx + primaryPath.length).trim();
  const { folder, name } = pathParts(primaryPath);
  return (
    <span
      className="ws-tool-summary ws-step-path min-w-0 basis-full order-2 sm:order-none sm:flex-1"
      title={summary}
    >
      {folder ? <span className="ws-step-folder">{folder}</span> : null}
      <span className="ws-step-file">{name}</span>
      {rest ? <span className="ml-1.5 shrink-0 text-muted-foreground/70">{rest}</span> : null}
    </span>
  );
}

function InlineDiffPreview({ diff }: { diff: { removed: string[]; added: string[] } }) {
  return (
    <div className="ws-step-diff" aria-hidden="true">
      {diff.removed.map((line, i) => (
        <div key={`r${i}`} className="removed">
          <span>-</span>
          <code>{line || ' '}</code>
        </div>
      ))}
      {diff.added.map((line, i) => (
        <div key={`a${i}`} className="added">
          <span>+</span>
          <code>{line || ' '}</code>
        </div>
      ))}
    </div>
  );
}

function TodoPlanPreview({ items }: { items: readonly PlanItem[] }) {
  const { t } = useAppTranslation();
  const done = items.filter((item) => item.status === 'completed').length;
  const pct = items.length > 0 ? (done / items.length) * 100 : 0;
  return (
    <section className="ws-plan-card" aria-label={t('activity:toolSteps.plan', 'Plan')}>
      <header className="flex items-center gap-2 text-xs">
        <ListChecks className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
        <strong className="font-semibold text-foreground">
          {t('activity:toolSteps.plan', 'Plan')}
        </strong>
        <span className="text-[11px] text-muted-foreground tabular-nums">
          {t('activity:toolSteps.planDone', {
            done,
            total: items.length,
            defaultValue: '{{done}} of {{total}} done',
          })}
        </span>
      </header>
      <div
        className="ws-plan-bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={items.length}
        aria-valuenow={done}
      >
        <span style={{ width: `${pct}%` }} />
      </div>
      <ol className="space-y-1 text-xs">
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-2 leading-snug">
            <span
              aria-hidden="true"
              className={cn(
                'grid h-3.5 w-3.5 shrink-0 place-items-center rounded border',
                item.status === 'completed' && 'border-success bg-success text-background',
                item.status === 'in_progress' && 'rounded-full border-primary',
                item.status === 'pending' && 'border-border',
              )}
            >
              {item.status === 'completed' ? (
                <Check className="h-2.5 w-2.5 stroke-[3]" />
              ) : item.status === 'in_progress' ? (
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              ) : null}
            </span>
            <span
              className={cn(
                item.status === 'completed' && 'text-muted-foreground line-through',
                item.status === 'in_progress' && 'font-medium text-foreground',
                item.status === 'pending' && 'text-muted-foreground',
              )}
            >
              {item.content}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function extractCommandInput(
  family: ReturnType<typeof toolFamily>,
  input: unknown,
): { command: string; cwd?: string } | null {
  if (family !== 'shell' || !input || typeof input !== 'object' || Array.isArray(input)) {
    return null;
  }
  const obj = input as Record<string, unknown>;
  const command = typeof obj['command'] === 'string' ? obj['command'].trim() : '';
  if (!command) return null;
  const cwd = typeof obj['cwd'] === 'string' && obj['cwd'].trim() ? obj['cwd'].trim() : undefined;
  return cwd ? { command, cwd } : { command };
}

/**
 * A single tool call rendered as a sleek timeline step (when inside ToolGroup)
 * or a framed Terminal Ledger card (when standalone). Uses family-tinted
 * circular icon nodes, muted-folder/bright-file paths, inline +N/-M counts,
 * compact small-edit diffs, multi-line error excerpts, and live command tails.
 */
export const ToolLedgerCard = memo(function ToolLedgerCard({
  message,
  readOnly = false,
  inTimeline = false,
  forceExpandSignal,
}: {
  message: ChatMessage;
  readOnly?: boolean | undefined;
  /** True when rendered as a row inside ToolGroup's unified timeline card. */
  inTimeline?: boolean | undefined;
  /** Optional expand/collapse-all broadcast from parent ToolGroup. */
  forceExpandSignal?: { open: boolean; seq: number } | undefined;
}) {
  const { t } = useAppTranslation();
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (forceExpandSignal && forceExpandSignal.seq > 0) {
      setExpanded(forceExpandSignal.open);
    }
  }, [forceExpandSignal]);
  const status = statusOf(message);
  const statusLabel =
    status === 'running'
      ? t('activity:message.toolRunning', 'Running')
      : status === 'error'
        ? t('activity:message.toolFailed', 'Failed')
        : t('activity:message.toolSucceeded', 'Succeeded');

  const toolName = message.toolName ?? '';
  const family = toolFamily(toolName);
  const mcpInfo = useMemo(() => parseMcpToolName(toolName), [toolName]);
  const verb = stepVerbFor(toolName, status === 'running');
  const blockedOrigin = browserBlockedOrigin(toolName, message.toolResult, message.isError);
  const { Icon: ToolIcon } = getToolVisual(toolName);
  const tooltip = getToolTooltip(toolName);

  const filePath = extractFilePath(message.toolInput);
  const httpUrl = useMemo(() => extractHttpUrl(message.toolInput), [message.toolInput]);
  const inputSummary =
    message.toolInput !== undefined ? summarizeToolInput(toolName, message.toolInput) : '';
  const resultLines =
    message.toolOutputLines ?? (message.toolResult ? message.toolResult.split('\n').length : 0);
  const exitCode = extractExitCode(message.toolResult);
  const hasBody =
    (message.toolResult !== undefined && message.toolResult.length > 0) ||
    (message.toolInput !== undefined &&
      Object.keys((message.toolInput as object) ?? {}).length > 0);

  const diffSummary = useMemo(
    () => extractDiffSummary(toolName, message.toolInput),
    [toolName, message.toolInput],
  );
  const diff = expanded ? diffFromToolInput(toolName, message.toolInput) : null;
  const commandInput = useMemo(
    () => extractCommandInput(family, message.toolInput),
    [family, message.toolInput],
  );
  const todoItems = useMemo(
    () => extractTodoPlan(toolName, message.toolInput),
    [toolName, message.toolInput],
  );
  const failedExcerpt = useMemo(
    () =>
      !expanded && status === 'error'
        ? errorExcerpt(message.toolResult, 3, family === 'shell')
        : '',
    [expanded, status, message.toolResult, family],
  );
  const toolFlowMetrics = toolFlowMetricsLabel(message.toolResult);

  return (
    <div
      data-message-id={inTimeline ? message.id : undefined}
      data-tool-state={status}
      data-family={family}
      className={cn(
        'ws-ledger min-w-0 max-w-full overflow-hidden',
        inTimeline ? 'ws-ledger--timeline' : 'border border-l-2 border-border/50',
        status === 'ok' && 'ws-ledger--ok',
        status === 'error' && 'ws-ledger--error',
        status === 'running' && 'ws-ledger--running',
      )}
    >
      {/* ── Header row (whole row toggles) ─────────────────────────────── */}
      <button
        type="button"
        onClick={() => hasBody && setExpanded((v) => !v)}
        aria-expanded={hasBody ? expanded : undefined}
        title={tooltip}
        className={cn(
          'ws-tool-disclosure flex w-full items-center gap-2.5 text-left font-mono text-xs select-none transition-colors',
          inTimeline ? 'min-h-[36px] px-3 py-1.5' : 'px-3 py-2',
          hasBody ? 'cursor-pointer hover:bg-muted/35' : 'cursor-default',
        )}
      >
        <span className="ws-step-icon" aria-hidden="true">
          <ToolIcon className="h-3.5 w-3.5" />
        </span>

        <span className="ws-tool-identity flex min-w-0 max-w-[50%] flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 wrap-anywhere font-semibold tracking-tight text-foreground">
            {mcpInfo ? mcpInfo.tool : toolDisplayName(toolName, message.toolInput)}
          </span>
          {mcpInfo && (
            <span
              className="min-w-0 rounded-full border border-border/60 bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium wrap-anywhere text-muted-foreground"
              data-testid="mcp-server-badge"
            >
              {mcpInfo.server}
            </span>
          )}
        </span>

        {inputSummary ? (
          <StepSummaryTarget verb={verb} summary={inputSummary} filePath={filePath} />
        ) : (
          <span className="flex-1" />
        )}

        {/* Inline +N -M edit counts */}
        {diffSummary && (diffSummary.added > 0 || diffSummary.removed > 0) && (
          <span className="ws-step-counts">
            {diffSummary.added > 0 && <span className="added">+{diffSummary.added}</span>}
            {diffSummary.removed > 0 && <span className="removed">-{diffSummary.removed}</span>}
          </span>
        )}

        {/* Meta cluster — right aligned, tabular so it never jitters. */}
        <span className="ws-tool-meta flex max-w-full shrink-0 items-center gap-2 tabular-nums text-muted-foreground/75">
          {resultLines > 0 && !expanded && !diffSummary && (
            <span className="hidden text-[10px] sm:inline">
              {t('activity:message.linesSuffix', { count: resultLines })}
            </span>
          )}
          {message.toolOutputBytes !== undefined && (
            <span className="text-[10px]">{formatOutputBytes(message.toolOutputBytes)}</span>
          )}
          {message.toolOutputTokens !== undefined && message.toolOutputTokens > 0 && (
            <span className="text-[10px]">~{message.toolOutputTokens.toLocaleString()} tok</span>
          )}
          {exitCode !== undefined && (
            <span
              className={cn(
                'rounded px-1 py-0.5 text-[10px] font-semibold',
                exitCode === 0
                  ? 'bg-success/10 text-success'
                  : 'bg-destructive/10 text-destructive',
              )}
            >
              exit {exitCode}
            </span>
          )}
          {typeof message.toolDurationMs === 'number' && (
            <span className="text-[10px]">{formatToolDuration(message.toolDurationMs)}</span>
          )}

          <span className="inline-flex shrink-0 items-center gap-2">
            <span className="inline-flex items-center gap-1">
              {status === 'running' ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-warning" aria-hidden="true" />
                  <span className="text-[10px] font-semibold text-warning">{statusLabel}</span>
                </>
              ) : status === 'error' ? (
                <>
                  <XCircle className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                  <span className="text-[10px] font-semibold text-destructive">{statusLabel}</span>
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                  <span className="sr-only">{statusLabel}</span>
                </>
              )}
            </span>

            {hasBody ? (
              expanded ? (
                <ChevronDown className="h-3.5 w-3.5 opacity-60" aria-hidden />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 opacity-60" aria-hidden />
              )
            ) : null}
          </span>
        </span>
      </button>

      {toolFlowMetrics && (
        <p
          className={cn(
            'border-t border-border/35 py-1.5 font-mono text-[11px] text-muted-foreground',
            inTimeline ? 'pl-[46px] pr-3' : 'px-3',
          )}
          role="status"
          aria-label={t('activity:toolOverview.toolFlowMeasuredOutput')}
        >
          {toolFlowMetrics}
        </p>
      )}

      {/* ── Plan checklist card for todo calls ─────────────────────────── */}
      {!expanded && todoItems.length > 0 && <TodoPlanPreview items={todoItems} />}

      {/* ── Compact inline diff for small edits (hidden once expanded) ─── */}
      {!expanded && diffSummary?.inlineDiff && <InlineDiffPreview diff={diffSummary.inlineDiff} />}

      {/* ── What image_generate drew, visible without opening the card. ─── */}
      {status === 'ok' && toolName === 'image_generate' && (
        <GeneratedImagePreview result={message.toolResult} messageId={message.id} />
      )}

      {/* ── Design DNA & DESIGN.md 4-stage pipeline stepper + artifact links ── */}
      {toolName === 'design_reference' && (
        <DesignReferenceCard
          status={status}
          input={message.toolInput}
          result={message.toolResult}
          progressLines={message.progressLines}
        />
      )}

      {/* ── Live progress lines (while running) ────────────────────────── */}
      {message.toolResult === undefined &&
        message.progressLines &&
        message.progressLines.length > 0 && (
          <pre className="ws-running-cmd">{message.progressLines.slice(-12).join('\n')}</pre>
        )}

      {/* ── Multi-line error excerpt — readable without clicking. ───────── */}
      {failedExcerpt && (
        <pre
          className="ws-step-error"
          role="note"
          aria-label={t('activity:toolSteps.errorOutput', 'Error output')}
        >
          {failedExcerpt}
        </pre>
      )}

      {blockedOrigin && !readOnly && <BrowserOriginApproval origin={blockedOrigin} />}

      {/* ── Expanded body ──────────────────────────────────────────────── */}
      {expanded && (
        <div className="ws-tool-body border-t border-border/40">
          <ToolCallOverview message={message} />
          <details className="group/details" open>
            <summary className="flex cursor-pointer select-none items-center gap-2 border-b border-border/30 px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/75 hover:bg-muted/30">
              <span>{t('activity:message.details', 'Details')}</span>
              <span className="ml-auto flex items-center gap-2 normal-case font-normal">
                {httpUrl && !readOnly && (
                  <a
                    href={httpUrl.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(ev) => ev.stopPropagation()}
                    className="inline-flex items-center gap-1 rounded border border-border/50 bg-background/60 px-1.5 py-0.5 text-[10px] text-foreground/85 transition-colors hover:border-primary/40 hover:bg-muted/60"
                    title={httpUrl.href}
                    data-testid="tool-url-link"
                  >
                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="max-w-[28ch] truncate">{httpUrl.label}</span>
                  </a>
                )}
                {filePath && !readOnly && (
                  <button
                    type="button"
                    onClick={(ev) => {
                      ev.preventDefault();
                      ev.stopPropagation();
                      window.dispatchEvent(
                        new CustomEvent('wrongstack:open-file', { detail: { filePath } }),
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded border border-border/50 bg-background/60 px-1.5 py-0.5 text-[10px] text-foreground/85 transition-colors hover:border-primary/40 hover:bg-muted/60"
                    title={filePath}
                  >
                    <FileCode2 className="h-3 w-3" aria-hidden="true" />
                    <span>{pathParts(filePath).name}</span>
                  </button>
                )}
                {message.toolResult !== undefined && message.toolResult.length > 0 && (
                  <CopyButton
                    text={message.toolResult}
                    label={t('common:action.copy')}
                    className="text-[10px] text-muted-foreground/80 hover:text-foreground"
                  />
                )}
                {message.toolResult !== undefined && message.toolResult.split('\n').length > 5 && (
                  <button
                    type="button"
                    onClick={(ev) => {
                      ev.preventDefault();
                      ev.stopPropagation();
                      const ext = fileExtensionFor(message.toolName);
                      const base = (message.toolName ?? 'output')
                        .replace(/[^a-z0-9_-]+/gi, '-')
                        .toLowerCase();
                      downloadTextFile(
                        `${base}-${new Date().toISOString().replace(/[:.]/g, '-')}.${ext}`,
                        message.toolResult ?? '',
                      );
                    }}
                    className="inline-flex items-center gap-1 text-[10px] text-muted-foreground/80 transition-colors hover:text-foreground"
                    title={t('activity:message.downloadTitle')}
                  >
                    <Download className="h-3 w-3" />
                  </button>
                )}
              </span>
            </summary>
            {message.toolInput !== undefined &&
              (diff ? (
                <div className="p-2">
                  <ToolDiffView diff={diff} />
                </div>
              ) : commandInput ? (
                <div className="bg-muted/25 px-2.5 py-2 font-mono text-xs">
                  <div className="flex items-start gap-2 rounded-md border border-border/50 bg-background/70 px-2.5 py-1.5">
                    <span className="select-none text-success font-semibold" aria-hidden="true">
                      $
                    </span>
                    <code className="min-w-0 flex-1 whitespace-pre-wrap break-all text-foreground">
                      {commandInput.command}
                    </code>
                    <CopyButton
                      text={commandInput.command}
                      label={t('common:action.copy')}
                      className="shrink-0 text-[10px] text-muted-foreground/75 hover:text-foreground"
                    />
                  </div>
                  {commandInput.cwd && (
                    <div className="mt-1 px-1 text-[10px] text-muted-foreground">
                      cwd: <span className="text-foreground/80">{commandInput.cwd}</span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto bg-muted/25 p-2.5">
                  <div className="mb-1.5 flex items-center gap-1 font-mono text-[10px] uppercase tracking-wide text-muted-foreground/70">
                    <Clock className="h-3 w-3" />
                    <span>{t('activity:message.inputLabel')}</span>
                  </div>
                  <ToolInputView input={message.toolInput} />
                </div>
              ))}

            {message.toolResult !== undefined && message.toolResult.length > 0 && (
              <div className="p-2">
                <ToolResult
                  toolName={message.toolName}
                  result={message.toolResult}
                  isError={message.isError}
                  sageLines={message.sageLines}
                />
              </div>
            )}

            {message.toolResult !== undefined && message.toolResult.length === 0 && (
              <div className="px-2.5 py-1.5 font-mono text-[11px] italic text-muted-foreground">
                {t('activity:message.empty')}
              </div>
            )}
          </details>
        </div>
      )}
    </div>
  );
});
