import {
  formatWorktreeDuration,
  projectWorktreeTimeline,
  shortWorktreeBranch,
  type WorktreeLane,
  type WorktreeLaneOutcome,
  type WorktreeLanePhase,
  type WorktreeTimelineEvent,
  worktreeTimelineTicks,
} from '@wrongstack/contracts/types/worktree-timeline';
import type React from 'react';
import { useMemo, useState } from 'react';
import { displayWidth, padDisplayEnd, truncateDisplayStart } from '../terminal-width.js';
import { fitPanelId, panelFocus, PanelHint } from './panel-chrome.js';
import { Box, Text } from '../ink.js';
import { theme } from '../theme.js';
import {
  EmptyPanelState,
  MonitorShell,
  panelWindow,
  truncatePanelText,
  usePanelInput as useInput,
  useMonitorSize,
  usePanelShortcutsEnabled,
} from './monitor-shell.js';
import {
  WORKTREE_PHASE_CHAR,
  worktreeAxisLine,
  worktreeBarRuns,
  worktreeBaseRuns,
} from './worktree-timeline-bars.js';

const OUTCOME: Record<WorktreeLaneOutcome, { icon: string; color: () => string; label: string }> = {
  live: { icon: '●', color: () => theme.warn, label: 'running' },
  merged: { icon: '✓', color: () => theme.success, label: 'merged' },
  conflict: { icon: '⚠', color: () => theme.warn, label: 'conflict' },
  failed: { icon: '✗', color: () => theme.error, label: 'failed' },
  kept: { icon: '‖', color: () => theme.textMuted, label: 'kept' },
  discarded: { icon: '–', color: () => theme.textMuted, label: 'discarded' },
};

const PHASE_COLOR: Record<WorktreeLanePhase, () => string> = {
  working: () => theme.warn,
  queued: () => theme.accent,
  merging: () => theme.monitor.worktree,
  kept: () => theme.textMuted,
};

const PHASE_LABEL: Record<WorktreeLanePhase, string> = {
  working: 'working',
  queued: 'waiting to merge',
  merging: 'merging',
  kept: 'kept',
};

const STAGE_LABEL = {
  allocate: 'checkout creation failed',
  commit: 'commit refused',
  merge: 'merge failed',
} as const;

export function isWorktreeMonitorCloseKey(
  input: string,
  key: { escape?: boolean | undefined; ctrl?: boolean | undefined },
): boolean {
  return key.escape === true || (key.ctrl === true && input === 'w');
}

function clock(at: number, seconds: boolean): string {
  const d = new Date(at);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return seconds ? `${hm}:${String(d.getSeconds()).padStart(2, '0')}` : hm;
}

function laneDuration(lane: WorktreeLane, end: number): number {
  return (lane.end ?? end) - lane.start;
}

/**
 * Full-screen Worktree monitor overlay (F4 / Ctrl+T). Every managed git
 * worktree as a lane on one time axis — working ▓, waiting to merge ▒,
 * merging █, kept for review ░ — under the base branch with a ● per squash
 * commit. ↑↓ selects a lane; its error, conflicts and phase times show below.
 * Same projection as the WebUI timeline and HQ (core `worktree-timeline`).
 */
export function WorktreeMonitor({
  events,
  nowTick,
  onClose,
}: {
  events: readonly WorktreeTimelineEvent[];
  nowTick: number;
  onClose: () => void;
}): React.ReactElement {
  const size = useMonitorSize();
  const timeline = useMemo(
    () => projectWorktreeTimeline(events, { now: nowTick }),
    [events, nowTick],
  );
  const lanes = timeline.lanes;
  // Start on the newest lane; arrows walk back through history.
  const [selectedId, setSelectedId] = useState<string>();
  const newest = Math.max(0, lanes.length - 1);
  const position = (id?: string) => {
    const index = lanes.findIndex((lane) => lane.handleId === id);
    return index < 0 ? newest : index;
  };
  const selected = position(selectedId);
  const shortcutsEnabled = usePanelShortcutsEnabled();
  useInput((input, key) => {
    // Ctrl+W is delete-word-back in the composer; only Esc closes while a
    // draft is being typed.
    if (key.escape === true || (shortcutsEnabled && isWorktreeMonitorCloseKey(input, key)))
      onClose();
    else if (key.upArrow || key.downArrow) {
      setSelectedId(
        (id) =>
          lanes[Math.min(newest, Math.max(0, position(id) + (key.upArrow ? -1 : 1)))]?.handleId,
      );
    }
  });

  const width = size.contentWidth;
  const rows = Math.max(1, size.rows - 4 - Number(size.rows >= 18));
  const graph = width >= 60 && rows >= 8;
  const compact = width < 88;
  const labelWidth = compact ? 17 : 26;
  const statsWidth = compact ? 9 : 18;
  const barWidth = Math.max(1, width - labelWidth - statsWidth - 5);
  const current = lanes[selected];
  const counts = timeline.counts;
  const issues = counts.conflict + counts.failed;
  const withSeconds = timeline.end - timeline.start < 600000;
  const ticks = graph
    ? worktreeTimelineTicks(timeline.start, timeline.end, Math.max(2, Math.floor(barWidth / 12)))
    : [];
  const legend = graph && rows >= 10;
  const showBase = graph || rows >= 6;
  const details = current
    ? laneDetails(current, Math.max(timeline.end, nowTick), width, graph).slice(
        0,
        Math.max(0, rows - 1 - Number(showBase) - Number(graph) - Number(legend)),
      )
    : [];
  const space = Math.max(
    1,
    rows - details.length - Number(showBase) - Number(graph) - Number(legend),
  );
  const limit = space > 1 && lanes.length > space ? space - 1 : space;
  const window = panelWindow(lanes.length, selected, limit);
  const visible = lanes.slice(window.start, window.end);
  const summary = [
    counts.live + ' live',
    issues && issues + (issues === 1 ? ' issue' : ' issues'),
    counts.merged && counts.merged + ' merged',
  ]
    .filter(Boolean)
    .join(' · ');
  const controls = [
    lanes.length > 1 && '↑↓ inspect',
    'F4/Esc close',
    !compact &&
      timeline.avgQueueMs !== undefined &&
      'avg wait ' + formatWorktreeDuration(timeline.avgQueueMs),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <MonitorShell
      accent={theme.monitor.worktree}
      icon="⑂"
      title="WORKTREES"
      right={
        lanes.length ? (
          <Text color={issues ? theme.warn : theme.textSecondary} wrap="truncate-end">
            {displayWidth(summary) <= width - 14 ? summary : selected + 1 + '/' + lanes.length}
          </Text>
        ) : null
      }
      footer={<PanelHint width={width}>{controls}</PanelHint>}
    >
      {!lanes.length ? (
        <EmptyPanelState
          icon="◇"
          title="No isolated worktrees"
          detail="Isolated changes will appear here."
          accent={theme.monitor.worktree}
        />
      ) : (
        <Box flexDirection="column">
          {showBase ? (
            <Text color={theme.textMuted} wrap="truncate-end">
              {graph
                ? padDisplayEnd(
                    'BASE ' + fitPanelId(timeline.baseBranch ?? 'HEAD', labelWidth - 5),
                    labelWidth + 4,
                  )
                : 'BASE ' + fitPanelId(timeline.baseBranch ?? 'HEAD', width - 5)}
              {graph
                ? worktreeBaseRuns(timeline, barWidth).map((run, i) => (
                    <Text key={i} color={run.commit ? theme.success : theme.borderSubtle}>
                      {run.text}
                    </Text>
                  ))
                : null}
            </Text>
          ) : null}
          {visible.map((lane, i) => {
            const focused = window.start + i === selected;
            const meta = OUTCOME[lane.outcome];
            const branch = shortWorktreeBranch(lane.branch);
            const duration = formatWorktreeDuration(laneDuration(lane, timeline.end));
            const stats = lane.commits.length
              ? '+' + lane.insertions + ' -' + lane.deletions + (compact ? '' : ' ' + duration)
              : duration;
            const phase = lane.outcome === 'live' ? lane.segments.at(-1)?.phase : undefined;
            const status = phase ? (width < 28 ? phase : PHASE_LABEL[phase]) : meta.label;
            const tail = (width >= 40 ? '  ' + duration : '') + '  ' + status;
            const nameWidth = graph ? labelWidth : Math.max(1, width - displayWidth(tail) - 2);
            return (
              <Text key={lane.handleId} wrap="truncate-end" {...panelFocus(focused)}>
                <Text bold={focused} color={focused ? theme.accent : theme.textSecondary}>
                  {focused ? '› ' : '  '}
                </Text>
                {graph ? <Text color={meta.color()}>{meta.icon + ' '}</Text> : null}
                <Text bold={focused}>
                  {padDisplayEnd(fitPanelId(branch, nameWidth), nameWidth)}
                </Text>
                {graph ? (
                  <>
                    {worktreeBarRuns(lane, timeline.start, timeline.end, barWidth).map(
                      (run, index) => (
                        <Text key={index} color={run.phase ? PHASE_COLOR[run.phase]() : undefined}>
                          {run.text}
                        </Text>
                      ),
                    )}
                    <Text color={theme.textMuted}>
                      {' ' + truncatePanelText(stats, statsWidth).padStart(statsWidth)}
                    </Text>
                  </>
                ) : (
                  <Text color={meta.color()}>{tail}</Text>
                )}
              </Text>
            );
          })}
          {graph ? (
            <Text color={theme.textMuted} wrap="truncate-end">
              {' '.repeat(labelWidth + 4) +
                worktreeAxisLine(ticks, timeline.start, timeline.end, barWidth, (at) =>
                  clock(at, withSeconds),
                )}
            </Text>
          ) : null}
          {space > 1 && lanes.length > limit ? (
            <Text color={theme.textMuted} wrap="truncate-end">
              {[
                window.above && '↑ ' + window.above + ' earlier',
                window.below && '↓ ' + window.below + ' more worktrees',
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          ) : null}
          {details}
          {legend ? (
            <Text wrap="truncate-end">
              {(Object.keys(WORKTREE_PHASE_CHAR) as WorktreeLanePhase[]).map((phase) => (
                <Text key={phase} color={PHASE_COLOR[phase]()}>
                  {WORKTREE_PHASE_CHAR[phase] + ' ' + PHASE_LABEL[phase] + '  '}
                </Text>
              ))}
            </Text>
          ) : null}
        </Box>
      )}
    </MonitorShell>
  );
}

function laneDetails(
  lane: WorktreeLane,
  end: number,
  width: number,
  graph: boolean,
): React.ReactElement[] {
  const meta = OUTCOME[lane.outcome];
  const rows: React.ReactElement[] = [];
  if (lane.conflictFiles.length) {
    // Split raw paths first: the backslashes in escaped line breaks aren't separators.
    const oneLine = (path: string) => path.replaceAll('\r', '\\r').replaceAll('\n', '\\n');
    const paths = lane.conflictFiles.map(oneLine);
    const names = lane.conflictFiles.map((path) => oneLine(path.split(/[\\/]/u).at(-1) || path));
    const prefix = 'conflicts ';
    const remaining = paths.length > 1 ? ' +' + (paths.length - 1) : '';
    const joined = paths.join(', ');
    const short = names.join(', ');
    const unique = new Set(names).size === names.length;
    const files =
      displayWidth(joined) + prefix.length <= width
        ? joined
        : unique && displayWidth(short) + prefix.length <= width
          ? short
          : truncateDisplayStart(
              unique ? names[0]! : paths[0]!,
              width - prefix.length - remaining.length,
            ) + remaining;
    rows.push(
      <Text key="conflicts" color={theme.warn} wrap="truncate-end">
        {prefix + files}
      </Text>,
    );
  }
  if (lane.error) {
    const stage = lane.failedStage ? STAGE_LABEL[lane.failedStage] : 'failed';
    rows.push(
      <Text key="error" wrap="truncate-end" color={theme.error}>
        {stage + ': ' + truncatePanelText(lane.error, width)}
      </Text>,
    );
  }
  const disk = lane.onDisk ? 'on disk' : 'removed';
  const branch = shortWorktreeBranch(lane.branch);
  const identity = graph ? meta.label.toUpperCase() + ' · ' + branch : lane.ownerLabel;
  rows.push(
    <Text key="identity" color={meta.color()} bold wrap="truncate-end">
      {fitPanelId(identity, Math.max(1, width - disk.length - 3)) + ' · ' + disk}
    </Text>,
  );
  const totals = new Map<WorktreeLanePhase, number>();
  for (const seg of lane.segments)
    totals.set(seg.phase, (totals.get(seg.phase) ?? 0) + Math.max(0, (seg.end ?? end) - seg.start));
  const phases = Array.from(
    totals,
    ([phase, ms]) => PHASE_LABEL[phase] + ' ' + formatWorktreeDuration(ms),
  );
  const facts = [graph && lane.ownerLabel, lane.sha?.slice(0, 7), ...phases]
    .filter(Boolean)
    .join(' · ');
  if (facts)
    rows.push(
      <Text key="facts" color={theme.textMuted} wrap="truncate-end">
        {facts}
      </Text>,
    );
  return rows;
}
