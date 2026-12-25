import {
  type DesktopCommandContext,
  type DesktopCommandOutcome,
  HANDLED,
  reason,
  refused,
} from './desktop-command-context';

const USAGE =
  'Use /goal, /goal start <title>, /goal set <mission>, /goal pause|resume|stop|clear|refine|save, or /goal load <name> [--resume].';

/**
 * Sends a goal request and opens the goals page, which reports the outcome as the engine
 * broadcasts it: goal runs and the project mission answer no single request.
 */
function sendGoal(
  context: DesktopCommandContext,
  type: string,
  payload: Record<string, unknown>,
  done: string,
): DesktopCommandOutcome {
  void context.send(type, payload).then(
    () => context.notify(done),
    (error) => context.fail(reason(error)),
  );
  context.navigate({ page: 'goals' });
  return HANDLED;
}

/**
 * `/goal` as the WebUI routes it: the project mission (set, pause, resume, clear, refine) and
 * goal runs (start, pause, resume, stop, save, load). Pause, resume and stop act on the running
 * goal when there is one, and on the mission otherwise.
 */
export function runGoal(argument: string, context: DesktopCommandContext): DesktopCommandOutcome {
  const [sub = '', ...rest] = argument.split(/\s+/).filter(Boolean);
  const subcommand = sub.toLowerCase();
  const words = rest.join(' ').trim();
  switch (subcommand) {
    case '':
    case 'list':
    case 'status':
    case 'journal':
      context.navigate({ page: 'goals' });
      return HANDLED;
    case 'review':
    case 'merge':
    case 'pr':
      // Typed text can be a suggestion of the model: it opens the page, and never merges or publishes.
      if (rest.length > 1)
        return sendGoal(context, 'goal-state.set', { goal: argument }, 'Project mission set.');
      context.navigate({ page: 'goals' });
      return HANDLED;
    case 'start':
      if (!words) return refused('Use /goal start <title>.');
      return sendGoal(
        context,
        'goal.start',
        { goalId: crypto.randomUUID(), title: words, autonomous: true },
        `Goal “${words}” submitted; the engine is planning it.`,
      );
    case 'set':
    case 'new':
      if (!words) return refused('Use /goal set <mission>.');
      return sendGoal(context, 'goal-state.set', { goal: words }, 'Project mission set.');
    case 'clear':
      return sendGoal(context, 'goal-state.clear', {}, 'Project mission cleared.');
    case 'refine':
      return sendGoal(context, 'goal-state.refine', {}, 'Refining the project mission.');
    case 'pause':
    case 'resume':
    case 'stop':
    case 'save': {
      const eligible = {
        pause: ['running'],
        resume: ['paused', 'stopped', 'failed'],
        stop: ['running', 'paused'],
        save: ['running', 'paused', 'stopped', 'failed', 'completed'],
      }[subcommand];
      const targets = Object.entries(context.state.goalStates).filter(([, goal]) =>
        eligible.includes(String(goal['status'])),
      );
      if (!words && targets.length > 1)
        return refused('Multiple Goals match. Specify the Goal ID.');
      const goalId = words || targets[0]?.[0];
      if (goalId) {
        if (!/^[a-zA-Z0-9_-]{1,200}$/.test(goalId)) return refused('Specify one Goal ID.');
        return sendGoal(
          context,
          'goal.' + subcommand,
          { goalId },
          'Goal ' + subcommand + ' requested.',
        );
      }
      if (subcommand === 'pause' || subcommand === 'resume')
        return sendGoal(
          context,
          'goal-state.' + subcommand,
          {},
          'Project mission ' + subcommand + ' requested.',
        );
      return refused('No matching Goal. Specify the Goal ID.');
    }
    case 'load': {
      const resume = rest.includes('--resume');
      const query = rest.filter((part) => part !== '--resume').join(' ');
      if (!query) return refused('Use /goal load <name> [--resume].');
      return sendGoal(context, 'goal.load', { query, resume }, `Loading goal “${query}”.`);
    }
    default:
      if (/^[a-z-]+$/.test(subcommand) && rest.length === 0) return refused(USAGE);
      return sendGoal(context, 'goal-state.set', { goal: argument }, 'Project mission set.');
  }
}
