import { displayWidth, padDisplayEnd, sanitizeTerminalText } from '../terminal-width.js';
import { fitPanelId, panelFocus, PanelHint } from './panel-chrome.js';
import { getProcessRegistry } from '@wrongstack/tools';
import type React from 'react';
import { useEffect, useState } from 'react';
import { Box, Text } from '../ink.js';
import { theme } from '../theme.js';
import { glyphs } from '../ui-glyphs.js';
import {
  EmptyPanelState,
  MonitorShell,
  panelWindow,
  usePanelInput as useInput,
  useMonitorSize,
} from './monitor-shell.js';

type Tracked = ReturnType<ReturnType<typeof getProcessRegistry>['list']>[number];
type PendingProcessAction = {
  force: boolean;
  bulk: boolean;
  targets: Pick<Tracked, 'pid' | 'startedAt' | 'command'>[];
};

function eligible(process: Tracked, force: boolean) {
  return !process.protected && (!process.killed || force);
}

function ageLabel(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return seconds < 60
    ? seconds + 's'
    : seconds < 3600
      ? Math.floor(seconds / 60) + 'm'
      : Math.floor(seconds / 3600) + 'h';
}

/**
 * F8 — Process List Monitor.
 *
 * Live view of all background bash/exec processes tracked by the global
 * ProcessRegistry. This panel OWNS the keyboard while open:
 * every keystroke is captured here and NEVER reaches the chat input,
 * because handleKey in app.tsx returns early when processListOpen is true
 * (before it can modify the input buffer). This two-layer design —
 * ProcessList's own useInput for shortcuts, handleKey's guard to suppress
 * everything else — keeps the input field completely unaffected.
 */
export function ProcessListMonitor(): React.ReactElement {
  const size = useMonitorSize();
  const [, setTick] = useState(0);
  const [cursor, setCursor] = useState<{ pid?: number | undefined; index: number }>({ index: 0 });
  const [notice, setNotice] = useState('');
  const [pendingAction, setPendingAction] = useState<PendingProcessAction | null>(null);

  // Force a re-render every second so elapsed times stay live.
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  // Re-read from the registry on every render so the list is always fresh.
  const registry = getProcessRegistry();
  const all = registry.list();
  const stats = registry.stats();

  const position = all.findIndex((p) => p.pid === cursor.pid);
  const safeIndex = position >= 0 ? position : Math.min(cursor.index, Math.max(0, all.length - 1));
  const selected = all[safeIndex];
  useEffect(() => {
    // Re-anchor when a job exits so the next navigation starts at the painted row.
    const pid = selected?.pid;
    if (cursor.index !== safeIndex || cursor.pid !== pid) setCursor({ index: safeIndex, pid });
  }, [safeIndex, selected?.pid, cursor.index, cursor.pid]);
  const now = Date.now();
  const running = all.filter((p) => !p.killed).length;
  const b = stats.breaker;
  const breakerColor =
    b.state === 'closed' ? theme.textMuted : b.state === 'half-open' ? theme.warn : theme.error;
  const width = size.contentWidth;
  const narrow = width < 58;
  const bodyRows = Math.max(1, size.rows - 4 - Number(size.rows >= 18));
  const showCommand = bodyRows >= 4 && !!selected;
  const showBulk = bodyRows >= 6 && all.some((p) => !p.protected);
  const canStopAll = all.some((p) => eligible(p, false));
  const listSpace = Math.max(
    1,
    bodyRows - Number(bodyRows >= 2) - Number(showBulk) - Number(showCommand) - Number(!!notice),
  );
  const showOverflow = all.length > listSpace && listSpace > 1;
  const pageSize = listSpace - Number(showOverflow);
  const window = panelWindow(all.length, safeIndex, pageSize);
  const visible = all.slice(window.start, window.end);
  const pidWidth = visible.reduce((max, p) => Math.max(max, String(p.pid).length), 3);
  const move = (delta: number) => {
    setCursor((prev) => {
      const current = all.findIndex((p) => p.pid === prev.pid);
      const index = Math.max(
        0,
        Math.min(
          all.length - 1,
          (current < 0 ? Math.min(prev.index, Math.max(0, all.length - 1)) : current) + delta,
        ),
      );
      return { index, pid: all[index]?.pid };
    });
  };
  const requestStop = (bulk: boolean, force: boolean) => {
    const targets = (bulk ? all : selected ? [selected] : []).filter((p) => eligible(p, force));
    if (targets.length)
      setPendingAction({
        bulk,
        force,
        targets: targets.map(({ pid, startedAt, command }) => ({ pid, startedAt, command })),
      });
  };
  const runPendingAction = () => {
    if (!pendingAction) return;
    const { targets, force, bulk } = pendingAction;
    const live = getProcessRegistry();
    const current = live
      .list()
      .filter((p) => eligible(p, force) && (bulk || p.pid === targets[0]?.pid));
    setPendingAction(null);
    // Do not apply a confirmation to a different process or a changed group.
    const expected = new Map(targets.map((p) => [p.pid, p.startedAt]));
    if (
      current.length !== targets.length ||
      current.some((p) => expected.get(p.pid) !== p.startedAt)
    ) {
      setNotice('Process list changed · canceled');
      return;
    }
    if (bulk) live.killAll(force ? { force: true } : undefined);
    else if (!live.kill(targets[0]!.pid, force ? { force: true } : undefined))
      setNotice('Stop request failed');
  };

  useInput((input, key) => {
    if (key.meta || (key.ctrl && input !== 'a' && input !== 'e')) return;
    if (pendingAction) {
      if (key.return || input.toLowerCase() === 'y') runPendingAction();
      else if (input.toLowerCase() === 'n' || key.escape) setPendingAction(null);
      return;
    }
    setNotice('');
    // Navigation — these NEVER touch the chat input buffer
    if (key.upArrow) {
      move(-1);
    } else if (key.downArrow) {
      move(1);
    } else if (key.pageUp) {
      move(-pageSize);
    } else if (key.pageDown) {
      move(pageSize);
    } else if (key.home || (key.ctrl && input === 'a') || input === 'g') {
      move(-all.length);
    } else if (key.end || (key.ctrl && input === 'e') || input === 'G') {
      move(all.length);
    }
    // Actions — also NEVER touch the chat input buffer
    else if (key.return || key.delete) requestStop(false, key.delete);
    else if (input === 'a' && !key.ctrl) requestStop(true, false);
    else if (input === 'A') requestStop(true, true);
    else if (input === 'r' || input === 'R') getProcessRegistry().forceBreakerReset();
  });

  const controls =
    !selected || selected.protected
      ? 'F8/Esc close'
      : selected.killed
        ? 'Del force · Esc close'
        : narrow
          ? 'Enter stop · Del force · Esc'
          : '↑↓ select · Enter stop · Del force · F8/Esc close';
  const breaker = (narrow ? 'Breaker ' : 'CIRCUIT BREAKER ') + b.state.toUpperCase();
  const failures =
    ' · failures ' + b.consecutiveFailures + '/5 · slow ' + b.slowCallsInWindow + '/3';
  const pending = pendingAction?.targets[0];
  return (
    <MonitorShell
      accent={theme.accent}
      icon={glyphs.process}
      title="PROCESSES"
      kicker="input paused"
      keepFooter={!!pendingAction}
      right={
        <Text color={theme.textSecondary}>
          {running}/{all.length} running
        </Text>
      }
      footer={
        pendingAction ? (
          <Text color={theme.warn} bold wrap="truncate-end">
            {width >= 29 ? 'Y/Enter confirm · N cancel' : 'Y confirm · N cancel'}
          </Text>
        ) : (
          <PanelHint width={width}>{controls}</PanelHint>
        )
      }
    >
      {pendingAction && pending ? (
        <Box flexDirection="column">
          <Text bold color={theme.warn} wrap="truncate-end">
            {pendingAction.force ? 'Force-stop ' : 'Stop '}
            {pendingAction.bulk
              ? 'all ' + pendingAction.targets.length + ' eligible?'
              : 'PID ' + pending.pid + '?'}
          </Text>
          <Text wrap="truncate-end">
            {pendingAction.bulk
              ? 'Excludes protected processes'
              : fitPanelId(sanitizeTerminalText(pending.command).replace(/\s+/gu, ' '), width)}
          </Text>
        </Box>
      ) : (
        <>
          {bodyRows >= 2 ? (
            <Text color={breakerColor} wrap="truncate-end">
              {breaker}
              {b.state !== 'closed' && displayWidth(breaker + failures) + 10 <= width
                ? failures
                : ''}{' '}
              · R reset
            </Text>
          ) : null}
          {notice ? (
            <Text color={theme.warn} wrap="truncate-end">
              {notice}
            </Text>
          ) : null}
          {!all.length ? (
            <EmptyPanelState
              icon="◇"
              title="No tracked processes"
              detail="Background jobs appear here."
              accent={theme.accent}
            />
          ) : null}
          {visible.map((p, i) => {
            const focused = window.start + i === safeIndex;
            const state = p.protected
              ? 'protected'
              : p.killed
                ? 'stopping'
                : p.background
                  ? 'background'
                  : 'running';
            const age = ageLabel(now - p.startedAt);
            const prefix = (focused ? '› ' : '  ') + String(p.pid).padStart(pidWidth) + '  ';
            const tail =
              (width - displayWidth(prefix) >= 24 ? '  ' + age.padStart(4) : '') +
              '  ' +
              state.padEnd(10);
            const room = Math.max(1, width - displayWidth(prefix + tail));
            const name = sanitizeTerminalText(p.name).replace(/\s+/gu, ' ');
            const cmd = sanitizeTerminalText(p.command).replace(/\s+/gu, ' ').trim();
            const detail =
              focused && showCommand && cmd && cmd !== name && (narrow || displayWidth(cmd) > room);
            const label = narrow || detail ? name : cmd || name;
            return (
              <Box key={p.pid} flexDirection="column">
                <Text wrap="truncate-end" {...panelFocus(focused)}>
                  <Text color={focused ? theme.accent : theme.textMuted}>{prefix}</Text>
                  <Text bold={focused}>{padDisplayEnd(fitPanelId(label, room), room)}</Text>
                  <Text color={p.protected || p.killed ? theme.warn : theme.textSecondary}>
                    {tail}
                  </Text>
                </Text>
                {detail ? (
                  <Text color={theme.textSecondary} wrap="truncate-end">
                    {'  ' + fitPanelId(cmd, width - 2)}
                  </Text>
                ) : null}
              </Box>
            );
          })}
          {showOverflow ? (
            <Text color={theme.textMuted} wrap="truncate-end">
              {[
                window.above && '↑ ' + window.above + ' earlier',
                window.below && '↓ ' + window.below + ' more',
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          ) : null}
          {showBulk ? (
            <Text color={theme.textMuted} wrap="truncate-end">
              {!canStopAll
                ? 'Shift+A force all'
                : width < 62
                  ? 'a stop all · A force all'
                  : 'a stop all · Shift+A force all · PgUp/Dn page · Home/End jump'}
            </Text>
          ) : null}
        </>
      )}
    </MonitorShell>
  );
}
