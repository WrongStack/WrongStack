import type React from 'react';
import { displayWidth, padDisplayEnd, truncateDisplayStart } from '../terminal-width.js';
import { fitPanelId, panelFocus, panelIcons, PanelHint } from './panel-chrome.js';
import { Box, Text } from '../ink.js';
import { theme } from '../theme.js';
import { glyphs } from '../ui-glyphs.js';
import { EmptyPanelState, MonitorShell, panelWindow, useMonitorSize } from './monitor-shell.js';

/** A single session row from the SessionRegistry, exposed via WebSocket. */
export interface LiveSessionEntry {
  sessionId: string;
  projectName: string;
  projectSlug: string;
  projectRoot?: string | undefined;
  workingDir: string;
  gitBranch?: string | undefined;
  status: string;
  pid: number;
  startedAt: string;
  agentCount: number;
  agents: LiveAgentEntry[];
}

export interface LiveAgentEntry {
  id: string;
  name: string;
  status: string;
  currentTool?: string | undefined;
  iterations: number;
  toolCalls: number;
  lastActivityAt: string;
}

interface SessionsPanelProps {
  projectRoot?: string | undefined;
  sessions: LiveSessionEntry[];
  /** True while the data is being fetched. */
  busy: boolean;
  /** Selected index for arrow-key navigation. */
  selected: number;
  /**
   * When set, the panel shows a confirmation prompt for session resume.
   * Press Enter again to confirm, Esc to cancel.
   */
  resumeConfirm?: { sessionName: string } | undefined;
  /** The current session ID — highlighted with a ● marker. */
  currentSessionId?: string | undefined;
}

function statusIcon(status: string): string {
  switch (status) {
    case 'active':
      return '●';
    case 'idle':
      return '◉';
    case 'closing':
      return '◐';
    case 'stale':
      return '○';
    default:
      return '?';
  }
}

function agentIcon(status: string): string {
  switch (status) {
    case 'running':
      return '▶';
    case 'streaming':
      return '↻';
    case 'waiting_user':
      return '⏳';
    case 'error':
      return '✗';
    case 'idle':
      return '■';
    default:
      return '?';
  }
}

function fmtDuration(startedAt: string): string {
  const diff = Date.now() - new Date(startedAt).getTime();
  if (!Number.isFinite(diff)) return '';
  const min = Math.floor(diff / 60000);
  if (min < 1) return '<1m';
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ${min % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

function shortSessionId(sessionId: string): string {
  const leaf = sessionId.split('/').pop() ?? sessionId;
  return fitPanelId(leaf, 18);
}

function statusColor(status: string): string {
  if (status === 'active' || status === 'running') return theme.success;
  if (status === 'idle' || status === 'streaming') return theme.accent;
  if (status === 'error' || status === 'stale') return theme.error;
  if (status === 'waiting_user' || status === 'closing') return theme.warn;
  return theme.textMuted;
}

/**
 * Full-width panel showing all live sessions tracked by the SessionRegistry.
 * Opened with F10. Mirrors the output of /sessions status.
 */
export function SessionsPanel({
  sessions,
  busy,
  selected,
  resumeConfirm,
  currentSessionId,
  projectRoot,
}: SessionsPanelProps): React.ReactElement {
  const size = useMonitorSize();
  const safeSelected = Math.min(Math.max(0, selected), Math.max(0, sessions.length - 1));
  const width = size.contentWidth;
  const focused = sessions[safeSelected];
  const tight = size.rows < 10;
  const narrow = width < 60;
  const bodyRows = Math.max(1, size.rows - 4 - Number(size.rows >= 18));
  const agentLimit = Math.min(
    focused?.agents.length ?? 0,
    Math.max(0, Math.min(4, bodyRows - (tight ? 3 : 5))),
  );
  const agentOverflow = agentLimit > 0 && (focused?.agents.length ?? 0) > agentLimit;
  const details = Number(bodyRows >= 3) + agentLimit + Number(agentOverflow);
  const sessionLimit = Math.max(1, bodyRows - details - (tight ? 0 : 2));
  const window = panelWindow(sessions.length, safeSelected, sessionLimit);
  const visible = sessions.slice(window.start, window.end);
  const active = sessions.filter((session) => session.status === 'active').length;
  const agentTotal = sessions.reduce((sum, session) => sum + session.agentCount, 0);
  const summary =
    busy && narrow
      ? 'syncing'
      : narrow
        ? active + '/' + sessions.length + ' active'
        : (panelIcons ? '● ' : '') +
          active +
          ' active · ' +
          sessions.length +
          (sessions.length === 1 ? ' session · ' : ' sessions · ') +
          agentTotal +
          (agentTotal === 1 ? ' agent' : ' agents') +
          (busy ? ' · syncing' : '');
  const local = projectRoot != null && focused?.projectRoot === projectRoot;
  const here =
    focused && (focused.sessionId === currentSessionId || (local && focused.pid === process.pid));
  const openElsewhere = local && focused?.pid != null && !here;
  const action = here ? 'Enter return' : local ? 'Enter resume' : 'Enter open';
  const actions = !focused
    ? 'F10/Esc close'
    : openElsewhere
      ? 'Open elsewhere · Esc close'
      : width < 42
        ? '↑↓ · ' + action + ' · Esc'
        : '↑↓ select · ' + action + ' · F10/Esc close';

  return (
    <MonitorShell
      keepFooter={Boolean(resumeConfirm)}
      wheelScroll={false}
      accent={theme.accent}
      icon={glyphs.sessions}
      title="SESSIONS"
      right={
        <Text color={busy ? theme.warn : theme.textSecondary} wrap="truncate-end">
          {summary}
        </Text>
      }
      footer={
        resumeConfirm ? (
          <Text color={theme.warn} bold wrap="truncate-end">
            {width >= 29 ? 'Enter confirms · Esc cancels' : 'Enter yes · Esc cancel'}
          </Text>
        ) : (
          <PanelHint width={width}>{actions}</PanelHint>
        )
      }
    >
      {resumeConfirm ? (
        <Box flexDirection="column">
          <Text bold color={theme.warn} wrap="truncate-end">
            Replace this conversation?
          </Text>
          <Text bold wrap="truncate-end">
            {fitPanelId(resumeConfirm.sessionName, width)}
          </Text>
          {bodyRows >= 3 ? (
            <Text color={theme.textSecondary} wrap="truncate-end">
              Current session stays saved.
            </Text>
          ) : null}
        </Box>
      ) : sessions.length === 0 ? (
        busy ? (
          <Text color={theme.textMuted}>Loading sessions…</Text>
        ) : (
          <EmptyPanelState
            icon="◇"
            title="No live sessions"
            detail="Open another WrongStack surface to see shared presence here."
            accent={theme.accent}
          />
        )
      ) : (
        <Box flexDirection="column">
          {window.above > 0 && !tight ? (
            <Text color={theme.textMuted}> ↑ {window.above} earlier</Text>
          ) : null}
          {visible.map((session, localIndex) => {
            const selectedRow = window.start + localIndex === safeSelected;
            const current =
              session.sessionId === currentSessionId ||
              (projectRoot != null &&
                session.projectRoot === projectRoot &&
                session.pid === process.pid);
            const prefix =
              (selectedRow ? '› ' : '  ') +
              (panelIcons && !narrow ? (current ? '●' : statusIcon(session.status)) + ' ' : '');
            const state = current
              ? session.status === 'active'
                ? 'current'
                : 'here · ' + session.status
              : session.status;
            const count = session.agentCount + (session.agentCount === 1 ? ' agent' : ' agents');
            const tail = [state, !narrow && fmtDuration(session.startedAt), !narrow && count]
              .filter(Boolean)
              .join(' · ');
            const room = Math.max(1, width - displayWidth(prefix + tail) - 2);
            const id = shortSessionId(session.sessionId);
            const branch =
              session.gitBranch && room >= 48
                ? '  ' + fitPanelId(session.gitBranch, Math.min(22, room - 38))
                : '';
            const idWidth = Math.min(
              displayWidth(id),
              narrow
                ? Math.max(5, Math.min(10, room - 2 - displayWidth(session.projectName)))
                : Math.max(0, Math.floor((room - displayWidth(branch)) * 0.4)),
            );
            const extra =
              (idWidth >= 5
                ? '  ' + (narrow ? truncateDisplayStart(id, idWidth) : fitPanelId(id, idWidth))
                : '') + branch;
            const projectWidth = Math.max(1, room - displayWidth(extra));
            const project = fitPanelId(session.projectName, projectWidth);
            const pid = session.pid != null ? 'PID ' + session.pid : '';
            const location = truncateDisplayStart(
              session.workingDir,
              Math.max(1, width - 5 - displayWidth(pid)),
            );
            return (
              <Box key={session.sessionId} flexDirection="column">
                <Text wrap="truncate-end" {...panelFocus(selectedRow)}>
                  <Text color={selectedRow ? theme.accent : theme.textSecondary} bold={selectedRow}>
                    {prefix}
                    {padDisplayEnd(project, projectWidth)}
                  </Text>
                  <Text color={theme.textMuted}>{extra}</Text>
                  <Text color={statusColor(session.status)}>{'  ' + tail}</Text>
                </Text>
                {selectedRow && bodyRows >= 3 ? (
                  <>
                    <Text color={theme.textMuted} wrap="truncate-end">
                      {'  ' + location + (pid ? ' · ' + pid : '')}
                    </Text>
                    {session.agents.slice(0, agentLimit).map((agent) => {
                      const counts = agent.iterations + ' iter · ' + agent.toolCalls + ' tools';
                      const suffix = narrow ? '' : '  ' + counts;
                      const mark = panelIcons
                        ? agentIcon(agent.status) + ' '
                        : agent.status.replace(/_/gu, ' ') + ' ';
                      const available = Math.max(1, width - 2 - displayWidth(mark + suffix));
                      const tool = agent.currentTool
                        ? '  ' + fitPanelId(agent.currentTool, Math.floor(available * 0.52))
                        : '';
                      const nameWidth = Math.max(1, available - displayWidth(tool));
                      return (
                        <Text key={agent.id} wrap="truncate-end">
                          <Text color={statusColor(agent.status)}>
                            {'  ' + mark}
                            {padDisplayEnd(fitPanelId(agent.name, nameWidth), nameWidth)}
                          </Text>
                          <Text color={theme.accent}>{tool}</Text>
                          <Text color={theme.textMuted}>{suffix}</Text>
                        </Text>
                      );
                    })}
                    {agentOverflow ? (
                      <Text color={theme.textMuted}>
                        {'  +' + (session.agents.length - agentLimit) + ' more agents'}
                      </Text>
                    ) : null}
                  </>
                ) : null}
              </Box>
            );
          })}
          {window.below > 0 && !tight ? (
            <Text color={theme.textMuted}> ↓ {window.below} more</Text>
          ) : null}
        </Box>
      )}
    </MonitorShell>
  );
}
