import { describe, expect, it } from 'vitest';
import { evaluateGitHubFilters } from '../src/automation/github-filters.js';

const commentBy = (association?: unknown) => ({
  issue: { number: 1 },
  comment: { body: '@wrongstack fix this', author_association: association },
  sender: { type: 'User', login: 'someone' },
});

describe('GitHub triggers only listen to people with access (F3400)', () => {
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
          reasons: ['author'],
        });
      }
    },
  );

  it('applies to pull request reviews too', () => {
    const review = (association: string) => ({
      pull_request: { number: 1 },
      review: { body: 'please change', author_association: association },
    });
    expect(evaluateGitHubFilters(undefined, review('NONE')).reasons).toEqual(['author']);
    expect(evaluateGitHubFilters(undefined, review('MEMBER')).matches).toBe(true);
  });

  it('accepts everyone when the job says so, and keeps its other conditions', () => {
    expect(evaluateGitHubFilters({ anyAuthor: true }, commentBy('NONE')).matches).toBe(true);
    expect(
      evaluateGitHubFilters({ anyAuthor: true, label: 'agent' }, commentBy('NONE')).reasons,
    ).toEqual(['label']);
    expect(() =>
      evaluateGitHubFilters({ anyAuthor: 'yes' as unknown as boolean }, commentBy('NONE')),
    ).toThrow('Invalid GitHub anyAuthor filter');
  });

  it('ignores an issue or pull request an outsider opens, until a maintainer acts on it', () => {
    const event = (kind: 'issue' | 'pull_request', association: string, sender: string) => ({
      [kind]: { number: 1, user: { login: 'author' }, author_association: association },
      sender: { login: sender },
    });
    for (const kind of ['issue', 'pull_request'] as const) {
      expect(evaluateGitHubFilters(undefined, event(kind, 'NONE', 'author')).reasons).toEqual([
        'author',
      ]);
      expect(evaluateGitHubFilters(undefined, event(kind, 'NONE', 'maintainer')).matches).toBe(
        true,
      );
      expect(evaluateGitHubFilters(undefined, event(kind, 'MEMBER', 'author')).matches).toBe(true);
    }
    // Without both names nothing says a maintainer acted.
    expect(evaluateGitHubFilters(undefined, { issue: { number: 1 } }).matches).toBe(false);
  });

  it('leaves events nobody wrote alone', () => {
    expect(evaluateGitHubFilters(undefined, { check_run: { id: 1 } }).matches).toBe(true);
    expect(evaluateGitHubFilters({}, { ref: 'refs/heads/main' }).matches).toBe(true);
  });
});
