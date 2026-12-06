import {
  Brain,
  ChevronDown,
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  FileCode2,
  Folder,
  Search,
  X,
} from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { useAppTranslation } from '@/i18n';
import { extractSageBlock } from '@/lib/sage-block';
import { cn } from '@/lib/utils';
import { ToolDiffView } from './DiffView';
import { CopyButton } from './MessageBubble/CopyButton.js';
import { pathParts } from './MessageBubble/tool-steps-model.js';

/** When a tool dumps hundreds of lines of output, the chat turns into a
 *  scroll-wall. This threshold gates the auto-collapse: anything longer
 *  shows the first ~LONG_PEEK_LINES with a "Show all N more" toggle. */
const LONG_OUTPUT_THRESHOLD = 25;
const LONG_PEEK_LINES = 12;
const FILE_LIST_PEEK = 14;
const MATCH_LIST_PEEK = 16;

const FILE_FILTER_THRESHOLD = 8;
const MATCH_FILTER_THRESHOLD = 6;

function InlineFilterInput({
  value,
  onChange,
  matched,
  total,
  placeholder = 'Filter…',
}: {
  value: string;
  onChange: (next: string) => void;
  matched: number;
  total: number;
  placeholder?: string;
}) {
  return (
    <div className="inline-flex items-center gap-1 rounded border border-border/50 bg-background/70 px-1.5 py-0.5 text-[11px] font-mono">
      <Search className="h-3 w-3 shrink-0 text-muted-foreground/70" aria-hidden="true" />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-24 sm:w-36 bg-transparent text-[11px] text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
      />
      {value && (
        <>
          <span className="text-[10px] text-muted-foreground tabular-nums">
            {matched}/{total}
          </span>
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="Clear filter"
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="h-3 w-3" />
          </button>
        </>
      )}
    </div>
  );
}

function openProjectFile(filePath: string) {
  window.dispatchEvent(new CustomEvent('wrongstack:open-file', { detail: { filePath } }));
}

/**
 * Render `text` as a monospace block, auto-collapsing when it exceeds
 * LONG_OUTPUT_THRESHOLD lines. The first LONG_PEEK_LINES stay visible;
 * the rest expand on click. Keeping the wrap class configurable lets the
 * `numbered` path use `whitespace-pre` (no wrap) and the bash/plain path
 * use `whitespace-pre-wrap break-all` (wrap and break long URLs/paths).
 */
type DiagnosticLineTone = 'pass' | 'fail' | 'warn' | null;

function diagnosticToneFor(line: string): DiagnosticLineTone {
  const trimmed = line.trim();
  if (!trimmed) return null;
  if (
    /^(FAIL\b|×\s|✗\s|ERROR\b|Error:|AssertionError:|TypeError:|SyntaxError:|FATAL\b)/.test(trimmed)
  ) {
    return 'fail';
  }
  if (/^(PASS\b|✓\s|✔\s|ok\s+\d+)/.test(trimmed)) {
    return 'pass';
  }
  if (/^(WARN\b|WARNING\b|⚠)/.test(trimmed)) {
    return 'warn';
  }
  return null;
}

function CollapsibleText({
  text,
  isError,
  className,
  wrapClass,
  showLineNumbers,
  defaultCollapsed,
  highlightDiagnostics,
}: {
  text: string;
  isError?: boolean | undefined;
  className?: string | undefined;
  wrapClass: string;
  showLineNumbers?: boolean | undefined;
  defaultCollapsed?: boolean | undefined;
  highlightDiagnostics?: boolean | undefined;
}) {
  const lines = useMemo(() => text.split('\n'), [text]);
  const isLong = lines.length > LONG_OUTPUT_THRESHOLD;
  const [expanded, setExpanded] = useState(defaultCollapsed ? false : !isLong);
  const [query, setQuery] = useState('');
  const { t } = useAppTranslation();
  const normalizedQuery = query.trim().toLowerCase();
  const filteredLines = useMemo(() => {
    if (!normalizedQuery) return lines;
    return lines.filter((line) => line.toLowerCase().includes(normalizedQuery));
  }, [lines, normalizedQuery]);
  const visibleLines = normalizedQuery
    ? filteredLines
    : expanded
      ? lines
      : lines.slice(0, LONG_PEEK_LINES);
  const shown = visibleLines.join('\n');
  const hasDiagnostics = useMemo(
    () => !!highlightDiagnostics && visibleLines.some((line) => diagnosticToneFor(line) !== null),
    [highlightDiagnostics, visibleLines],
  );
  const renderGutter =
    !!showLineNumbers && isLong && expanded && !normalizedQuery && !hasDiagnostics;
  return (
    <div className={cn('rounded-md border bg-background/40 overflow-hidden', className)}>
      {isLong && expanded && (
        <div className="flex items-center justify-between gap-2 px-2 py-1 border-b bg-muted/25 text-[11px] font-mono text-muted-foreground">
          <span className="tabular-nums">{lines.length} lines</span>
          <InlineFilterInput
            value={query}
            onChange={setQuery}
            matched={filteredLines.length}
            total={lines.length}
            placeholder="Filter output…"
          />
        </div>
      )}
      {renderGutter ? (
        <div className="flex max-h-96 overflow-auto">
          <pre
            aria-hidden
            className="text-xs font-mono leading-[1.4] py-2 pl-2 pr-2 text-muted-foreground/70 select-none border-r border-border/40 bg-muted/20 tabular-nums text-right whitespace-pre shrink-0"
          >
            {lines.map((_, i) => `${i + 1}`).join('\n')}
          </pre>
          <pre
            className={cn(
              'text-xs font-mono leading-[1.4] py-2 px-2 flex-1 whitespace-pre',
              isError ? 'text-destructive' : 'text-foreground',
            )}
          >
            {shown}
          </pre>
        </div>
      ) : hasDiagnostics ? (
        <div
          data-tool-result-diagnostics="1"
          className={cn(
            'text-xs font-mono py-1.5 max-h-96 overflow-auto leading-[1.45]',
            isError ? 'text-destructive' : 'text-foreground',
          )}
        >
          {visibleLines.map((line, i) => {
            const tone = diagnosticToneFor(line);
            return (
              <div
                key={i}
                data-diag-tone={tone ?? undefined}
                className={cn(
                  'px-2',
                  wrapClass,
                  tone === 'pass' && 'bg-success/[0.06] text-success',
                  tone === 'fail' && 'bg-destructive/[0.08] text-destructive font-medium',
                  tone === 'warn' && 'bg-warning/[0.08] text-warning',
                )}
              >
                {line || ' '}
              </div>
            );
          })}
        </div>
      ) : (
        <pre
          className={cn(
            'text-xs font-mono p-2 max-h-96 overflow-auto',
            wrapClass,
            isError ? 'text-destructive' : 'text-foreground',
          )}
        >
          {shown}
        </pre>
      )}
      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="w-full flex items-center justify-center gap-1 px-2 py-1 border-t bg-muted/30 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
        >
          {expanded ? (
            <>
              <ChevronsUp className="h-3 w-3" />
              {t('activity:toolResult.collapseToLines', { count: LONG_PEEK_LINES })}
            </>
          ) : (
            <>
              <ChevronsDown className="h-3 w-3" />
              {t('activity:toolResult.showAllLines', {
                total: lines.length,
                more: lines.length - LONG_PEEK_LINES,
              })}
            </>
          )}
        </button>
      )}
    </div>
  );
}

interface GrepMatchItem {
  file: string;
  line?: number | undefined;
  text: string;
}

function FileListResult({
  files,
  className,
  defaultCollapsed,
}: {
  files: readonly string[];
  className?: string | undefined;
  defaultCollapsed?: boolean | undefined;
}) {
  const { t } = useAppTranslation();
  const [query, setQuery] = useState('');
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!normalizedQuery) return files;
    return files.filter((f) => f.toLowerCase().includes(normalizedQuery));
  }, [files, normalizedQuery]);
  const isLong = filtered.length > FILE_LIST_PEEK;
  const [expanded, setExpanded] = useState(defaultCollapsed ? false : !isLong);
  const shown = expanded || normalizedQuery ? filtered : filtered.slice(0, FILE_LIST_PEEK);

  return (
    <div
      data-tool-result-shape="file-list"
      className={cn('rounded-md border bg-background/40 overflow-hidden', className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1 border-b bg-muted/25 text-[11px] font-mono text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <FileCode2 className="h-3 w-3" aria-hidden="true" />
          <span className="tabular-nums">
            {t('activity:changes.fileCount', {
              count: files.length,
              defaultValue: files.length === 1 ? '{{count}} file' : '{{count}} files',
            })}
          </span>
        </span>
        {files.length > FILE_FILTER_THRESHOLD && (
          <InlineFilterInput
            value={query}
            onChange={setQuery}
            matched={filtered.length}
            total={files.length}
            placeholder="Filter files…"
          />
        )}
      </div>
      <div className="max-h-72 overflow-auto divide-y divide-border/25">
        {shown.map((filePath) => {
          const { folder, name } = pathParts(filePath);
          return (
            <button
              key={filePath}
              type="button"
              onClick={() => openProjectFile(filePath)}
              title={filePath}
              className="flex w-full items-baseline px-2.5 py-1 text-left font-mono text-xs transition-colors hover:bg-muted/40"
            >
              {folder ? <span className="truncate text-muted-foreground/70">{folder}</span> : null}
              <span className="shrink-0 font-medium text-foreground">{name}</span>
            </button>
          );
        })}
      </div>
      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="w-full flex items-center justify-center gap-1 px-2 py-1 border-t bg-muted/30 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
        >
          {expanded ? (
            <>
              <ChevronsUp className="h-3 w-3" />
              {t('activity:toolResult.collapseToLines', { count: FILE_LIST_PEEK })}
            </>
          ) : (
            <>
              <ChevronsDown className="h-3 w-3" />
              {t('activity:toolResult.showAllLines', {
                total: files.length,
                more: files.length - FILE_LIST_PEEK,
              })}
            </>
          )}
        </button>
      )}
    </div>
  );
}

function GrepMatchesResult({
  matches,
  totalCount,
  className,
  defaultCollapsed,
}: {
  matches: readonly GrepMatchItem[];
  totalCount: number;
  className?: string | undefined;
  defaultCollapsed?: boolean | undefined;
}) {
  const { t } = useAppTranslation();
  const [query, setQuery] = useState('');
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!normalizedQuery) return matches;
    return matches.filter(
      (m) =>
        m.file.toLowerCase().includes(normalizedQuery) ||
        m.text.toLowerCase().includes(normalizedQuery),
    );
  }, [matches, normalizedQuery]);
  const isLong = filtered.length > MATCH_LIST_PEEK;
  const [expanded, setExpanded] = useState(defaultCollapsed ? false : !isLong);
  const shown = expanded || normalizedQuery ? filtered : filtered.slice(0, MATCH_LIST_PEEK);

  const grouped = useMemo(() => {
    const map = new Map<string, GrepMatchItem[]>();
    for (const m of shown) {
      const list = map.get(m.file) ?? [];
      list.push(m);
      map.set(m.file, list);
    }
    return [...map.entries()];
  }, [shown]);

  return (
    <div
      data-tool-result-shape="grep-matches"
      className={cn('rounded-md border bg-background/40 overflow-hidden', className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1 border-b bg-muted/25 text-[11px] font-mono text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <Search className="h-3 w-3" aria-hidden="true" />
          <span className="tabular-nums">
            {totalCount} {totalCount === 1 ? 'match' : 'matches'}
          </span>
        </span>
        {matches.length > MATCH_FILTER_THRESHOLD && (
          <InlineFilterInput
            value={query}
            onChange={setQuery}
            matched={filtered.length}
            total={matches.length}
            placeholder="Filter matches…"
          />
        )}
      </div>
      <div className="max-h-80 overflow-auto divide-y divide-border/30 font-mono text-xs">
        {grouped.map(([file, items]) => {
          const { folder, name } = pathParts(file);
          return (
            <div key={file}>
              <button
                type="button"
                onClick={() => openProjectFile(file)}
                title={file}
                className="flex w-full items-center gap-1.5 bg-muted/20 px-2.5 py-1 text-left text-[11px] transition-colors hover:bg-muted/45"
              >
                <FileCode2 className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                {folder ? (
                  <span className="truncate text-muted-foreground/75">{folder}</span>
                ) : null}
                <span className="shrink-0 font-semibold text-foreground">{name}</span>
              </button>
              <div className="divide-y divide-border/15">
                {items.map((item, i) => (
                  <button
                    key={`${file}-${item.line ?? i}-${i}`}
                    type="button"
                    onClick={() => openProjectFile(file)}
                    title={item.line !== undefined ? `${file}:${item.line}` : file}
                    className="flex w-full items-start gap-2 px-2.5 py-0.5 text-left transition-colors hover:bg-muted/35"
                  >
                    {item.line !== undefined && (
                      <span className="w-9 shrink-0 select-none text-right text-[11px] text-muted-foreground/70 tabular-nums">
                        {item.line}
                      </span>
                    )}
                    <code className="min-w-0 flex-1 whitespace-pre-wrap break-all text-foreground/90">
                      {item.text}
                    </code>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="w-full flex items-center justify-center gap-1 px-2 py-1 border-t bg-muted/30 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
        >
          {expanded ? (
            <>
              <ChevronsUp className="h-3 w-3" />
              {t('activity:toolResult.collapseToLines', { count: MATCH_LIST_PEEK })}
            </>
          ) : (
            <>
              <ChevronsDown className="h-3 w-3" />
              {t('activity:toolResult.showAllLines', {
                total: matches.length,
                more: matches.length - MATCH_LIST_PEEK,
              })}
            </>
          )}
        </button>
      )}
    </div>
  );
}

interface TreeEntryItem {
  path: string;
  kind: 'file' | 'dir';
}

function NumberedCodeResult({
  text,
  isError,
  className,
  defaultCollapsed,
}: {
  text: string;
  isError?: boolean | undefined;
  className?: string | undefined;
  defaultCollapsed?: boolean | undefined;
}) {
  const { t } = useAppTranslation();
  const parsed = useMemo(() => {
    const rawLines = text.split('\n');
    let caption: string | null = null;
    let startIdx = 0;
    if (rawLines[0] && !/^\s*\d+→/.test(rawLines[0])) {
      caption = rawLines[0].trim();
      startIdx = 1;
    }
    const rows = rawLines.slice(startIdx).map((line) => {
      const m = /^\s*(\d+)→(.*)$/.exec(line);
      if (m) return { num: m[1] ?? '', code: m[2] ?? '' };
      return { num: '', code: line };
    });
    return { caption, rows };
  }, [text]);

  const isLong = parsed.rows.length > LONG_OUTPUT_THRESHOLD;
  const [expanded, setExpanded] = useState(defaultCollapsed ? false : !isLong);
  const [wrap, setWrap] = useState(false);
  const [query, setQuery] = useState('');
  const normalizedQuery = query.trim().toLowerCase();
  const filteredRows = useMemo(() => {
    if (!normalizedQuery) return parsed.rows;
    return parsed.rows.filter((r) => r.code.toLowerCase().includes(normalizedQuery));
  }, [parsed.rows, normalizedQuery]);
  const shown = normalizedQuery
    ? filteredRows
    : expanded
      ? parsed.rows
      : parsed.rows.slice(0, LONG_PEEK_LINES);

  return (
    <div
      data-tool-result-shape="numbered-code"
      className={cn('rounded-md border bg-background/40 overflow-hidden', className)}
    >
      {(parsed.caption || (isLong && expanded)) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1 border-b bg-muted/25 font-mono text-[11px] text-muted-foreground">
          <span className="truncate">{parsed.caption ?? `${parsed.rows.length} lines`}</span>
          <span className="flex items-center gap-2">
            {isLong && expanded && (
              <InlineFilterInput
                value={query}
                onChange={setQuery}
                matched={filteredRows.length}
                total={parsed.rows.length}
                placeholder="Filter lines…"
              />
            )}
            <button
              type="button"
              onClick={() => setWrap((w) => !w)}
              aria-pressed={wrap}
              className={cn(
                'rounded border px-1.5 py-0.5 text-[10px] transition-colors',
                wrap
                  ? 'border-primary/40 bg-primary/10 text-primary'
                  : 'border-border/50 bg-background/60 text-muted-foreground hover:text-foreground',
              )}
            >
              {wrap ? 'wrapped' : 'wrap'}
            </button>
          </span>
        </div>
      )}
      {wrap ? (
        <div className="max-h-96 overflow-auto py-2 px-2.5 font-mono text-xs leading-[1.45]">
          {shown.map((r, i) => (
            <div key={`${r.num}-${i}`} className="flex items-start gap-2.5">
              <span
                aria-hidden
                className="w-8 shrink-0 select-none text-right text-muted-foreground/65 tabular-nums"
              >
                {r.num}
              </span>
              <code
                className={cn(
                  'min-w-0 flex-1 whitespace-pre-wrap break-all',
                  isError ? 'text-destructive' : 'text-foreground',
                )}
              >
                {r.code || ' '}
              </code>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex max-h-96 overflow-auto">
          <pre
            aria-hidden
            className="text-xs font-mono leading-[1.45] py-2 pl-2.5 pr-2 text-muted-foreground/65 select-none border-r border-border/40 bg-muted/20 tabular-nums text-right whitespace-pre shrink-0"
          >
            {shown.map((r) => r.num).join('\n')}
          </pre>
          <pre
            className={cn(
              'text-xs font-mono leading-[1.45] py-2 px-2.5 flex-1 whitespace-pre',
              isError ? 'text-destructive' : 'text-foreground',
            )}
          >
            {shown.map((r) => r.code).join('\n')}
          </pre>
        </div>
      )}
      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="w-full flex items-center justify-center gap-1 px-2 py-1 border-t bg-muted/30 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
        >
          {expanded ? (
            <>
              <ChevronsUp className="h-3 w-3" />
              {t('activity:toolResult.collapseToLines', { count: LONG_PEEK_LINES })}
            </>
          ) : (
            <>
              <ChevronsDown className="h-3 w-3" />
              {t('activity:toolResult.showAllLines', {
                total: parsed.rows.length,
                more: parsed.rows.length - LONG_PEEK_LINES,
              })}
            </>
          )}
        </button>
      )}
    </div>
  );
}

function TreeResult({
  entries,
  totalFiles,
  totalDirs,
  truncated,
  className,
  defaultCollapsed,
}: {
  entries: readonly TreeEntryItem[];
  totalFiles: number;
  totalDirs: number;
  truncated?: boolean | undefined;
  className?: string | undefined;
  defaultCollapsed?: boolean | undefined;
}) {
  const { t } = useAppTranslation();
  const isLong = entries.length > FILE_LIST_PEEK;
  const [expanded, setExpanded] = useState(defaultCollapsed ? false : !isLong);
  const shown = expanded ? entries : entries.slice(0, FILE_LIST_PEEK);

  return (
    <div
      data-tool-result-shape="tree"
      className={cn('rounded-md border bg-background/40 overflow-hidden', className)}
    >
      <div className="flex items-center gap-2 px-2.5 py-1 border-b bg-muted/25 text-[11px] font-mono text-muted-foreground tabular-nums">
        <Folder className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>
          {totalFiles} {totalFiles === 1 ? 'file' : 'files'} · {totalDirs}{' '}
          {totalDirs === 1 ? 'dir' : 'dirs'}
          {truncated ? ' (truncated)' : ''}
        </span>
      </div>
      <div className="max-h-72 overflow-auto divide-y divide-border/20 font-mono text-xs">
        {shown.map((entry) => {
          const { folder, name } = pathParts(entry.path);
          if (entry.kind === 'dir') {
            return (
              <div
                key={`dir:${entry.path}`}
                className="flex items-center gap-1.5 px-2.5 py-1 text-muted-foreground"
              >
                <Folder className="h-3 w-3 shrink-0 text-primary/70" aria-hidden="true" />
                <span className="truncate">{entry.path}</span>
              </div>
            );
          }
          return (
            <button
              key={`file:${entry.path}`}
              type="button"
              onClick={() => openProjectFile(entry.path)}
              title={entry.path}
              className="flex w-full items-center gap-1.5 px-2.5 py-1 text-left transition-colors hover:bg-muted/40"
            >
              <FileCode2 className="h-3 w-3 shrink-0 text-muted-foreground/75" aria-hidden="true" />
              {folder ? <span className="truncate text-muted-foreground/70">{folder}</span> : null}
              <span className="shrink-0 font-medium text-foreground">{name}</span>
            </button>
          );
        })}
      </div>
      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="w-full flex items-center justify-center gap-1 px-2 py-1 border-t bg-muted/30 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
        >
          {expanded ? (
            <>
              <ChevronsUp className="h-3 w-3" />
              {t('activity:toolResult.collapseToLines', { count: FILE_LIST_PEEK })}
            </>
          ) : (
            <>
              <ChevronsDown className="h-3 w-3" />
              {t('activity:toolResult.showAllLines', {
                total: entries.length,
                more: entries.length - FILE_LIST_PEEK,
              })}
            </>
          )}
        </button>
      )}
    </div>
  );
}

interface Props {
  toolName?: string | undefined;
  result: string;
  isError?: boolean | undefined;
  className?: string | undefined;
  renderMode?: 'simple' | 'extend' | undefined;
  sageLines?: string[] | undefined;
}

/**
 * Decides which renderer to use for a tool result based on its shape /
 * tool name. The goal is to make output *legible at a glance*:
 *   - Read tool with leading line numbers stays line-numbered, monospace.
 *   - Glob / file-list JSON renders as clickable file rows.
 *   - Grep / search match JSON renders grouped by file with line numbers.
 *   - Edit / write / patch JSON carrying a unified `diff` renders red/green diff rows.
 *   - Bash output gets an "exit code N" pill footer split from stdout.
 *   - Other valid JSON gets pretty-printed and collapsible.
 *   - Everything else falls back to raw monospace.
 */
export const ToolResult = memo(function ToolResult({
  toolName,
  result,
  isError,
  className,
  renderMode,
  sageLines: sageLinesFromEvent,
}: Props) {
  const split = useMemo(() => extractSageBlock(result), [result]);
  const cleanOutput = split.cleanOutput;
  const sageLines =
    sageLinesFromEvent && sageLinesFromEvent.length > 0 ? sageLinesFromEvent : split.sageLines;
  const shape = useMemo(() => detectShape(toolName, cleanOutput), [toolName, cleanOutput]);
  const { t } = useAppTranslation();
  const defaultCollapsed = renderMode === 'simple';

  const sageCount = sageLines.length > 0 ? sageLines.length - 1 : 0;

  const memoryBadge = sageCount > 0 && (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new CustomEvent('open:memory-panel'))}
      className="mt-1 inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-foreground hover:bg-primary/20 transition-colors"
      title={`${sageCount} SAGE ${sageCount === 1 ? 'memory' : 'memories'} injected — click to open Memory panel`}
      data-testid="sage-memory-badge"
    >
      <Brain className="size-2.5" />
      <span className="tabular-nums">{sageCount}</span>
      <span className="text-[9px] uppercase tracking-wide opacity-70">
        {sageCount === 1 ? 'memory' : 'memories'}
      </span>
    </button>
  );

  if (shape.kind === 'file-list' && shape.files) {
    return (
      <>
        <FileListResult
          files={shape.files}
          className={className}
          defaultCollapsed={defaultCollapsed}
        />
        {memoryBadge}
      </>
    );
  }
  if (shape.kind === 'grep-matches' && shape.matches) {
    return (
      <>
        <GrepMatchesResult
          matches={shape.matches}
          totalCount={shape.totalCount ?? shape.matches.length}
          className={className}
          defaultCollapsed={defaultCollapsed}
        />
        {memoryBadge}
      </>
    );
  }
  if (shape.kind === 'unified-diff' && shape.patchText) {
    return (
      <>
        <div className={className} data-tool-result-shape="unified-diff">
          <ToolDiffView
            diff={{
              mode: 'unified',
              patchText: shape.patchText,
              caption: shape.caption ?? toolName ?? 'diff',
            }}
          />
        </div>
        {memoryBadge}
      </>
    );
  }
  if (shape.kind === 'tree' && shape.treeEntries) {
    return (
      <>
        <TreeResult
          entries={shape.treeEntries}
          totalFiles={shape.totalFiles ?? 0}
          totalDirs={shape.totalDirs ?? 0}
          truncated={shape.truncated}
          className={className}
          defaultCollapsed={defaultCollapsed}
        />
        {memoryBadge}
      </>
    );
  }
  if (shape.kind === 'json') {
    return (
      <>
        <JsonResult
          value={shape.value}
          isError={isError}
          className={className}
          defaultCollapsed={defaultCollapsed}
        />
        {memoryBadge}
      </>
    );
  }
  if (shape.kind === 'numbered') {
    return (
      <>
        <NumberedCodeResult
          text={cleanOutput}
          isError={isError}
          className={className}
          defaultCollapsed={defaultCollapsed}
        />
        {memoryBadge}
      </>
    );
  }
  if (shape.kind === 'bash') {
    return (
      <>
        <div className={cn('rounded-md border bg-background/40 overflow-hidden', className)}>
          {shape.stdout && (
            <CollapsibleText
              text={shape.stdout}
              isError={isError}
              className="border-0 rounded-none bg-transparent"
              wrapClass="whitespace-pre-wrap break-all"
              showLineNumbers
              defaultCollapsed={defaultCollapsed}
              highlightDiagnostics
            />
          )}
          {(shape.exitCode !== undefined || shape.duration) && (
            <div
              className={cn(
                'flex items-center gap-2.5 text-[11px] px-2.5 py-1.5 border-t bg-muted/25 tabular-nums',
                shape.exitCode && shape.exitCode !== 0
                  ? 'text-destructive'
                  : 'text-muted-foreground',
              )}
            >
              {shape.exitCode !== undefined && (
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold',
                    shape.exitCode === 0
                      ? 'bg-success/10 text-success'
                      : 'bg-destructive/10 text-destructive',
                  )}
                >
                  {t('activity:toolResult.exitCode')} <span>{shape.exitCode}</span>
                </span>
              )}
              {shape.duration && <span className="font-mono text-[10px]">{shape.duration}</span>}
            </div>
          )}
        </div>
        {memoryBadge}
      </>
    );
  }
  return (
    <>
      <CollapsibleText
        text={cleanOutput}
        isError={isError}
        className={className}
        wrapClass="whitespace-pre-wrap break-all"
        showLineNumbers
        defaultCollapsed={defaultCollapsed}
      />
      {memoryBadge}
    </>
  );
});

interface Shape {
  kind:
    | 'numbered'
    | 'file-list'
    | 'grep-matches'
    | 'unified-diff'
    | 'tree'
    | 'json'
    | 'bash'
    | 'plain';
  value?: unknown | undefined;
  files?: string[] | undefined;
  matches?: GrepMatchItem[] | undefined;
  totalCount?: number | undefined;
  treeEntries?: TreeEntryItem[] | undefined;
  totalFiles?: number | undefined;
  totalDirs?: number | undefined;
  truncated?: boolean | undefined;
  patchText?: string | undefined;
  caption?: string | undefined;
  stdout?: string | undefined;
  exitCode?: number | undefined;
  duration?: string | undefined;
}

function detectStructuredJson(toolName: string | undefined, parsed: unknown): Shape | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  const key = (toolName ?? '').toLowerCase();

  // Directory tree JSON ({ total_files, total_dirs, entries })
  if (
    Array.isArray(obj['entries']) &&
    typeof obj['total_files'] === 'number' &&
    typeof obj['total_dirs'] === 'number'
  ) {
    const treeEntries: TreeEntryItem[] = [];
    for (const raw of obj['entries']) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      if (typeof r['path'] !== 'string' || !r['path']) continue;
      treeEntries.push({
        path: r['path'],
        kind: r['kind'] === 'dir' || r['kind'] === 'directory' ? 'dir' : 'file',
      });
    }
    return {
      kind: 'tree',
      treeEntries,
      totalFiles: obj['total_files'],
      totalDirs: obj['total_dirs'],
      truncated: obj['truncated'] === true,
    };
  }

  // Edit / write / patch result with embedded unified diff
  if (typeof obj['diff'] === 'string' && obj['diff'].includes('@@')) {
    const path = typeof obj['path'] === 'string' ? obj['path'] : undefined;
    return {
      kind: 'unified-diff',
      patchText: obj['diff'],
      caption: path ?? toolName ?? 'diff',
    };
  }

  // Grep / search matches list
  if (Array.isArray(obj['matches']) && obj['matches'].length > 0) {
    const matches: GrepMatchItem[] = [];
    for (const raw of obj['matches']) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      const file =
        typeof r['file'] === 'string' ? r['file'] : typeof r['path'] === 'string' ? r['path'] : '';
      const text =
        typeof r['text'] === 'string'
          ? r['text']
          : typeof r['content'] === 'string'
            ? r['content']
            : '';
      if (!file && !text) continue;
      matches.push({
        file: file || '(match)',
        line: typeof r['line'] === 'number' ? r['line'] : undefined,
        text,
      });
    }
    if (matches.length > 0) {
      return {
        kind: 'grep-matches',
        matches,
        totalCount: typeof obj['count'] === 'number' ? obj['count'] : matches.length,
      };
    }
  }

  // Glob / ls / replace file lists (when it's a clean string array of paths)
  if (
    Array.isArray(obj['files']) &&
    obj['files'].length > 0 &&
    obj['files'].every((f) => typeof f === 'string') &&
    !/^(patch|replace)$/.test(key)
  ) {
    return {
      kind: 'file-list',
      files: obj['files'] as string[],
    };
  }

  return null;
}

function detectShape(toolName: string | undefined, result: string): Shape {
  const trimmed = result.trim();
  // ---- Read tool: lines like "  42→ const foo = …" -------------
  if (/^\s*\d+→/m.test(result.slice(0, 200))) {
    return { kind: 'numbered' };
  }
  // ---- JSON (and structured shapes inside JSON) ---------------------
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed === 'object' && parsed !== null) {
        const structured = detectStructuredJson(toolName, parsed);
        if (structured) return structured;
        return { kind: 'json', value: parsed };
      }
    } catch {
      /* fall through */
    }
  }
  // ---- Plain-text grep lines ("path/to/file.ts:42: matched text") ---
  const isSearchTool = !!toolName && /^(grep|search|codebase_search|ripgrep|rg)/i.test(toolName);
  if (isSearchTool) {
    const rawLines = result
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim());
    if (rawLines.length > 0) {
      const parsedMatches: GrepMatchItem[] = [];
      for (const line of rawLines) {
        const m = /^([^:\s][^:]*):(\d+):(.*)$/.exec(line);
        if (m?.[1] && m[2]) {
          parsedMatches.push({
            file: m[1],
            line: Number.parseInt(m[2], 10),
            text: m[3] ?? '',
          });
        }
      }
      if (parsedMatches.length > 0 && parsedMatches.length >= Math.ceil(rawLines.length * 0.6)) {
        return {
          kind: 'grep-matches',
          matches: parsedMatches,
          totalCount: parsedMatches.length,
        };
      }
    }
  }
  // ---- Bash-ish -----------------------------------------------------
  const isBashTool = !!toolName && /^(bash|shell|exec|run)/i.test(toolName);
  const exitMatch = result.match(/(?:^|\n)\s*(?:\[?exit(?:\s*code)?\]?\s*[:=]?\s*)(\d+)\s*$/i);
  const durMatch = result.match(/(?:^|\s)(\d+\s*ms|\d+\.\d+s)\s*$/i);
  if (isBashTool || exitMatch) {
    let stdout = result;
    if (exitMatch) stdout = result.slice(0, exitMatch.index).trimEnd();
    return {
      kind: 'bash',
      stdout,
      exitCode: exitMatch ? Number(exitMatch[1]) : undefined,
      duration: durMatch?.[1],
    };
  }
  return { kind: 'plain' };
}

function JsonResult({
  value,
  isError,
  className,
  defaultCollapsed,
}: {
  value: unknown;
  isError?: boolean | undefined;
  className?: string | undefined;
  defaultCollapsed?: boolean | undefined;
}) {
  const { t } = useAppTranslation();
  const pretty = useMemo(() => {
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  }, [value]);
  const lineCount = pretty.split('\n').length;
  const [expanded, setExpanded] = useState(defaultCollapsed ? false : lineCount < 30);
  return (
    <div
      className={cn(
        'rounded-md border bg-background/40 overflow-hidden',
        isError && 'border-destructive/40',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 px-2.5 py-1 border-b bg-muted/25 text-[11px] text-muted-foreground">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex flex-1 items-center gap-1 text-left hover:text-foreground transition-colors"
        >
          {expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
          <span className="font-mono">
            {t('activity:toolResult.jsonLines', { count: lineCount })}
          </span>
        </button>
        <span className="flex items-center gap-2">
          <CopyButton
            text={pretty}
            label={t('common:action.copy')}
            className="text-[10px] text-muted-foreground/80 hover:text-foreground"
          />
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="hover:text-foreground transition-colors"
          >
            {expanded ? t('activity:toolResult.collapse') : t('activity:toolResult.expand')}
          </button>
        </span>
      </div>
      {expanded && (
        <pre
          className={cn(
            'text-xs font-mono whitespace-pre p-2 max-h-96 overflow-auto',
            isError ? 'text-destructive' : 'text-foreground',
          )}
        >
          {pretty}
        </pre>
      )}
    </div>
  );
}
