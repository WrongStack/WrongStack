import type { ChatStep, StepVerb } from './chat-steps-model';

export type ToolStep = Extract<ChatStep, { kind: 'tool' }>;

/** One line of a turn's steps: a step of its own, or a run of quick look-ups folded together. */
export type ChatStepItem =
  | { kind: 'step'; step: ChatStep }
  | { kind: 'group'; id: string; verb: GroupVerb; steps: ToolStep[] };

export type GroupVerb = Extract<StepVerb, 'read' | 'searched' | 'listed'>;
const GROUPABLE = new Set<StepVerb>(['read', 'searched', 'listed']);

/** A look-up that may sit in a closed group: it finished, so nothing in it needs attention. */
function foldable(step: ChatStep): step is ToolStep & { verb: GroupVerb } {
  return (
    step.kind === 'tool' &&
    GROUPABLE.has(step.verb) &&
    (step.row.status === 'done' || step.row.status === 'info')
  );
}

/**
 * Folds consecutive finished reads, searches or listings of the same agent into one line, so
 * a turn that read nine files shows "Read 9 files" instead of nine identical rows. A failed or
 * running call never folds, and a group keeps its first call's id, so its disclosure survives
 * the group growing in a live turn.
 */
export function groupChatSteps(steps: readonly ChatStep[], fold = true): ChatStepItem[] {
  if (!fold) return steps.map((step) => ({ kind: 'step', step }));
  const items: ChatStepItem[] = [];
  let run: ToolStep[] = [];
  const flush = () => {
    const [first] = run;
    if (run.length > 1 && first?.kind === 'tool')
      items.push({ kind: 'group', id: first.row.id, verb: first.verb as GroupVerb, steps: run });
    else if (first) items.push({ kind: 'step', step: first });
    run = [];
  };
  for (const step of steps) {
    const previous = run[0];
    if (
      foldable(step) &&
      (!previous || (previous.verb === step.verb && previous.row.agent === step.row.agent))
    ) {
      run.push(step);
      continue;
    }
    flush();
    if (foldable(step)) run.push(step);
    else items.push({ kind: 'step', step });
  }
  flush();
  return items;
}

/** A path's file name and the folder before it ("src/ui/" + "a.ts"). */
export function pathParts(path: string): { folder: string; name: string } {
  const index = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return index < 0
    ? { folder: '', name: path }
    : { folder: path.slice(0, index + 1), name: path.slice(index + 1) };
}

/**
 * A failed call's error lines, readable without opening the row: the first ones, or the last
 * for a command, whose error follows its banner and progress output.
 */
export function errorExcerpt(output: string | undefined, lines = 3, fromEnd = false): string {
  if (!output) return '';
  const all = output
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim());
  const kept = fromEnd ? all.slice(-lines) : all.slice(0, lines);
  return kept.map((line) => (line.length > 200 ? `${line.slice(0, 199)}…` : line)).join('\n');
}
