import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { resolveWstackPaths, sessionScopedPath } from '@wrongstack/core/utils';
import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Text } from '../ink.js';
import { theme } from '../theme.js';
import { glyphs } from '../ui-glyphs.js';
import {
  EmptyPanelState,
  MonitorShell,
  panelWindow,
  truncatePanelText,
  usePanelInput as useInput,
  useMonitorSize,
  usePanelShortcutsEnabled,
} from './monitor-shell.js';
import { ChecklistRow, checklistLabels } from './checklist-row.js';
import { PanelHint } from './panel-chrome.js';
import { displayWidth } from '../terminal-width.js';

export interface PlanItem {
  id: string;
  title: string;
  details?: string;
  status: 'open' | 'in_progress' | 'done';
  createdAt: string;
  updatedAt: string;
}

interface PlanFile {
  version: 1;
  sessionId: string;
  title?: string;
  updatedAt: string;
  items: PlanItem[];
}

interface PlanPanelData {
  items: PlanItem[];
  title?: string | undefined;
  scope: 'session' | 'project';
  loading: boolean;
  error: string | null;
  updatedAt?: string | undefined;
  setScope: (scope: 'session' | 'project') => void;
  load: (scope: 'session' | 'project', quiet?: boolean) => Promise<void>;
}

interface PlanPanelProps {
  /** Absolute path to the project root. */
  projectRoot: string;
  /** Current session ID (null if no active session). */
  sessionId: string | null;
  /** Called when the user presses F5 / Esc to close. */
  onClose: () => void;
}

function planFilePath(
  projectRoot: string,
  sessionId: string | null,
  scope: 'session' | 'project',
): string {
  // Resolve the SAME location the /plan tool writes to — the global per-project
  // sessions dir (~/.wrongstack/projects/<slug>/sessions), NOT the repo-local
  // <root>/.wrongstack/sessions. The two never coincide, so the old repo-local
  // path always read a non-existent file and the panel showed an empty plan.
  const base = resolveWstackPaths({ projectRoot }).projectSessions;
  if (scope === 'project') {
    return path.join(base, 'backlog.plan.json');
  }
  // Session scope — use sessionId if available, otherwise fall back to project
  if (sessionId) {
    return sessionScopedPath(base, sessionId, '.plan.json');
  }
  return path.join(base, 'backlog.plan.json');
}

/**
 * Plan panel data hook (F5 in TUI).
 *
 * Reads the active plan JSON file from disk and renders plan items grouped
 * by status. Shows the current scope and a hint for switching scopes via
 * the /plan tool.
 *
 * Each consumer gets its own polling interval, gated by `enabled` (default
 * true). Consumers pass `enabled` reflecting whether their panel surface is
 * actually mounted — e.g. app-view gates the sidebar twin on its slot
 * visibility — so a closed or bottom-routed plan panel does not keep a
 * second 3s file-read poll alive for the whole session (the bottom PlanPanel
 * mounts its own instance of this hook while open).
 */
export function usePlanPanelData(
  projectRoot: string,
  sessionId: string | null,
  enabled = true,
): PlanPanelData {
  const [items, setItems] = useState<PlanItem[]>([]);
  const [title, setTitle] = useState<string | undefined>(undefined);
  const [preferredScope, setScope] = useState<'session' | 'project'>('session');
  const scope = sessionId ? preferredScope : 'project';
  const revision = useRef(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | undefined>(undefined);
  const lastFingerprintRef = useRef<string>('');

  const load = useCallback(
    async (scope_: 'session' | 'project', quiet = false) => {
      const request = ++revision.current;
      if (!quiet) setLoading(true);
      try {
        const filePath = planFilePath(projectRoot, sessionId, scope_);
        const stat = await fs.stat(filePath);
        if (request !== revision.current) return;
        const fingerprint = filePath + ':' + stat.mtimeMs + ':' + stat.size;
        if (quiet && fingerprint === lastFingerprintRef.current) return;
        const content = await fs.readFile(filePath, 'utf-8');
        if (request !== revision.current) return;
        const parsed: PlanFile = JSON.parse(content);
        if (
          !Array.isArray(parsed?.items) ||
          parsed.items.some(
            (item) =>
              !item ||
              typeof item.id !== 'string' ||
              typeof item.title !== 'string' ||
              !['open', 'done', 'in_progress'].includes(item.status) ||
              (item.details != null && typeof item.details !== 'string'),
          )
        )
          throw new Error('Invalid plan format');
        lastFingerprintRef.current = fingerprint;
        setError(null);
        setItems(parsed.items);
        setTitle(typeof parsed.title === 'string' ? parsed.title : undefined);
        setUpdatedAt(parsed.updatedAt);
      } catch (err) {
        if (request !== revision.current) return;
        lastFingerprintRef.current = '';
        setItems([]);
        setTitle(undefined);
        setUpdatedAt(undefined);
        const missing = (err as NodeJS.ErrnoException)?.code === 'ENOENT';
        setError(missing ? null : err instanceof Error ? err.message : String(err));
      } finally {
        if (request === revision.current) setLoading(false);
      }
    },
    [projectRoot, sessionId],
  );

  useEffect(() => {
    if (!enabled) return;
    void load(scope);
    const timer = setInterval(() => void load(scope, true), 3000);
    return () => {
      clearInterval(timer);
      revision.current++;
    };
  }, [load, scope, enabled]);

  return { items, title, scope, loading, error, updatedAt, setScope, load };
}

export function PlanPanel({
  projectRoot,
  sessionId,
  onClose: _onClose,
}: PlanPanelProps): React.ReactElement {
  void _onClose; // invoked by the app-level keyboard handler, not here
  const size = useMonitorSize();
  const { items, title, scope, loading, error, updatedAt, setScope } = usePlanPanelData(
    projectRoot,
    sessionId,
  );
  const [focusedId, setFocusedId] = useState<string>();
  const shortcutsEnabled = usePanelShortcutsEnabled();
  const ordered = useMemo(
    () => [
      ...items.filter((item) => item.status === 'in_progress'),
      ...items.filter((item) => item.status === 'open'),
      ...items.filter((item) => item.status === 'done'),
    ],
    [items],
  );
  const position = (id?: string) =>
    Math.max(
      0,
      ordered.findIndex((item) => item.id === id),
    );
  const selected = position(focusedId);
  const nextScope = scope === 'session' ? 'project' : 'session';
  const canSwitch = shortcutsEnabled && Boolean(sessionId);
  useInput((input, key) => {
    if (key.ctrl || key.meta) return;
    if (canSwitch && input.toLowerCase() === 's') {
      setFocusedId(undefined);
      setScope(nextScope);
    } else if (key.upArrow || key.downArrow) {
      setFocusedId(
        (id) =>
          ordered[Math.min(ordered.length - 1, Math.max(0, position(id) + (key.upArrow ? -1 : 1)))]
            ?.id,
      );
    }
  });

  const width = size.contentWidth;
  const bodyRows = Math.max(1, size.rows - 4 - Number(size.rows >= 18));
  const detail = bodyRows >= 3 && ordered[selected]?.details;
  const showTitle = Boolean(title && size.columns < 64 && bodyRows >= 5);
  const space = bodyRows - Number(Boolean(detail)) - Number(showTitle);
  const expand = space >= 4;
  const limit = Math.max(
    1,
    space - Number(expand) - Number(space >= 2 && ordered.length > space - Number(expand)),
  );
  const window = panelWindow(ordered.length, selected, limit);
  const visible = ordered.slice(window.start, window.end);
  const labels = checklistLabels(
    visible.map((item) => item.title),
    width,
    selected - window.start,
  );
  const done = items.filter((item) => item.status === 'done').length;
  const active = items.filter((item) => item.status === 'in_progress').length;
  const progress = done + '/' + items.length + ' done';
  const scopeName = scope.toUpperCase();
  const summary = [scopeName, !loading && items.length > 0 && progress].filter(Boolean).join(' · ');
  const info = [
    summary,
    active && active + ' active',
    updatedAt && width >= 100 && 'updated ' + new Date(updatedAt).toLocaleTimeString(),
  ]
    .filter(Boolean)
    .join(' · ');
  const actions = [
    ordered.length > 1 && '↑↓ inspect',
    canSwitch && 'S switch to ' + nextScope,
    'F5/Esc close',
  ]
    .filter(Boolean)
    .join(' · ');
  const fallback = [ordered.length > 1 && '↑↓', canSwitch && 'S ' + nextScope, 'Esc']
    .filter(Boolean)
    .join(' · ');
  return (
    <MonitorShell
      accent={theme.accent}
      icon={glyphs.plan}
      title="PLAN"
      kicker={title ? truncatePanelText(title, 30) : undefined}
      right={
        <Text color={scope === 'project' ? theme.warn : theme.accent} wrap="truncate-end">
          {[info, summary, scopeName].find((x) => displayWidth(x) <= width - 9)}
        </Text>
      }
      footer={
        <PanelHint width={width}>{displayWidth(actions) <= width ? actions : fallback}</PanelHint>
      }
    >
      {loading ? (
        <Text color={theme.textMuted}>Loading plan…</Text>
      ) : error ? (
        <Text color={theme.error} wrap="truncate-end">
          Could not read plan: {error}
        </Text>
      ) : items.length === 0 ? (
        <EmptyPanelState
          icon="◇"
          title="No plan items yet"
          detail="Use /plan add <title> to create the first step."
          accent={theme.accent}
        />
      ) : (
        <Box flexDirection="column">
          {showTitle ? (
            <Text bold wrap="truncate-end">
              {title}
            </Text>
          ) : null}
          {visible.map((item, i) => (
            <ChecklistRow
              key={item.id}
              label={labels[i]!}
              width={width}
              selected={window.start + i === selected}
              expand={expand}
              status={
                item.status === 'done'
                  ? 'completed'
                  : item.status === 'open'
                    ? 'pending'
                    : 'in_progress'
              }
            />
          ))}
          {space >= 2 && (window.above > 0 || window.below > 0) ? (
            <Text color={theme.textMuted} wrap="truncate-end">
              {[
                window.above && '↑ ' + window.above + ' earlier',
                window.below && '↓ ' + window.below + ' more',
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          ) : null}
          {detail ? (
            <Text color={theme.textSecondary} wrap="truncate-end">
              {truncatePanelText(detail, width)}
            </Text>
          ) : null}
        </Box>
      )}
    </MonitorShell>
  );
}
