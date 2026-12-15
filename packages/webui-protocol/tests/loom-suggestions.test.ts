import { describe, expect, it } from 'vitest';
import { eligibleLoomTask, recommendLoomWorkflow } from '../src/loom-suggestions.js';

describe('loom workflow suggestions', () => {
  it.each([
    ['Investigate intermittent parser test failures.', 'flaky-test-hunt'],
    ['Fix the failing parser tests.', 'make-it-pass'],
    ['Add missing tests for the parser.', 'test-gap'],
    ['Refactor the parser without changing behavior.', 'safe-refactor'],
    ['Upgrade the zod dependency.', 'dependency-upgrade'],
    ['Draft release notes for this version.', 'release-notes'],
    ['Update the docs from this branch.', 'docs-refresh'],
    ['Implement CSV import and get a review.', 'implement-review'],
    ['Review this with several reviewers.', 'review-gate'],
    ['Review my pull request.', 'review-one'],
  ])('suggests a bundled workflow for %j', (task, id) => {
    expect(recommendLoomWorkflow(task)).toEqual({
      ref: `bundled:${id}`,
      reason: expect.any(String),
    });
  });

  it('normalizes case and whitespace in an eligible task', () => {
    expect(eligibleLoomTask('  Fix\n the   Parser ')).toBe('fix the parser');
  });

  it.each([
    '',
    '   ',
    '/review the branch',
    'x'.repeat(601),
    'How do I fix failing tests?',
    'Fix the failing tests without Loom.',
    'Review the branch but don’t change anything.',
  ])('stays quiet for %j', (task) => {
    expect(eligibleLoomTask(task)).toBeUndefined();
    expect(recommendLoomWorkflow(task)).toBeUndefined();
  });

  it('returns nothing when no workflow matches', () => {
    expect(recommendLoomWorkflow('Rename this variable.')).toBeUndefined();
  });
});
