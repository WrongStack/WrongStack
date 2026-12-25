import { randomInt } from 'node:crypto';
import { toErrorMessage } from '@wrongstack/core/utils';
import {
  type GoalDeliveryReview,
  mergeGoalDelivery,
  type PhaseGraph,
  type PhaseStore,
  reviewGoalDelivery,
} from '@wrongstack/goal';

/** Letters and digits that are not mistaken for one another. */
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const CODE_LIFETIME_MS = 15 * 60_000;

interface Consent {
  graph: PhaseGraph;
  review: GoalDeliveryReview;
  allowUnchecked: boolean;
  expires: number;
}

/**
 * Merges need a person. A yes/no flag would not prove one: the agent can
 * suggest a command, and a suggestion can be submitted by itself. The code is
 * printed on the screen only, is new each time and works once.
 */
const consents = new Map<string, Consent>();

function issueCode(consent: Omit<Consent, 'expires'>): string {
  const now = Date.now();
  for (const [code, old] of consents)
    if (old.expires < now || old.graph.id === consent.graph.id) consents.delete(code);
  let code = '';
  while (code.length < 5) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  consents.set(code, { ...consent, expires: now + CODE_LIFETIME_MS });
  return code;
}

function formatReview(review: GoalDeliveryReview): string {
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
    ...list(review.commits, 10),
    `  Files: ${review.files.length} (+${sum('insertions')} -${sum('deletions')})`,
    ...list(
      review.files.map((file) => `${file.path} (+${file.insertions} -${file.deletions})`),
      20,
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

const uncheckedOffer = (code: string) =>
  `To merge it unchecked, type: /goal merge ${code}\nThe code works once, for 15 minutes.`;

async function review(
  store: PhaseStore,
  projectRoot: string,
  query: string,
  offer: boolean,
): Promise<string> {
  const graph = await findGoal(store, query);
  if (typeof graph === 'string') return graph;
  const found = await reviewGoalDelivery(projectRoot, graph, await store.goalRunOwner(graph));
  const text = formatReview(found);
  if (found.blockers.length) return text;
  if (!offer) return `${text}\n\nTo merge it: /goal merge ${graph.id}`;
  const code = issueCode({ graph, review: found, allowUnchecked: Boolean(found.unchecked) });
  return found.unchecked
    ? `${text}\n\nNo check covers this result. ${uncheckedOffer(code)}`
    : `${text}\n\nTo squash it into "${found.base}", type: /goal merge ${code}\nThe combined result is checked first; your folder changes only if it passes. The code works once, for 15 minutes.`;
}

async function merge(
  store: PhaseStore,
  projectRoot: string,
  code: string,
  consent: Consent,
): Promise<string> {
  consents.delete(code);
  const { graph, review: seen, allowUnchecked } = consent;
  const result = await mergeGoalDelivery({
    projectRoot,
    store,
    graph,
    review: seen,
    allowUnchecked,
  });
  if (result.ok) {
    const notes = result.check.note ? `\n⚠ ${result.check.note}` : '';
    return `✓ Merged "${graph.title}" into "${result.base}"${result.sha ? ` as ${result.sha.slice(0, 10)}` : ''}.${notes}\nThe Goal checkout is kept; \`/worktree clean\` removes merged ones.`;
  }
  const files = result.conflictFiles?.map((file) => `\n    ${file}`).join('') ?? '';
  const failed = `⚠ Not merged; your folder is unchanged. ${result.reason}${files}`;
  if (!result.unchecked) return failed;
  // The combined result gave no verdict: that is a new question for the person.
  return `${failed}\n${uncheckedOffer(issueCode({ graph, review: seen, allowUnchecked: true }))}`;
}

/**
 * `/goal review [id]` and `/goal merge [id | code]`. Undefined when the words
 * are a mission text instead, such as `/goal merge the two parsers`.
 */
export async function runGoalDelivery(
  store: PhaseStore,
  projectRoot: string,
  command: string,
  rest: readonly string[],
): Promise<string | undefined> {
  if ((command !== 'review' && command !== 'merge') || rest.length > 1) return undefined;
  const argument = rest[0] ?? '';
  try {
    if (command === 'review') return await review(store, projectRoot, argument, false);
    const consent = consents.get(argument);
    if (consent && consent.expires >= Date.now())
      return await merge(store, projectRoot, argument, consent);
    return await review(store, projectRoot, argument, true);
  } catch (err) {
    return `⚠ ${toErrorMessage(err)}`;
  }
}
