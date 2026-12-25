import {
  type GoalDeliveryReview,
  mergeGoalDelivery,
  type PhaseGraph,
  type PhaseStore,
  reviewGoalDelivery,
} from '@wrongstack/goal';
import { toErrorMessage } from '@wrongstack/core/utils';

/**
 * The yes/no question of the terminal. It takes keys only: no command text, no
 * flag and no suggestion of the agent can answer it, and without a terminal it
 * answers no. That makes a yes the word of a person.
 */
type Confirm = (question: string, defaultYes?: boolean) => Promise<boolean | null>;

function formatReview(review: GoalDeliveryReview, commits: number, files: number): string {
  const sum = (key: 'insertions' | 'deletions') =>
    review.files.reduce((total, file) => total + file[key], 0);
  const list = (rows: string[], max: number) => [
    ...rows.slice(0, max).map((row) => `    ${row}`),
    ...(rows.length > max ? [`    … and ${rows.length - max} more`] : []),
  ];
  return [
    `${review.title} [${review.goalId}]`,
    `  ${review.branch} → ${review.base}`,
    `  Commits: ${review.commits.length}`,
    ...list(review.commits, commits),
    `  Files: ${review.files.length} (+${sum('insertions')} -${sum('deletions')})`,
    ...list(
      review.files.map((file) => `${file.path} (+${file.insertions} -${file.deletions})`),
      files,
    ),
    ...(review.baseAhead
      ? [`  "${review.base}" has ${review.baseAhead} new commit(s) since the Goal started.`]
      : []),
    review.unchecked ? `  ⚠ Not checked: ${review.unchecked}` : '  ✓ The final check passed.',
    ...review.blockers.map((blocker) => `  ⛔ ${blocker}`),
  ].join('\n');
}

async function findGoal(store: PhaseStore, query: string): Promise<PhaseGraph | string> {
  const goals = await store.listGoals();
  const found = query
    ? goals.filter((goal) => goal.id === query || goal.id.startsWith(query))
    : goals.filter((goal) => goal.status === 'completed' && !goal.delivery).slice(0, 1);
  if (found.length > 1) return 'Goal id is ambiguous; use the full id from `/goals`.';
  const graph = found[0] && (await store.load(found[0].id));
  if (graph) return graph;
  return query
    ? `Goal not found: ${query}. See \`/goals\` for the ids.`
    : 'No finished Goal is waiting to be merged. See `/goals`.';
}

async function merge(
  store: PhaseStore,
  projectRoot: string,
  graph: PhaseGraph,
  review: GoalDeliveryReview,
  confirm: Confirm,
): Promise<string> {
  const short = formatReview(review, 5, 8);
  const agreed = await confirm(
    review.unchecked
      ? `${short}\n\nNo check covers this result. Squash it into "${review.base}" unchecked?`
      : `${short}\n\nSquash it into "${review.base}"? The combined result is checked first, which takes as long as your tests. Your folder changes only if it passes.`,
    false,
  );
  if (agreed !== true) return 'Not merged.';
  const options = { projectRoot, store, graph, review };
  let result = await mergeGoalDelivery({ ...options, allowUnchecked: Boolean(review.unchecked) });
  if (!result.ok && result.unchecked) {
    const { reason } = result;
    const anyway = await confirm(
      `The combined result could not be checked: ${reason}\n\nMerge it into "${review.base}" unchecked?`,
      false,
    );
    if (anyway !== true) return `Not merged; your folder is unchanged. ${reason}`;
    result = await mergeGoalDelivery({
      ...options,
      allowUnchecked: true,
      // Same tips, same tree: a second run would only wait for the same answer.
      verify: async () => ({ ok: true, skipped: true, note: reason }),
    });
  }
  if (!result.ok) {
    const files = result.conflictFiles?.map((file) => `\n    ${file}`).join('') ?? '';
    return `⚠ Not merged; your folder is unchanged. ${result.reason}${files}`;
  }
  const notes = result.check.note ? `\n⚠ ${result.check.note}` : '';
  return `✓ Merged "${graph.title}" into "${result.base}"${result.sha ? ` as ${result.sha.slice(0, 10)}` : ''}.${notes}\nThe Goal checkout is kept; \`/worktree clean\` removes merged ones.`;
}

/**
 * `/goal review [id]` and `/goal merge [id]`. Undefined when the words are a
 * mission text instead, such as `/goal merge the two parsers`.
 */
export async function runGoalDelivery(
  store: PhaseStore,
  projectRoot: string,
  command: string,
  rest: readonly string[],
  confirm: Confirm | undefined,
): Promise<string | undefined> {
  if ((command !== 'review' && command !== 'merge') || rest.length > 1) return undefined;
  try {
    const graph = await findGoal(store, rest[0] ?? '');
    if (typeof graph === 'string') return graph;
    const review = await reviewGoalDelivery(projectRoot, graph, await store.goalRunOwner(graph));
    const text = formatReview(review, 10, 20);
    if (review.blockers.length) return text;
    if (command === 'review') return `${text}\n\nTo merge it: /goal merge ${graph.id}`;
    if (!confirm) return `${text}\n\nA merge needs your answer in an interactive terminal.`;
    return await merge(store, projectRoot, graph, review, confirm);
  } catch (err) {
    return `⚠ ${toErrorMessage(err)}`;
  }
}
