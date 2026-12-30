import { getResolvedSandboxConfig } from '@wrongstack/core/sandbox';
import { Text } from '../ink.js';
import { theme } from '../theme.js';
import { glyphs } from '../ui-glyphs.js';
import type { RailSpanEntry } from './powerline-rail.js';
import { EternalStageChip } from './status-bar-chips.js';
import { truncateChip } from './status-bar-format.js';
import { countdownColor } from './status-bar-helpers.js';
import { chipColor, STATUSLINE_ICONS } from './status-bar-icons.js';
import { compact, entry, icon, type StatusBarRailBuildParams } from './status-bar-rails-common.js';

function textProgress(
  p: StatusBarRailBuildParams,
  key: 'todos' | 'tasks' | 'plan',
  done: number,
  active: number,
  pending: number,
  scope?: string,
  failed = 0,
  blocked = 0,
) {
  const progress = key + ' ' + done + '/' + (done + active + pending + failed + blocked);
  const alerts = [failed && failed + ' failed', blocked && blocked + ' blocked']
    .filter(Boolean)
    .join(' ');
  const info = [
    progress + ' done',
    active && active + ' active',
    alerts,
    scope && '[' + scope + ']',
  ]
    .filter(Boolean)
    .join(' ');
  return entry(key, key, p, [
    <Text>{info}</Text>,
    <Text>{alerts ? key + ' ' + alerts : progress}</Text>,
  ]);
}

/**
 * Standing posture (is this session dangerous? is it throttled?) followed by
 * the work in flight. A reader scans this rail left-to-right to answer
 * "what is it allowed to do, and what is it doing".
 */
export function buildSafetyWorkEntries(p: StatusBarRailBuildParams): RailSpanEntry[] {
  const {
    yolo,
    yoloPlus,
    showChip,
    isNoColor,
    autonomy,
    processCount,
    tokenSavingMode,
    sideEffectCount,
    showEternalStage,
    eternalStage,
    breakerCountdown,
    quota,
    droppedTools,
    todos,
    todosCleared,
    plan,
    hasTaskActivity,
    tasks,
    hasActiveGoal,
    goalSummary,
  } = p;
  const sandboxCfg = getResolvedSandboxConfig();
  const sandboxTierShort =
    sandboxCfg.tier === 'read-only' ? 'RO' : sandboxCfg.tier === 'workspace-write' ? 'RW' : 'FULL';
  const autonomyColor = chipColor(
    autonomy === 'eternal' ? theme.error : autonomy === 'auto' ? theme.warn : theme.accent,
    isNoColor,
  );

  return compact([
    yolo && showChip('yolo')
      ? entry('yolo', 'yolo', p, [
          <Text color={chipColor(theme.error, isNoColor)} bold>
            {isNoColor
              ? yoloPlus
                ? 'YOLO+'
                : 'YOLO'
              : `${STATUSLINE_ICONS.yolo} ${yoloPlus ? 'YOLO+' : 'YOLO'}`}
          </Text>,
          <Text color={chipColor(theme.error, isNoColor)} bold>
            {isNoColor
              ? yoloPlus
                ? 'YOLO+'
                : 'YOLO'
              : `${STATUSLINE_ICONS.yolo}${yoloPlus ? 'Y+' : 'Y'}`}
          </Text>,
        ])
      : null,
    autonomy && autonomy !== 'off' && showChip('autonomy')
      ? entry('autonomy', 'autonomy', p, [
          <Text color={autonomyColor} bold>
            {isNoColor ? autonomy.toUpperCase() : `∞ ${autonomy.toUpperCase()}`}
          </Text>,
          <Text color={autonomyColor} bold>
            {isNoColor
              ? autonomy.slice(0, 1).toUpperCase()
              : `∞${autonomy.slice(0, 1).toUpperCase()}`}
          </Text>,
        ])
      : null,
    // Exec-sandbox posture (plan 28): visible only while a tier is enforced —
    // default `mode: 'off'` renders nothing, so the rail-order pins are stable.
    sandboxCfg.mode === 'enforced' && showChip('sandbox')
      ? entry('sandbox', 'sandbox', p, [
          <Text color={chipColor(theme.warn, isNoColor)} bold>
            {isNoColor ? `SANDBOX ${sandboxTierShort}` : `SBX ${sandboxTierShort}`}
          </Text>,
          <Text color={chipColor(theme.warn, isNoColor)} bold>
            {isNoColor ? 'SBX' : 'SB'}
          </Text>,
        ])
      : null,
    showEternalStage && eternalStage
      ? entry('eternal_stage', 'eternal_stage', p, [
          <EternalStageChip stage={eternalStage} monochrome={isNoColor} />,
        ])
      : null,
    // Seconds-level safety state: the breaker leads the posture block.
    breakerCountdown && showChip('breaker')
      ? (() => {
          const secs = Math.ceil(breakerCountdown.remainingMs / 1000);
          const color = countdownColor(secs, 20, 10);
          return entry('breaker', 'breaker', p, [
            <Text color={isNoColor ? undefined : color} bold>
              {icon(STATUSLINE_ICONS.breaker, isNoColor)}kill/reset in {secs}s
            </Text>,
            <Text color={isNoColor ? undefined : color} bold>
              wait {secs}s
            </Text>,
          ]);
        })()
      : null,
    // Standing budget, beside the standing throttle: `breaker` says "this
    // session is paused for N seconds", `quota` says "this plan is N% spent".
    // A reader scanning for "why can't it just run" wants both in one place.
    quota && showChip('quota')
      ? (() => {
          // As core's formatQuotaPercent: rounding must not announce a cut-off
          // that has not happened (99.6 on a window with room reads 99%).
          const pct = quota.usedPercent >= 100 ? 100 : Math.min(99, Math.round(quota.usedPercent));
          // Amber from 70% is early enough to change what you spend the rest
          // of the window on; red at 90% (or once the backend has actually cut
          // the account off) is the point where the next turn may not run.
          const color = chipColor(
            quota.reached || pct >= 90 ? theme.error : pct >= 70 ? theme.warn : theme.textSecondary,
            isNoColor,
          );
          const reset = quota.resetIn
            ? ` ${isNoColor ? 'reset ' : glyphs.clock}${quota.resetIn}`
            : '';
          // Only when the last hour's pace fills the window before it resets;
          // the widest variant alone, so a narrow bar is unchanged.
          const pace = quota.exhaustsIn ? ` →100% ~${quota.exhaustsIn}` : '';
          return entry('quota', 'quota', p, [
            <Text color={color}>
              {icon(STATUSLINE_ICONS.quota, isNoColor)}
              {quota.windowLabel} {pct}%{reset}
              {pace}
            </Text>,
            <Text color={color}>
              {icon(STATUSLINE_ICONS.quota, isNoColor)}
              {quota.windowLabel} {pct}%
            </Text>,
            <Text color={color}>
              {isNoColor ? '' : STATUSLINE_ICONS.quota}
              {pct}%
            </Text>,
          ]);
        })()
      : null,
    tokenSavingMode !== undefined && tokenSavingMode !== 'off' && showChip('token_saving')
      ? entry('token_saving', 'token_saving', p, [
          <Text color={chipColor(theme.warn, isNoColor)} bold>
            {isNoColor ? tokenSavingMode : `${STATUSLINE_ICONS.token_saving} ${tokenSavingMode}`}
          </Text>,
          <Text color={chipColor(theme.warn, isNoColor)} bold>
            {isNoColor
              ? tokenSavingMode.slice(0, 1)
              : `${STATUSLINE_ICONS.token_saving}${tokenSavingMode.slice(0, 1).toUpperCase()}`}
          </Text>,
        ])
      : null,
    processCount != null && processCount > 0 && showChip('processes')
      ? entry('processes', 'processes', p, [
          <Text color={chipColor(theme.error, isNoColor)}>
            {icon(STATUSLINE_ICONS.processes, isNoColor)}
            {processCount} {processCount === 1 ? 'process' : 'processes'}
          </Text>,
          <Text color={chipColor(theme.error, isNoColor)}>
            {icon(STATUSLINE_ICONS.processes, isNoColor)}
            {processCount}
            {isNoColor ? ' proc' : ''}
          </Text>,
        ])
      : null,
    sideEffectCount != null && sideEffectCount > 0 && showChip('side_effects')
      ? entry('side_effects', 'side_effects', p, [
          <Text color={chipColor(theme.warn, isNoColor)}>
            {icon(STATUSLINE_ICONS.side_effects, isNoColor)}
            {sideEffectCount} audit{sideEffectCount === 1 ? '' : 's'}
          </Text>,
          <Text color={chipColor(theme.warn, isNoColor)}>
            {icon(STATUSLINE_ICONS.side_effects, isNoColor)}
            {sideEffectCount}
          </Text>,
        ])
      : null,
    droppedTools != null && droppedTools > 0 && showChip('dropped_tools')
      ? entry('dropped_tools', 'dropped_tools', p, [
          <Text color={chipColor(theme.warn, isNoColor)}>
            {isNoColor
              ? `-${droppedTools} tools`
              : `${STATUSLINE_ICONS.dropped_tools} -${droppedTools}`}
          </Text>,
        ])
      : null,
    hasActiveGoal && goalSummary
      ? entry('goal', 'goal', p, [
          <Text
            color={
              isNoColor
                ? undefined
                : goalSummary.goalState === 'abandoned'
                  ? theme.textMuted
                  : goalSummary.goalState === 'active' || goalSummary.goalState === 'completed'
                    ? theme.success
                    : theme.warn
            }
          >
            {icon(STATUSLINE_ICONS.goal, isNoColor)}
            {truncateChip(goalSummary.goal, 40)} [{goalSummary.goalState}] (iter{' '}
            {goalSummary.iterations})
          </Text>,
          <Text color={isNoColor ? undefined : theme.success}>
            {icon(STATUSLINE_ICONS.goal, isNoColor)}
            {truncateChip(goalSummary.goal, 18)} (i{goalSummary.iterations})
          </Text>,
          <Text color={isNoColor ? undefined : theme.success}>
            {icon(STATUSLINE_ICONS.goal, isNoColor)}
            {truncateChip(goalSummary.goal, 8)}
          </Text>,
        ])
      : null,
    todos &&
    (todos.pending > 0 || todos.inProgress > 0 || (todos.completed > 0 && !todosCleared)) &&
    showChip('todos')
      ? (() => {
          if (isNoColor)
            return textProgress(p, 'todos', todos.completed, todos.inProgress, todos.pending);
          const counts = (
            <>
              {todos.inProgress > 0 ? (
                <Text color={theme.warn}>{`${glyphs.running} ${todos.inProgress}`}</Text>
              ) : null}
              {todos.inProgress > 0 && (todos.pending > 0 || todos.completed > 0) ? ' ' : ''}
              {todos.pending > 0 ? (
                <Text dimColor>{`${glyphs.pending} ${todos.pending}`}</Text>
              ) : null}
              {todos.pending > 0 && todos.completed > 0 ? ' ' : ''}
              {todos.completed > 0 ? (
                <Text color={theme.success}>{`${glyphs.success} ${todos.completed}`}</Text>
              ) : null}
            </>
          );
          return entry('todos', 'todos', p, [
            <Text>
              <Text dimColor>todos </Text>
              {counts}
            </Text>,
            <Text>{counts}</Text>,
            <Text color={theme.warn}>
              {`${STATUSLINE_ICONS.todos}${todos.inProgress + todos.pending}`}
            </Text>,
          ]);
        })()
      : null,
    plan && (plan.open > 0 || plan.inProgress > 0 || plan.done > 0) && showChip('plan')
      ? (() => {
          if (isNoColor)
            return textProgress(p, 'plan', plan.done, plan.inProgress, plan.open, plan.scope);
          const counts = (
            <>
              {plan.inProgress > 0 ? (
                <Text color={theme.warn}>{`${glyphs.running} ${plan.inProgress}`}</Text>
              ) : null}
              {plan.inProgress > 0 && (plan.open > 0 || plan.done > 0) ? ' ' : ''}
              {plan.open > 0 ? <Text dimColor>{`${glyphs.pending} ${plan.open}`}</Text> : null}
              {plan.open > 0 && plan.done > 0 ? ' ' : ''}
              {plan.done > 0 ? (
                <Text color={theme.success}>{`${glyphs.success} ${plan.done}`}</Text>
              ) : null}
            </>
          );
          const lead = <Text color={theme.accent}>{icon(STATUSLINE_ICONS.plan, isNoColor)}</Text>;
          return entry('plan', 'plan', p, [
            <Text>
              {lead}
              {counts}
              {plan.scope ? <Text dimColor> [{plan.scope}]</Text> : null}
            </Text>,
            <Text>
              {lead}
              {counts}
            </Text>,
            <Text color={theme.accent}>
              {`${STATUSLINE_ICONS.plan}${plan.inProgress + plan.open}`}
            </Text>,
          ]);
        })()
      : null,
    hasTaskActivity && tasks && showChip('tasks')
      ? (() => {
          if (isNoColor)
            return textProgress(
              p,
              'tasks',
              tasks.completed,
              tasks.inProgress,
              tasks.pending,
              tasks.scope,
              tasks.failed,
              tasks.blocked,
            );
          const counts = (
            <>
              {tasks.inProgress > 0 ? (
                <Text color={theme.warn}>{`${glyphs.running} ${tasks.inProgress}`}</Text>
              ) : null}
              {tasks.inProgress > 0 && (tasks.pending > 0 || tasks.blocked > 0) ? ' ' : ''}
              {tasks.pending > 0 ? (
                <Text dimColor>{`${glyphs.pending} ${tasks.pending}`}</Text>
              ) : null}
              {tasks.pending > 0 && tasks.blocked > 0 ? ' ' : ''}
              {tasks.blocked > 0 ? (
                <Text color={theme.error}>{`${glyphs.warning} ${tasks.blocked}`}</Text>
              ) : null}
              {(tasks.pending > 0 || tasks.blocked > 0) && (tasks.completed > 0 || tasks.failed > 0)
                ? ' '
                : ''}
              {tasks.completed > 0 ? (
                <Text color={theme.success}>{`${glyphs.success} ${tasks.completed}`}</Text>
              ) : null}
              {tasks.completed > 0 && tasks.failed > 0 ? ' ' : ''}
              {tasks.failed > 0 ? (
                <Text color={theme.error}>{`${glyphs.failure} ${tasks.failed}`}</Text>
              ) : null}
            </>
          );
          const lead = (
            <Text color={theme.monitor.agents}>{icon(STATUSLINE_ICONS.tasks, isNoColor)}</Text>
          );
          return entry('tasks', 'tasks', p, [
            <Text>
              {lead}
              {counts}
              {tasks.scope ? <Text dimColor> [{tasks.scope}]</Text> : null}
            </Text>,
            <Text>
              {lead}
              {counts}
            </Text>,
            <Text color={theme.monitor.agents}>
              {`${STATUSLINE_ICONS.tasks}${tasks.inProgress + tasks.pending}`}
            </Text>,
          ]);
        })()
      : null,
  ]);
}
