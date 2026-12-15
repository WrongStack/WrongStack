// Advice goes straight into a model turn. Only name shipped workflows here;
// repository descriptions remain data returned by explicit library searches.
const workflows = [
  {
    id: 'flaky-test-hunt',
    signals: [/\b(flaky|flakiness|intermittent|sporadic)\b/, /\btests?\b/],
    reason: 'Repeat a test to distinguish an intermittent failure from a consistent one.',
  },
  {
    id: 'make-it-pass',
    signals: [
      /\b(fix|repair|resolve|debug)\b/,
      /\b(failures?|failing|failed|broken|errors?)\b/,
      /\b(tests?|build|lint|ci|typecheck|type check)\b/,
    ],
    reason: 'Run the failing command, fix the cause and rerun it with a retry limit.',
  },
  {
    id: 'test-gap',
    signals: [
      /\b(add|write|improve|increase|close|cover)\b/,
      /\b(test coverage|missing tests?|test gaps?|untested|coverage gaps?)\b/,
    ],
    reason: 'Find uncovered behavior and add tests for it.',
  },
  {
    id: 'safe-refactor',
    signals: [
      /\brefactor\b/,
      /\b(behaviou?r|preserve|safely|unchanged|regressions?|checks?|tests?)\b/,
    ],
    reason: 'Run checks before and after the refactor to catch behavior changes.',
  },
  {
    id: 'dependency-upgrade',
    signals: [/\b(upgrade|bump|update)\b/, /\b(dependency|package version)\b/],
    reason: 'Upgrade a dependency, adapt the code and verify the change.',
  },
  {
    id: 'release-notes',
    signals: [/\b(draft|write|prepare|generate|create)\b/, /\brelease notes\b/],
    reason: 'Draft notes from commits and ask before adding them to the changelog.',
  },
  {
    id: 'docs-refresh',
    signals: [
      /\b(update|refresh|sync)\b/,
      /\b(docs|documentation)\b/,
      /\b(changes?|diff|branch|commits?)\b/,
    ],
    reason: 'Update documentation from the changes, check it and review the result.',
  },
  {
    id: 'implement-review',
    signals: [/\b(implement|build|develop)\b/, /\breview\b/],
    reason: 'Implement the change, run project checks and get an independent review.',
  },
  {
    id: 'review-gate',
    signals: [/\breview\b/, /\b(merge gate|multiple reviewers|several reviewers|before merging)\b/],
    reason: 'Combine several reviews into a single pass or block decision.',
  },
  {
    id: 'review-one',
    signals: [/\breview\b/, /\b(pull request|pr|diff|branch|code changes|staged changes)\b/],
    reason: 'Compare the change against its base with one focused reviewer.',
  },
];

export function eligibleLoomTask(task: string): string | undefined {
  const text = task.trim().toLowerCase().replace(/\s+/g, ' ');
  if (
    !text ||
    text.length > 600 ||
    text.startsWith('/') ||
    /^(?:what|why|how|explain|describe|where|when)\b/.test(text) ||
    /\b(?:do not|don['’]t|never|avoid|skip|no loom|without (?:using )?loom|read.only|advice only|just explain)\b/.test(
      text,
    )
  )
    return;
  return text;
}

export function recommendLoomWorkflow(task: string): { ref: string; reason: string } | undefined {
  const text = eligibleLoomTask(task);
  if (!text) return;
  const match = workflows.find((rule) => rule.signals.every((pattern) => pattern.test(text)));
  return match ? { ref: `bundled:${match.id}`, reason: match.reason } : undefined;
}
