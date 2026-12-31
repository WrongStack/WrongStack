import type { ContextBreakdown } from '@wrongstack/core/agent';
import type React from 'react';
import { Box, Text } from '../ink.js';
import { theme } from '../theme.js';
import { fitPanelId } from './panel-chrome.js';
import type { ContextPanelData } from './context-panel-types.js';
import { SectionLabel } from './monitor-shell.js';
import { fmtRatioPct, renderMeter } from './status-bar-format.js';

export { hasCacheData, CacheSection, MemoryContextSection } from './context-panel-cache-memory.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Compact token formatter, e.g. 30_800 → "30.8k". */
function fmtTok(value: number): string {
  // Unit from the ROUNDED mantissa: 999_960 is "1.00m", not "1000.0k".
  const k = (value / 1_000).toFixed(1);
  if (value >= 1_000_000 || Number(k) >= 1_000) return `${(value / 1_000_000).toFixed(2)}m`;
  if (value >= 1_000) return `${k}k`;
  return String(Math.round(value));
}

/** Human labels for the system-prompt sub-sources reported by the breakdown. */
const SOURCE_LABEL: Record<string, string> = {
  identity: 'identity',
  'tool-usage': 'tool-usage',
  environment: 'environment',
  'user-instructions': '~/AGENTS.md',
  'project-instructions': 'AGENTS.md',
  skills: 'skills',
  mode: 'mode',
  plan: 'plan',
  'leader-after-task': 'leader',
  contributor: 'contributor',
  ledger: 'ledger',
  nextsteps: 'nextsteps',
  other: 'other',
};

const ZONES = [
  { from: 0, label: 'HEALTHY', color: theme.success, detail: 'Normal usage' },
  { from: 0.6, label: 'WARNING', color: theme.warn, detail: 'Review large inputs' },
  { from: 0.85, label: 'CRITICAL', color: theme.error, detail: 'Consider /compact' },
  { from: 0.95, label: 'DANGER', color: theme.error, detail: 'Window nearly full' },
];
function zoneFor(pct: number) {
  return ZONES.findLast((zone) => pct >= zone.from);
}

export function contextUsage(data: ContextPanelData) {
  const used = Number.isFinite(data.ctxTokens) ? data.ctxTokens : undefined;
  const max =
    data.ctxMaxTokens && data.ctxMaxTokens > 0 && Number.isFinite(data.ctxMaxTokens)
      ? data.ctxMaxTokens
      : undefined;
  const pct = Number.isFinite(data.ctxPct)
    ? data.ctxPct
    : used !== undefined && max
      ? used / max
      : undefined;
  return { used, max, pct, zone: pct === undefined ? undefined : zoneFor(pct) };
}
type Usage = ReturnType<typeof contextUsage>;

function categories(b: ContextBreakdown) {
  return [
    { label: 'System', tokens: b.system.total },
    { label: 'Tools', tokens: b.tools.total },
    { label: 'History', tokens: b.history.total },
    { label: 'Volatile', tokens: b.volatile.total },
  ].sort((a, b) => b.tokens - a.tokens);
}

export function OverviewSection({
  data,
  usage,
  width,
  rows,
}: {
  data: ContextPanelData;
  usage: Usage;
  width: number;
  rows: number;
}) {
  const { used, max, pct, zone } = usage;
  const b = data.breakdown;
  const largest = b && b.total > 0 ? categories(b)[0] : undefined;
  const wide = width >= 56 && rows >= 15;
  const count = (n: number) => n.toLocaleString('en-US');
  const showUnit =
    !max || used === undefined || count(used).length + count(max).length + 10 <= width;
  return (
    <Box flexDirection="column" marginTop={wide ? 1 : 0}>
      {wide ? <SectionLabel>PRESSURE · TOKEN METRICS</SectionLabel> : null}
      {used !== undefined ? (
        <Text>
          <Text bold color={theme.textPrimary}>
            {count(used)}
          </Text>
          <Text color={theme.textSecondary}>
            {max ? ' / ' + count(max) : ''}
            {showUnit ? ' tokens' : ''}
          </Text>
        </Text>
      ) : pct === undefined ? (
        <Text color={theme.textMuted}>Usage unavailable</Text>
      ) : (
        <Text>{fmtRatioPct(pct)} used</Text>
      )}
      {max && used !== undefined ? (
        <Text color={zone?.color ?? theme.textSecondary}>
          {pct !== undefined && width >= 48 ? renderMeter(pct, 24) + '  ' : ''}
          {count(Math.abs(max - used))}
          {used > max ? ' over limit' : ' free'}
        </Text>
      ) : null}
      {largest && b && largest.tokens > 0 ? (
        <Text color={theme.textSecondary}>
          Largest · {largest.label} {fmtTok(largest.tokens)}
          {width >= 32 ? ' (' + Math.round((100 * largest.tokens) / b.total) + '%)' : ''}
        </Text>
      ) : null}
      {wide ? (
        <Text color={theme.textMuted} wrap="truncate-end">
          {data.mode} · {data.leaderIterations} steps · {data.leaderToolCalls} calls ·{' '}
          {data.leaderStatus} · {data.uptime}
        </Text>
      ) : null}
    </Box>
  );
}

export function CompositionSection({
  agentOwned,
  breakdown,
  contentWidth,
}: {
  agentOwned?: boolean | undefined;
  breakdown: ContextBreakdown | undefined;
  contentWidth: number;
}): React.ReactElement {
  if (!breakdown || breakdown.total <= 0) {
    return (
      <Box flexDirection="column" marginTop={1}>
        <SectionLabel>CONTEXT COMPOSITION</SectionLabel>
        <Text color={theme.textMuted}>
          {agentOwned
            ? 'The agent manages its own system prompt and tools. Composition is unavailable.'
            : 'No request assembled yet — composition appears once the request begins assembling.'}
        </Text>
      </Box>
    );
  }

  const total = breakdown.total;
  const barLen = Math.min(24, Math.max(8, contentWidth - 34));

  // Top system sub-sources by token weight, for the System sub-line.
  const topSources = Object.entries(breakdown.system.bySource)
    .filter(([, tok]) => tok > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([src, tok]) => `${SOURCE_LABEL[src] ?? src} ${fmtTok(tok)}`)
    .join(' · ');

  // Top MCP servers, for the Tools sub-line.
  const topServers = Object.entries(breakdown.tools.mcpByServer)
    .filter(([, tok]) => tok > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([srv, tok]) => `${srv} ${fmtTok(tok)}`)
    .join(' · ');

  const details: Record<string, string> = {
    System: topSources || 'prompt sections',
    Tools: `builtin ${fmtTok(breakdown.tools.builtin)} · mcp ${fmtTok(breakdown.tools.mcp)}${
      topServers ? ` (${topServers})` : ''
    } · ${breakdown.tools.count} defs`,
    History: `text ${fmtTok(breakdown.history.text)} · inputs ${fmtTok(
      breakdown.history.toolInputs ?? 0,
    )} · results ${fmtTok(breakdown.history.toolResults)} · thinking ${fmtTok(
      breakdown.history.thinking ?? 0,
    )} · ${breakdown.history.messageCount} msgs`,
    Volatile: `ledger ${fmtTok(breakdown.volatile.ledger)} · next-steps ${fmtTok(
      breakdown.volatile.nextsteps,
    )}`,
  };
  const wide = contentWidth >= 52;
  return (
    <Box flexDirection="column" marginTop={wide ? 1 : 0}>
      {wide ? <SectionLabel>CONTEXT COMPOSITION</SectionLabel> : null}
      <Text color={theme.textMuted}>
        {wide
          ? 'Estimated breakdown of ' + total.toLocaleString('en-US') + ' tokens'
          : 'Est. ' + fmtTok(total)}
        {breakdown.effectiveMaxContext > 0 ? ' of ' + fmtTok(breakdown.effectiveMaxContext) : ''}
      </Text>
      {categories(breakdown).map((row) => {
        const frac = row.tokens / total;
        return (
          <Box key={row.label} flexDirection="column">
            <Text>
              <Text color={theme.textSecondary}>{row.label.padEnd(10)}</Text>
              {wide ? <Text color={theme.textMuted}>{renderMeter(frac, barLen)}</Text> : null}
              <Text color={theme.textPrimary}>
                {fmtTok(row.tokens).padStart(8)}
                {fmtRatioPct(frac).padStart(7)}
              </Text>
            </Text>
            {wide && row.tokens > 0 ? (
              <Text color={theme.textMuted}> {details[row.label]}</Text>
            ) : null}
          </Box>
        );
      })}
      {breakdown.warnings.length > 0 ? (
        <Text color={theme.warn}>{breakdown.warnings.join(' · ')}</Text>
      ) : null}
    </Box>
  );
}

export function ThresholdSection({ usage, contentWidth }: { usage: Usage; contentWidth: number }) {
  return (
    <Box flexDirection="column">
      <SectionLabel>THRESHOLD MAP</SectionLabel>
      {ZONES.map((z) => {
        const range = 'from ' + Math.round(z.from * 100) + '%';
        const current = z === usage.zone;
        return (
          <Text key={z.label} bold={current} color={current ? z.color : theme.textSecondary}>
            {current ? '> ' : '  '}
            {range.padEnd(10)}
            {z.label.padEnd(10)}
            {contentWidth >= 44 ? z.detail : ''}
          </Text>
        );
      })}
    </Box>
  );
}

export function AgentFootprintSection({
  data,
  contentWidth,
}: {
  data: ContextPanelData;
  contentWidth: number;
}) {
  const agents = [
    { name: 'LEADER', status: data.leaderStatus, ctxPct: contextUsage(data).pct },
    ...data.fleetEntries,
  ]
    .filter((a) => Number.isFinite(a.ctxPct))
    .sort((a, b) => (b.ctxPct ?? 0) - (a.ctxPct ?? 0));
  const width = Math.max(6, Math.min(32, contentWidth - 18));
  return (
    <Box flexDirection="column">
      <SectionLabel>PER-AGENT FOOTPRINT</SectionLabel>
      {!agents.length ? <Text color={theme.textMuted}>No agent context data yet.</Text> : null}
      {agents.map((a, i) => {
        const pct = a.ctxPct!;
        return (
          <Box key={a.name + i}>
            <Box width={width}>
              <Text>{fitPanelId(a.name, width)}</Text>
            </Box>
            <Text color={zoneFor(pct)?.color}>{fmtRatioPct(pct).padStart(6)} </Text>
            <Text wrap="truncate-end" color={theme.textMuted}>
              {a.status}
            </Text>
          </Box>
        );
      })}
    </Box>
  );
}
