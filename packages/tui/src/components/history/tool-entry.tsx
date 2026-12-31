import { toolDisplayName, toolFlowMetricsLabel } from '@wrongstack/tools/tool-summary';
import type React from 'react';
import { useMemo } from 'react';
import { extractToolImageArtifactPath } from '../../graphics/image-preview-cache.js';
import { langFromPath } from '../../highlight.js';
import { Box, Text } from '../../ink.js';
import { displayWidth, sanitizeTerminalText } from '../../terminal-width.js';
import { theme } from '../../theme.js';
import { getToolVisual } from '../../tool-glyph.js';
import type { ToolResultViewMode } from '../../tool-result-view-mode.js';
import {
  DiffBlock,
  DiffFileBlock,
  extractDiffPreview,
  extractMultiFileDiffs,
  formatDiffStats,
  formatMultiDiffSummary,
  summarizeMultiFileDiffs,
} from './code-block.js';
import { SageMemoryBlock } from './sage-memory-block.js';
import { pathTools, searchPattern } from './tool-arg-format.js';
import { isVerifier } from './tool-visual-verifier.js';
import { ToolCard } from './tool-card.js';
import { compactReadResult } from './visual-tool-output.js';
import { ToolImagePreview } from './tool-image-preview.js';
import type { HistoryEntry } from './types.js';
import {
  fmtBytes,
  fmtTok,
  formatToolArgs,
  formatToolOutputSage,
  formatToolVisualOutput,
  stringOf,
  ToolOutputLines,
  tryParseJson,
} from './utils.js';

export function ToolEntry({
  entry,
  termWidth,
  multiDiffSummaryThreshold,
  showSageMemoryInject,
  viewMode,
}: {
  entry: Extract<HistoryEntry, { kind: 'tool' }>;
  termWidth: number;
  multiDiffSummaryThreshold?: number | undefined;
  showSageMemoryInject?: boolean | undefined;
  viewMode?: ToolResultViewMode | undefined;
}): React.ReactElement {
  // `/tool <name> result simple` hides this tool's body; the full view, chosen
  // for one card or for all, still shows it.
  const simple = entry.resultRenderMode === 'simple' && viewMode !== 'full';
  const effectiveViewMode = viewMode ?? 'normal';
  const minimal = effectiveViewMode === 'minimal';
  const full = effectiveViewMode === 'full';
  const expandedBody = !minimal && !simple;
  const { glyph, color } = getToolVisual(entry.name);
  // Memoize all expensive tool-output formatting on the entry's
  // immutable properties. Without this, the formatToolOutput /
  // extractDiffPreview / extractMultiFileDiffs / formatToolVisualOutput
  // calls re-parse the entire output on every terminal resize,
  // even though the entry data never changes.
  const {
    argSummary,
    outputForFormatting,
    outLines,
    sageLines,
    visualLines,
    diff,
    multiDiffs,
    sizeChip,
    mutation,
    fullOutputLines,
    fullOutputTruncated,
  } = useMemo(() => {
    const argSummary = formatToolArgs(entry.name, entry.input);
    const {
      cleanOutput: outputForFormatting,
      outLines,
      sageLines,
    } = formatToolOutputSage(
      entry.name,
      entry.output,
      entry.ok,
      entry.outputBytes,
      entry.outputLines,
      entry.sageLines,
    );
    const visualLines = formatToolVisualOutput(
      entry.name,
      outputForFormatting,
      entry.ok,
      entry.input,
    );
    const { cleanOutput: canonicalOutput } = formatToolOutputSage(
      entry.name,
      entry.copyOutput ?? entry.output,
      entry.ok,
      entry.outputBytes,
      entry.outputLines,
      entry.sageLines,
    );
    const fullSource = canonicalOutput.slice(0, 16 * 1024);
    const allFullLines = fullSource.split(/\r?\n/u);
    const fullOutputLines = allFullLines.slice(0, 40);
    const fullOutputTruncated =
      canonicalOutput.length > fullSource.length || allFullLines.length > fullOutputLines.length;
    // MCP-style aliases share the edit/write result shapes; canonicalize
    // before extraction so they get diff previews (the mutation guard
    // below already recognizes the alias names).
    const diffSource =
      entry.name === 'replace_file_content'
        ? 'edit'
        : entry.name === 'write_to_file'
          ? 'write'
          : entry.name;
    const diff = entry.ok
      ? extractDiffPreview(diffSource, outputForFormatting, entry.input)
      : undefined;
    const multiDiffs =
      entry.ok &&
      !diff &&
      (entry.name === 'replace' || entry.name === 'diff' || entry.name === 'patch')
        ? extractMultiFileDiffs(entry.name, outputForFormatting, entry.input)
        : undefined;
    const sizeChip = (() => {
      if (!entry.ok) return '';
      const parts: string[] = [];
      if (entry.outputLines !== undefined && entry.outputLines > 0) {
        parts.push(`${entry.outputLines} L`);
      }
      if (entry.outputBytes && entry.outputBytes > 0) {
        parts.push(fmtBytes(entry.outputBytes));
      }
      if (entry.outputTokens && entry.outputTokens > 0) {
        parts.push(`≈${fmtTok(entry.outputTokens)} tok`);
      }
      return parts.join(' · ');
    })();
    // Claude-Code-style header info for file-mutating tools whose diff
    // is renderable: `● Update(path)` / `● Write(path)` + a
    // `⎿  Added N lines, removed M lines` stats line. Only successful
    // calls with a recovered diff take this shape — failures and
    // diff-less results keep the generic glyph header below.
    const mutation = (() => {
      const name = entry.name;
      if (
        name !== 'edit' &&
        name !== 'replace_file_content' &&
        name !== 'write' &&
        name !== 'write_to_file' &&
        name !== 'patch' &&
        name !== 'replace' &&
        name !== 'diff'
      ) {
        return undefined;
      }
      if (!entry.ok || (!diff && !multiDiffs)) return undefined;
      const inputObj =
        entry.input && typeof entry.input === 'object'
          ? (entry.input as Record<string, unknown>)
          : undefined;
      const outJson = tryParseJson(outputForFormatting.trim());
      const outObj =
        outJson && typeof outJson === 'object' ? (outJson as Record<string, unknown>) : undefined;
      // `created` lives in the JSON output shape; the serialized-text
      // shape carries it as a `created=true` field on the header line.
      const created =
        (name === 'write' || name === 'write_to_file') &&
        (outObj?.['created'] === true || /^[^\n]*\bcreated=true\b/.test(outputForFormatting));
      const verb = name === 'diff' ? 'Diff' : created ? 'Write' : 'Update';
      const outFiles = Array.isArray(outObj?.['files'])
        ? (outObj?.['files'] as unknown[])
        : undefined;
      const firstOutFile = outFiles && outFiles.length > 0 ? stringOf(outFiles[0]) : undefined;
      const path =
        stringOf(inputObj?.['path']) ??
        stringOf(inputObj?.['TargetFile']) ??
        stringOf(inputObj?.['file']) ??
        stringOf(inputObj?.['files']) ??
        stringOf(inputObj?.['a']) ??
        stringOf(outObj?.['path']) ??
        firstOutFile;
      const agg = multiDiffs ? summarizeMultiFileDiffs(multiDiffs) : undefined;
      const target = multiDiffs
        ? agg?.fileCount === 1
          ? multiDiffs[0]!.path
          : `${agg?.fileCount ?? multiDiffs.length} files`
        : (path ?? 'changes');
      return {
        verb,
        target,
        added: agg ? agg.added : (diff?.added ?? 0),
        removed: agg ? agg.removed : (diff?.removed ?? 0),
        lang: langFromPath(
          multiDiffs && multiDiffs.length > 1 ? '' : (multiDiffs?.[0]?.path ?? path ?? ''),
        ),
      };
    })();
    return {
      argSummary,
      outputForFormatting,
      outLines,
      sageLines,
      visualLines,
      diff,
      multiDiffs,
      sizeChip,
      mutation,
      fullOutputLines,
      fullOutputTruncated,
    };
  }, [
    entry.name,
    entry.output,
    entry.sageLines,
    entry.input,
    entry.ok,
    entry.outputBytes,
    entry.outputLines,
    entry.outputTokens,
    entry.copyOutput,
  ]);

  if (mutation) {
    const statsText = formatDiffStats(mutation.added, mutation.removed) ?? 'No line changes';
    const compactStats = [
      mutation.added ? '+' + mutation.added : '',
      mutation.removed ? '-' + mutation.removed : '',
    ]
      .filter(Boolean)
      .join(' ');
    const toolContentWidth = Math.max(1, termWidth - 2);
    return (
      <Box flexDirection="column">
        <ToolCard
          glyph={glyph}
          color={color}
          title={mutation.verb}
          detail={mutation.target}
          pathStyle="mutation"
          meta={`${entry.durationMs}ms`}
          ok={entry.ok}
          termWidth={termWidth}
          hasBody={!minimal}
          viewMode={viewMode}
        >
          {!minimal ? (
            <Text>
              <Text dimColor>{'⎿  '}</Text>
              <Text dimColor>
                {compactStats && displayWidth(statsText) + 3 > toolContentWidth
                  ? compactStats
                  : statsText}
              </Text>
            </Text>
          ) : null}
          {expandedBody && entry.ok ? (
            <ToolImagePreview
              toolName={entry.name}
              output={outputForFormatting}
              input={entry.input}
              termWidth={termWidth}
              useTruecolor={theme.supportsBackground}
            />
          ) : null}
          {expandedBody && multiDiffs ? (
            <Box flexDirection="column">
              {(() => {
                const summaryLine = formatMultiDiffSummary(
                  summarizeMultiFileDiffs(multiDiffs),
                  multiDiffSummaryThreshold ?? -1,
                );
                return summaryLine ? <Text dimColor italic>{`  ${summaryLine}`}</Text> : null;
              })()}
              {multiDiffs.map((item) => (
                <DiffFileBlock
                  key={item.path}
                  path={item.path}
                  preview={item.preview}
                  useColor={theme.supportsBackground}
                  contentWidth={toolContentWidth}
                />
              ))}
            </Box>
          ) : expandedBody && diff ? (
            <DiffBlock
              rows={diff.rows}
              hidden={diff.hidden}
              added={diff.added}
              removed={diff.removed}
              hiddenAdded={diff.hiddenAdded}
              hiddenRemoved={diff.hiddenRemoved}
              useColor={theme.supportsBackground}
              lang={mutation.lang}
              showStats={false}
              contentWidth={toolContentWidth}
            />
          ) : null}
        </ToolCard>
        {!minimal && showSageMemoryInject !== false ? (
          <SageMemoryBlock sageLines={sageLines} toolName={entry.name} stats={entry.sageStats} />
        ) : null}
      </Box>
    );
  }
  const toolContentWidth = Math.max(1, termWidth - 2);
  const hasImageArtifact = Boolean(
    expandedBody &&
      entry.ok &&
      extractToolImageArtifactPath(entry.name, outputForFormatting, entry.input),
  );
  const verifier = isVerifier(entry.name) ? visualLines?.[0] : undefined;
  const batch = entry.name === 'batch_tool_use' ? visualLines?.[0] : undefined;
  const batchTitle = batch && termWidth < 52 ? 'batch' : toolDisplayName(entry.name, entry.input);
  const batchMode =
    entry.input && typeof entry.input === 'object' && 'parallel' in entry.input
      ? entry.input.parallel === false
        ? 'sequential'
        : 'parallel'
      : undefined;
  const batchDetail =
    batch && minimal
      ? batch.compactText
      : batch && !full
        ? termWidth < 40
          ? ''
          : batchMode
        : argSummary;
  const readSummary =
    effectiveViewMode === 'normal' &&
    entry.ok &&
    (entry.name === 'read' || entry.name === 'view_file')
      ? compactReadResult(visualLines?.[0]?.text)
      : undefined;
  // Leave room for controls, the title and a recognizable path on small screens.
  const inlineRead =
    readSummary &&
    termWidth >= Math.max(40 + displayWidth(readSummary), 24 + 2 * displayWidth(readSummary)) &&
    !hasImageArtifact
      ? readSummary
      : undefined;
  const hasToolBody = Boolean(
    !inlineRead &&
      !minimal &&
      (hasImageArtifact ||
        (full
          ? fullOutputLines.length > 0 || diff || multiDiffs
          : (visualLines && visualLines.length > 0) || (expandedBody && outLines.length > 0))),
  );
  return (
    <Box flexDirection="column">
      <ToolCard
        glyph={glyph}
        color={color}
        title={batchTitle}
        detail={minimal && verifier ? verifier.compactText : batchDetail || undefined}
        pathStyle={pathTools.has(entry.name) ? 'argument' : undefined}
        meta={
          (batch || verifier) && minimal
            ? undefined
            : (inlineRead ??
              [`${entry.durationMs}ms`, full && sizeChip].filter(Boolean).join(' · '))
        }
        ok={entry.ok && batch?.kind !== 'error' && verifier?.kind !== 'error'}
        warning={verifier?.kind === 'warn'}
        termWidth={termWidth}
        hasBody={hasToolBody}
        viewMode={viewMode}
      >
        {full ? (
          <>
            {fullOutputLines.map((line, i) => (
              <Text key={i}>
                <Text color={color} dimColor>
                  {'  '}
                </Text>
                <Text dimColor={entry.ok}>{sanitizeTerminalText(line)}</Text>
              </Text>
            ))}
            {fullOutputTruncated ? (
              <Text color={theme.warn}> … full view limited to 40 lines / 16 KiB</Text>
            ) : null}
          </>
        ) : minimal ? null : readSummary && !inlineRead ? (
          <Text dimColor>{readSummary}</Text>
        ) : (
          <ToolOutputLines
            headerShowsStatus={Boolean(verifier)}
            searchTerm={searchPattern(entry.input)}
            contentWidth={toolContentWidth}
            lines={
              visualLines ??
              outLines.map((text) => ({
                kind: !entry.ok || text.startsWith('!') ? 'error' : 'stdout',
                text,
              }))
            }
          />
        )}
        {expandedBody && entry.ok ? (
          <ToolImagePreview
            toolName={entry.name}
            output={outputForFormatting}
            input={entry.input}
            termWidth={termWidth}
            useTruecolor={theme.supportsBackground}
          />
        ) : null}
        {expandedBody && multiDiffs ? (
          <Box flexDirection="column">
            {(() => {
              const summaryLine = formatMultiDiffSummary(
                summarizeMultiFileDiffs(multiDiffs),
                multiDiffSummaryThreshold ?? -1,
              );
              return summaryLine ? (
                <Text dimColor italic>
                  {summaryLine}
                </Text>
              ) : null;
            })()}
            {multiDiffs.map((item) => (
              <DiffFileBlock
                key={item.path}
                path={item.path}
                preview={item.preview}
                useColor={theme.supportsBackground}
                contentWidth={toolContentWidth}
              />
            ))}
          </Box>
        ) : expandedBody && diff ? (
          <DiffBlock
            rows={diff.rows}
            hidden={diff.hidden}
            added={diff.added}
            removed={diff.removed}
            hiddenAdded={diff.hiddenAdded}
            hiddenRemoved={diff.hiddenRemoved}
            useColor={theme.supportsBackground}
            contentWidth={toolContentWidth}
          />
        ) : null}
      </ToolCard>
      {toolFlowMetricsLabel(entry.output) && (
        <Text dimColor>{toolFlowMetricsLabel(entry.output)}</Text>
      )}
      {!minimal && showSageMemoryInject !== false ? (
        <SageMemoryBlock sageLines={sageLines} toolName={entry.name} stats={entry.sageStats} />
      ) : null}
    </Box>
  );
}
