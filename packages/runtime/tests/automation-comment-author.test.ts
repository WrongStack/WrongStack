import { describe, expect, it } from 'vitest';
import { evaluateGitHubFilters } from '../src/automation/github-filters.js';

const commentBy = (association?: unknown) => ({
  issue: { number: 1 },
  comment: { body: '@wrongstack fix this', author_association: association },
  sender: { type: 'User', login: 'someone' },
});

describe('GitHub comment triggers only listen to people with access (F3400)', () => {
  it.each(['OWNER', 'MEMBER', 'COLLABORATOR'])('accepts a comment by %s', (association) => {
    expect(evaluateGitHubFilters(undefined, commentBy(association)).matches).toBe(true);
    expect(evaluateGitHubFilters({ mention: '@wrongstack' }, commentBy(association)).matches).toBe(
      true,
    );
  });

  it.each(['NONE', 'CONTRIBUTOR', 'FIRST_TIMER', undefined, {}])(
    'ignores a comment by %s',
    (association) => {
      for (const filters of [undefined, {}, { mention: '@wrongstack' }]) {
        expect(evaluateGitHubFilters(filters, commentBy(association))).toEqual({
          matches: false,
          reasons: ['commenter'],
        });
      }
    },
  );

  it('applies to pull request reviews too', () => {
    const review = (association: string) => ({
      pull_request: { number: 1 },
      review: { body: 'please change', author_association: association },
    });
    expect(evaluateGitHubFilters(undefined, review('NONE')).reasons).toEqual(['commenter']);
    expect(evaluateGitHubFilters(undefined, review('MEMBER')).matches).toBe(true);
  });

  it('accepts everyone when the job says so, and keeps its other conditions', () => {
    expect(evaluateGitHubFilters({ anyCommenter: true }, commentBy('NONE')).matches).toBe(true);
    expect(
      evaluateGitHubFilters({ anyCommenter: true, label: 'agent' }, commentBy('NONE')).reasons,
    ).toEqual(['label']);
    expect(() =>
      evaluateGitHubFilters({ anyCommenter: 'yes' as unknown as boolean }, commentBy('NONE')),
    ).toThrow('Invalid GitHub anyCommenter filter');
  });

  it('leaves events without a comment alone', () => {
    expect(evaluateGitHubFilters(undefined, { pull_request: { number: 1 } }).matches).toBe(true);
    expect(evaluateGitHubFilters({}, { ref: 'refs/heads/main' }).matches).toBe(true);
  });
});
