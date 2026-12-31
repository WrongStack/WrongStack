import type React from 'react';
import { useState } from 'react';
import { Box, Text } from '../ink.js';
import { displayWidth } from '../terminal-width.js';
import { theme } from '../theme.js';
import { glyphs } from '../ui-glyphs.js';
import { ResidencySection } from './context-panel-residency.js';
import { fitPanelId, PanelHint } from './panel-chrome.js';
import {
  AgentFootprintSection,
  CacheSection,
  CompositionSection,
  MemoryContextSection,
  OverviewSection,
  ThresholdSection,
  contextUsage,
  hasCacheData,
} from './context-panel-sections.js';
import type { ContextPanelData } from './context-panel-types.js';
import {
  EmptyPanelState,
  KeyCap,
  MonitorShell,
  usePanelInput as useInput,
  useMonitorSize,
  usePanelShortcutsEnabled,
} from './monitor-shell.js';

interface ContextPanelProps {
  data: ContextPanelData;
  onClose: () => void;
}

type TabId = 'overview' | 'composition' | 'thresholds' | 'agents' | 'memory' | 'residency';

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'composition', label: 'Composition' },
  { id: 'thresholds', label: 'Thresholds' },
  { id: 'agents', label: 'Agents' },
  { id: 'memory', label: 'Memory' },
  { id: 'residency', label: 'Residency' },
];

// ── Tab bar ───────────────────────────────────────────────────────────────────

function TabBar({ active, width, short }: { active: TabId; width: number; short: boolean }) {
  const numbered = TABS.map((tab, i) => i + 1 + ' ' + tab.label);
  const labels =
    displayWidth(numbered.join(' ')) <= width ? numbered : TABS.map((tab) => tab.label);
  if (displayWidth(labels.join(' ')) > width && (short || width < 31)) {
    const i = TABS.findIndex((t) => t.id === active);
    return (
      <Text bold color={theme.accent} wrap="truncate-end">
        {i + 1}/{TABS.length} {labels[i]}
      </Text>
    );
  }
  return (
    <Box flexWrap="wrap" width={width} flexShrink={0} columnGap={1}>
      {TABS.map((tab, i) => (
        <Text
          key={tab.id}
          bold={tab.id === active}
          underline={tab.id === active}
          color={tab.id === active ? theme.accent : theme.textMuted}
        >
          {labels[i]}
        </Text>
      ))}
    </Box>
  );
}
// ── Main component ────────────────────────────────────────────────────────────

export function ContextPanel({ data, onClose }: ContextPanelProps): React.ReactElement {
  const size = useMonitorSize();
  const contentWidth = size.contentWidth;
  const [tab, setTab] = useState<TabId>('overview');

  const shortcutsEnabled = usePanelShortcutsEnabled();
  useInput((input, key) => {
    if (key.meta || (key.ctrl && !/^[1-6]$/.test(input))) return;
    // Esc is owned by the central ESC_CLOSE_PANELS table (esc-close-panels.ts);
    // handling it here too would double-fire the toggle and re-open the panel.
    // With a draft in the composer, every key here (letters, digits, Tab,
    // ←/→) collides with composer editing — the panel goes display-only.
    if (!shortcutsEnabled) return;
    if (input === 'q') {
      onClose();
      return;
    }
    const idx = TABS.findIndex((t) => t.id === tab);
    if (key.rightArrow || key.tab) {
      const next = TABS[(idx + 1) % TABS.length];
      if (next) setTab(next.id);
      return;
    }
    if (key.leftArrow) {
      const prev = TABS[(idx - 1 + TABS.length) % TABS.length];
      if (prev) setTab(prev.id);
      return;
    }
    // Direct 1-{TABS.length} jump. Non-digit input is safely ignored
    // (parseInt returns NaN), and digits > TABS.length have no match.
    const n = Number.parseInt(input, 10);
    const direct = TABS[n - 1];
    if (!Number.isNaN(n) && direct) {
      setTab(direct.id);
    }
  });

  const usage = contextUsage(data);
  const isEmpty =
    !data.breakdown &&
    !data.residency &&
    !data.retention &&
    !data.fleetEntries.length &&
    !hasCacheData(data) &&
    data.ctxPct == null &&
    data.ctxTokens == null &&
    Object.keys(data.memoryContext.memories).length === 0 &&
    data.memoryContext.transitions.length === 0 &&
    data.memoryContext.latest === undefined;

  if (isEmpty) {
    return (
      <MonitorShell
        accent={theme.monitor.fleet}
        icon={glyphs.context}
        title="CONTEXT"
        kicker="context window"
        maxHeight={Math.max(8, size.rows - 1)}
        right={
          <Text color={theme.textMuted}>
            {glyphs.clock} {data.uptime}
          </Text>
        }
        footer={<KeyCap keyName="Esc" label="close" color={theme.monitor.fleet} />}
      >
        <EmptyPanelState
          icon={glyphs.context}
          title="No context data yet"
          detail="Context metrics appear once the agent starts processing a request."
          accent={theme.textMuted}
        />
      </MonitorShell>
    );
  }

  const { pct, zone } = usage;
  const accent = zone?.color ?? theme.monitor.fleet;
  const short = size.rows < 11;
  const title = contentWidth < 34 ? 'CONTEXT' : 'CONTEXT WINDOW';
  const identity = [data.model, data.provider].filter(Boolean).join(' · ');
  return (
    <MonitorShell
      key={tab}
      accent={accent}
      icon={glyphs.context}
      title={title}
      kicker={fitPanelId(identity, Math.max(10, contentWidth - 37))}
      maxHeight={Math.max(8, size.rows - 1)}
      right={
        zone && pct !== undefined ? (
          <Text bold color={accent} wrap="truncate-end">
            {Math.round(pct * 100)}% {zone.label}
          </Text>
        ) : null
      }
      footer={
        <PanelHint width={contentWidth}>
          {shortcutsEnabled
            ? contentWidth >= 32
              ? 'Tab next · 1-6 tabs · Esc close'
              : '1-6 tabs · Esc close'
            : 'Esc close'}
        </PanelHint>
      }
    >
      <Box flexDirection="column">
        <TabBar active={tab} width={contentWidth} short={short} />
        {tab === 'overview' ? (
          <>
            <OverviewSection data={data} usage={usage} width={contentWidth} rows={size.rows} />
            <CacheSection data={data} />
          </>
        ) : null}
        {tab === 'composition' ? (
          <CompositionSection
            agentOwned={data.agentOwned}
            breakdown={data.breakdown}
            contentWidth={contentWidth}
          />
        ) : null}
        {tab === 'thresholds' ? (
          <ThresholdSection usage={usage} contentWidth={contentWidth} />
        ) : null}
        {tab === 'agents' ? (
          <AgentFootprintSection data={data} contentWidth={contentWidth} />
        ) : null}
        {tab === 'memory' ? <MemoryContextSection data={data} /> : null}
        {tab === 'residency' ? (
          <ResidencySection
            residency={data.residency}
            retention={data.retention}
            contentWidth={contentWidth}
          />
        ) : null}
      </Box>
    </MonitorShell>
  );
}
export type { ContextPanelData } from './context-panel-types.js';
