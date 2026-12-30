import { effectiveDensity, type StatuslineDensity } from '@wrongstack/core/statusline';
import { expectDefined } from '@wrongstack/core/utils';
import type React from 'react';
import { memo, useMemo } from 'react';
import { useActiveTheme } from '../hooks/use-active-theme.js';
import {
  computeTokenFingerprint,
  useChipStalenessGuard,
} from '../hooks/use-chip-staleness-guard.js';
import { useProviderQuota } from '../hooks/use-provider-quota.js';
import { useTerminalSize } from '../hooks/use-terminal-size.js';
import { useTodosAutoClear } from '../hooks/use-todos-auto-clear.js';
import { useTokenCounterRefresh } from '../hooks/use-token-counter-refresh.js';
import { Box, Text, useAnimation } from '../ink.js';
import { useElapsedMs } from '../second-clock.js';
import { theme } from '../theme.js';
import { textStatusline } from '../ui-glyphs.js';
import type { AnimationStyle } from './animation-style.js';
import { layoutPluginStatusStrip, PluginStatusStrip } from './plugin-panel-overlay.js';
import { layoutRail, type RailSpanEntry, StatusRail } from './powerline-rail.js';
import { ThinkingChip } from './status-bar-chips.js';
import {
  hasTokenDisplay,
  stateChip,
  tokenDisplayTotals,
  truncateChip,
} from './status-bar-format.js';
import { countdownColor, hasMailboxActivity, isStreamChipVisible } from './status-bar-helpers.js';
import { SPINNER_FRAMES, SPINNER_INTERVAL_MS, STATUSLINE_ICONS } from './status-bar-icons.js';
import {
  buildIndexStatusChip,
  buildMemoryDetailEntries,
  buildMinimumChips,
  type StatusBarRailBuildParams,
} from './status-bar-rails.js';
import type { StatusBarProps } from './status-bar-types.js';
import { buildDetailedRails } from './status-line-registry.js';
import type { StatuslineItem } from './statusline-picker.js';

/** Unpainted breathing room between the statusline and adjacent UI chrome. */
const STATUSLINE_SIDE_INSET = 1;

function statusPriority(id: string): number {
  switch (id) {
    case 'approval':
      return 0;
    case 'breaker':
      return 1;
    case 'queue':
      return 2;
    default:
      return 3;
  }
}

function prioritizeStatus(entries: readonly RailSpanEntry[], keepModel = false): RailSpanEntry[] {
  const rank = (id: string) => (keepModel && id === 'model' ? 2.5 : statusPriority(id));
  return [...entries].sort((a, b) => rank(a.id) - rank(b.id));
}

export {
  fmtElapsed,
  hasTokenDisplay,
  nodeText,
  renderMeter,
  renderProgress,
  stateChip,
  tokenDisplayTotals,
  truncateChip,
} from './status-bar-format.js';

export type {
  BrainStatusChip,
  MailboxStatus,
  StatusBarProps,
} from './status-bar-types.js';

/**
 * Four-rail status bar. Lines are assigned by VOLATILITY, not by topic, so
 * the reader's eye learns where to look:
 *
 *  L1 IDENTITY — project, working_dir, git, model, mode, prompt_variant,
 *     theme, sessions, tools; version is the reserved tail. Fixed for the session.
 *  L2 VITALS — state, context, tokens, cost, cache, elapsed, queue, hint;
 *     index is the reserved tail. Redraws every token.
 *  L3 SAFETY & WORK — yolo, autonomy, eternal_stage, breaker, token_saving,
 *     processes, side_effects, dropped_tools, goal, todos, plan, tasks.
 *  L4 ASYNC — fleet, fleet_agents, mailbox, brain, debug_stream, memory,
 *     next_steps, auto_proceed, enhance.
 *
 * Every chip declares its density levels (full → short → micro) and the rail
 * fitter in `powerline-rail.tsx` shortens before it drops, so a narrow
 * terminal loses detail rather than losing chips. L3/L4 gates derive from
 * the rendered entries themselves, so an empty rail never renders and a
 * vanilla session keeps its two-line footprint.
 */
export const StatusBar = memo(function StatusBar({
  model,
  provider,
  effort,
  version,
  latestVersion,
  updateAvailable,
  updateReadyVersion,
  state,
  thinkingWord,
  thinkingAnimationStyle,
  tokenCounter,
  hint,
  queueCount = 0,
  approvalPending = false,
  yolo = false,
  yoloPlus = false,
  autonomy,
  fleetWorkingClock,
  todos,
  plan,
  tasks,
  fleet,
  fleetAgents,
  git,
  subagentCount = 0,
  brain,
  projectName,
  workingDir,
  processCount,
  context,
  estimatedContextTokens,
  Sage,
  memoryContextMonitor,
  contextStrategy,
  hiddenItems,
  statuslineLines,
  statuslineDensities,
  statuslineOrder,
  mode = 'detailed',
  events,
  sessionId,
  eternalStage,
  goalSummary,
  droppedTools,
  indexState,
  breakerCountdown,
  modeLabel,
  promptVariant,
  themeName,
  debugStreamStats,
  enhanceCountdown,
  nextStepsAutoSubmitCountdown,
  nextStepsAutoSubmitLabel,
  autoProceedCountdown,
  sessionCount,
  mailbox,
  tokenSavingMode,
  toolCount,
  visibleChips = [],
  sideEffectCount = 0,
  pluginChips,
  maxWidth,
  maxRows = Infinity,
  clickMapRef,
}: StatusBarProps): React.ReactElement {
  useActiveTheme();
  const { columns: termWidth } = useTerminalSize({ maxWidth, fallbackColumns: 90 });

  const isNoColor = mode === 'no-color';
  const plain = isNoColor || textStatusline;
  const variant = plain ? 'inline' : 'capsule';
  const hiddenSet = useMemo(() => new Set(hiddenItems), [hiddenItems]);
  const showChip = (item: StatuslineItem): boolean => !hiddenSet.has(item);
  const chipDensity = (item: StatuslineItem): StatuslineDensity =>
    effectiveDensity(item, statuslineDensities ?? {});

  const tokenData = useTokenCounterRefresh(tokenCounter, events, sessionId);
  const usage = tokenData?.usage;
  const displayTokens = tokenDisplayTotals(
    usage,
    tokenData?.currentRequest,
    estimatedContextTokens,
  );
  const showTokenDisplay = hasTokenDisplay(displayTokens);
  const cost = tokenData?.cost;
  const cache = tokenData?.cacheStats;

  // A `static` style renders '●' below; its spinner clock must not run.
  const animationActive =
    showChip('state') &&
    state !== 'idle' &&
    state !== 'aborting' &&
    thinkingAnimationStyle !== 'static';
  const { frame: spinnerIdx, time: animationTime } = useAnimation({
    interval: SPINNER_INTERVAL_MS,
    isActive: animationActive,
  });
  const spinner = expectDefined(SPINNER_FRAMES[spinnerIdx % SPINNER_FRAMES.length]);

  const tokenFingerprint = computeTokenFingerprint(
    displayTokens.input,
    displayTokens.output,
    cost?.total,
  );
  const stalenessGuard = useChipStalenessGuard({
    agentState: state,
    spinnerPhase: spinnerIdx,
    spinnerAnimated: animationActive,
    tokenFingerprint,
    contextRatio: context && context.max > 0 ? context.used / context.max : undefined,
    tokenSubscriptionActive: events != null,
  });

  const todosCleared = useTodosAutoClear(todos);

  const animationStyle: AnimationStyle | 'cycle' = thinkingAnimationStyle ?? 'rainbow';
  const cycleTick = Math.floor(animationTime / 1000);

  const { label: stateLabel, color: stateColor } = stateChip(
    state,
    fleet?.running ?? 0,
    thinkingWord,
  );
  const statePrefix = plain
    ? ''
    : state === 'idle' || state === 'aborting'
      ? '●'
      : animationStyle === 'static'
        ? '●'
        : spinner;
  const thinking = state === 'running' || state === 'streaming';

  const hasAutoProceed = autoProceedCountdown != null && autoProceedCountdown > 0;

  const fleetHasActivity =
    (fleet && (fleet.running > 0 || fleet.idle > 0 || fleet.pending > 0 || fleet.completed > 0)) ||
    subagentCount > 0;
  const showBrain = isStreamChipVisible('brain', brain, hiddenSet, visibleChips);
  const showDebugStream = isStreamChipVisible(
    'debug_stream',
    debugStreamStats,
    hiddenSet,
    visibleChips,
  );
  const showEnhance = isStreamChipVisible('enhance', enhanceCountdown, hiddenSet, visibleChips);
  const showMailbox = showChip('mailbox') && hasMailboxActivity(mailbox);
  const hasNextStepsAutoSubmit =
    nextStepsAutoSubmitCountdown != null && nextStepsAutoSubmitCountdown > 0;

  const nextStepsColor =
    nextStepsAutoSubmitCountdown != null
      ? countdownColor(nextStepsAutoSubmitCountdown, 20, 10)
      : theme.success;

  const hasTaskActivity =
    tasks &&
    (tasks.pending > 0 ||
      tasks.inProgress > 0 ||
      tasks.completed > 0 ||
      tasks.blocked > 0 ||
      tasks.failed > 0);

  const minimalWorkParts = [
    todos && showChip('todos') && todos.inProgress + todos.pending > 0
      ? `todo ${todos.inProgress}/${todos.pending}`
      : '',
    hasTaskActivity && showChip('tasks') ? `task ${tasks!.inProgress}/${tasks!.pending}` : '',
    fleetHasActivity && showChip('fleet')
      ? fleet
        ? plain
          ? fleet.running + ' running / ' + fleet.idle + ' idle'
          : `agent ▶${fleet.running} ·${fleet.idle}`
        : `agent ${subagentCount}`
      : '',
    processCount != null && processCount > 0 && showChip('processes')
      ? plain
        ? processCount + ' proc'
        : `${STATUSLINE_ICONS.processes} ${processCount}`
      : '',
  ].filter(Boolean);

  const stateStatusChip =
    showChip('state') && thinking && !plain ? (
      <ThinkingChip
        text={`${statePrefix} ${stateLabel}`}
        style={animationStyle}
        phase={spinnerIdx}
        cycleTick={cycleTick}
      />
    ) : showChip('state') ? (
      <Text color={isNoColor ? undefined : stateColor}>
        {statePrefix ? statePrefix + ' ' : ''}
        {stateLabel}
      </Text>
    ) : null;

  // Model chip density levels: `provider/model` → `model` → truncated model.
  // The reasoning effort rides inside the chip as a suffix — it qualifies the
  // model, so it sheds with the model at overflow rather than costing a
  // statusline slot of its own. `micro` drops it: for a model of 10 columns or
  // fewer, `truncateChip(model, 10)` is the model unchanged, so a suffix there
  // would render micro byte-identical to short. That leaves the bottom rung
  // with zero width gain, so the rail fitter's last concession re-renders the
  // same frame and the tightest level is never actually reached. Dropping the
  // suffix makes the ladder strictly decreasing at every model length
  // (`gpt-5.6 · xhigh`: 22 → 15 → 7, versus 14 → 7 → 7 before the suffix).
  const modelColor = isNoColor ? undefined : theme.monitor.agents;
  const effortSuffix = effort ? <Text dimColor={!isNoColor}>{` · ${effort}`}</Text> : null;
  const modelStatusChip = showChip('model') ? (
    <Text color={modelColor}>
      {provider && !model.startsWith(`${provider}/`) ? (
        <Text dimColor={!isNoColor}>{provider}/</Text>
      ) : null}
      {model}
      {effortSuffix}
    </Text>
  ) : null;
  const modelShortChip = showChip('model') ? (
    <Text color={modelColor}>
      {model}
      {effortSuffix}
    </Text>
  ) : null;
  const modelMicroChip = showChip('model') ? (
    <Text color={modelColor}>{truncateChip(model, 10)}</Text>
  ) : null;

  const indexStatusChip = buildIndexStatusChip(indexState, showChip, plain);

  // Subscription quota is push-driven and provider-neutral, so it is resolved
  // here rather than threaded through app state: no session owns it, and every
  // metered provider feeds the same store.
  const quota = useProviderQuota();

  // Fleet elapsed chip: subscribe to the shared 1s leaf clock only while a
  // fleet spell is live (startedAt !== null). Idle sessions never tick.
  const fleetWorkingTime = useElapsedMs(
    fleetWorkingClock?.base ?? 0,
    fleetWorkingClock?.startedAt ?? null,
  );

  const buildParams: StatusBarRailBuildParams = {
    showChip,
    chipDensity,
    // InlineRail applies its own palette after measuring text-only payloads.
    isNoColor: plain,
    model,
    provider,
    version,
    latestVersion,
    updateAvailable,
    yolo,
    yoloPlus,
    autonomy,
    processCount,
    stateStatusChip,
    fleetWorkingTime,
    context,
    contextStrategy,
    showTokenDisplay,
    displayTokens,
    cost,
    cache,
    queueCount,
    hint,
    breakerCountdown,
    quota,
    projectName,
    workingDir,
    git,
    modeLabel,
    themeName,
    sessionCount,
    toolCount,
    tokenSavingMode,
    sideEffectCount,
    todos,
    todosCleared,
    plan,
    tasks,
    hasTaskActivity,
    fleet,
    fleetHasActivity,
    subagentCount,
    showBrain,
    brain,
    showDebugStream,
    debugStreamStats,
    showEnhance,
    enhanceCountdown,
    hasNextStepsAutoSubmit,
    nextStepsAutoSubmitCountdown,
    nextStepsAutoSubmitLabel,
    nextStepsColor,
    showEternalStage: eternalStage != null && showChip('eternal_stage'),
    eternalStage,
    hasActiveGoal: goalSummary != null && showChip('goal'),
    goalSummary,
    hasAutoProceed,
    autoProceedCountdown,
    droppedTools,
    mailbox,
    fleetAgents,
    showMailbox,
    memoryDetailChips: [],
    promptVariant,
    minimalWorkParts,
    thinking,
    statePrefix,
    stateLabel,
    stateColor,
    animationStyle,
    spinnerIdx,
    cycleTick,
    memoryContextMonitor,
    Sage,
    indexState,
  };
  buildParams.memoryDetailChips = showChip('memory_context')
    ? buildMemoryDetailEntries(buildParams)
    : [];

  const showUpdateNotice =
    Boolean(updateAvailable) &&
    typeof latestVersion === 'string' &&
    latestVersion.length > 0 &&
    latestVersion !== version;
  const versionStatusChip =
    version && showChip('version') ? (
      <Text>
        <Text color={isNoColor ? undefined : theme.textSecondary} dimColor={!isNoColor}>
          v{version}
        </Text>
        {updateReadyVersion ? (
          <Text color={isNoColor ? undefined : theme.brandPrimary}>
            {' '}
            · (v{updateReadyVersion} ready, applies on restart)
          </Text>
        ) : showUpdateNotice ? (
          <Text color={isNoColor ? undefined : theme.brandPrimary}>
            {' '}
            · (update v{latestVersion})
          </Text>
        ) : null}
      </Text>
    ) : null;

  const railBudget = Math.max(0, termWidth - STATUSLINE_SIDE_INSET * 2);

  // Four detailed rails: the builders remain the single source of chip JSX
  // and data gating (a hidden or data-less chip emits no entry and can never
  // open a rail); the registry partitions the surviving entries per the
  // user's line assignment.
  const detailedRails =
    mode === 'minimum' || maxRows < 2
      ? []
      : buildDetailedRails(buildParams, {
          lines: statuslineLines,
          order: statuslineOrder,
          modelChip: modelStatusChip,
          modelShortChip,
          modelMicroChip,
          versionChip: versionStatusChip,
          indexChip: indexStatusChip,
        }).flatMap((rail, index) =>
          index < 2 || rail.entries.length > 0 || rail.rightAnchor != null
            ? [{ ...rail, logical: (index + 1) as 1 | 2 | 3 | 4 }]
            : [],
        );

  const approval: RailSpanEntry[] = approvalPending
    ? [
        {
          id: 'approval',
          node: (
            <Text bold color={isNoColor ? undefined : theme.warn}>
              Approval needed · y/n
            </Text>
          ),
          alt: [
            <Text bold color={isNoColor ? undefined : theme.warn}>
              Approval · y/n
            </Text>,
          ],
        },
      ]
    : [];
  if (approval.length > 0) {
    const vitals = detailedRails.find(({ logical }) => logical === 2);
    if (vitals) vitals.entries = [...approval, ...vitals.entries];
  }
  // Keep the user's logical assignments. Prefer rows containing actionable
  // status when there aren't enough rows, then fall back to the usual order.
  const railPriority = [2, 3, 1, 4];
  const priorityOf = (entries: readonly RailSpanEntry[]): number =>
    Math.min(3, ...entries.map(({ id }) => statusPriority(id)));
  const fittingRails =
    detailedRails.length > maxRows
      ? detailedRails
          .filter(({ entries, rightAnchor }) => entries.length > 0 || rightAnchor != null)
          .sort(
            (a, b) =>
              priorityOf(a.entries) - priorityOf(b.entries) ||
              railPriority.indexOf(a.logical) - railPriority.indexOf(b.logical),
          )
          .slice(0, maxRows)
          .sort((a, b) => a.logical - b.logical)
      : detailedRails;
  const renderedRails =
    fittingRails.length === 0
      ? [
          {
            logical: undefined,
            layout: layoutRail(
              prioritizeStatus([
                ...approval,
                ...buildMinimumChips(buildParams, mode === 'minimum'),
                ...(queueCount > 0 && showChip('queue')
                  ? [{ id: 'queue', node: <Text>{queueCount} queued</Text> }]
                  : []),
                ...(versionStatusChip &&
                (mode !== 'minimum' || showUpdateNotice || updateReadyVersion)
                  ? [{ id: 'version', node: versionStatusChip }]
                  : []),
              ]),
              railBudget,
              undefined,
              'inline',
            ),
            rightAnchor: undefined,
          },
        ]
      : fittingRails.map(({ logical, entries, rightAnchor }) => {
          const layout = layoutRail(entries, railBudget, rightAnchor, variant);
          return {
            logical,
            layout: layout.droppedIds.some(
              (id) =>
                statusPriority(id) < 3 || (plain && id === 'model' && !statuslineOrder?.length),
            )
              ? layoutRail(
                  prioritizeStatus(entries, plain && !statuslineOrder?.length),
                  railBudget,
                  rightAnchor,
                  variant,
                )
              : layout,
            rightAnchor,
          };
        });

  const visiblePluginChips = renderedRails.length < maxRows ? pluginChips : undefined;
  const pluginStripBudget = Math.min(railBudget, Math.max(12, Math.floor(railBudget * 0.3)));
  const pluginStripLayout =
    visiblePluginChips && visiblePluginChips.length > 0
      ? layoutPluginStatusStrip(visiblePluginChips, pluginStripBudget)
      : null;

  // Anchor-only rails still consume a physical row. Use the painted layout
  // and its row order for the hit-test map and the /statusline fill meter.
  // `budget`/`droppedIds` let the /statusline picker show
  // real, measured fill per line instead of guessing chip widths.
  if (clickMapRef) {
    const pluginSpans =
      pluginStripLayout && pluginStripLayout.items.length > 0
        ? pluginStripLayout.items.map(({ spanId, start, len }) => ({
            id: spanId,
            start: start + STATUSLINE_SIDE_INSET,
            len,
            level: 0,
          }))
        : [];
    clickMapRef.current = {
      mode,
      lines: [
        ...renderedRails.map(({ logical, layout }, physical) => {
          return {
            line: physical,
            logical,
            spans: layout.items.map(({ id, start, len, level }) => ({
              id,
              start: start + STATUSLINE_SIDE_INSET,
              len,
              level,
            })),
            budget: railBudget,
            used: layout.used,
            droppedIds: layout.droppedIds,
          };
        }),
        ...(pluginSpans.length > 0
          ? [
              {
                line: renderedRails.length,
                spans: pluginSpans,
                budget: pluginStripBudget,
                used: pluginStripLayout?.used,
              },
            ]
          : []),
      ],
    };
  }

  return (
    <Box
      key={`sb-${stalenessGuard.renderNonce}`}
      flexDirection="column"
      paddingX={STATUSLINE_SIDE_INSET}
    >
      {/* Logical rails 1–4: identity, vitals, safety & work, async.
          Conditional rails drop out when empty; the click-map renumbers
          physical rows to match. */}
      {renderedRails.map(({ logical, layout, rightAnchor }) => (
        <StatusRail
          key={logical ?? 'minimum'}
          layout={layout}
          rightAnchor={rightAnchor}
          monochrome={isNoColor}
        />
      ))}
      {visiblePluginChips && visiblePluginChips.length > 0 ? (
        <PluginStatusStrip chips={visiblePluginChips} maxColumns={pluginStripBudget} />
      ) : null}
    </Box>
  );
});
