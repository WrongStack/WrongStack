import assert from 'node:assert/strict';

// Offline gh boundary: no fallback to a real command, even for unexpected calls.
export function fixture() {
  const head = 'a'.repeat(40);
  const pulls = 'repos/WrongStack/WrongStack/pulls';
  let views = 0;
  return async (...args) => {
    if (args[0] === 'pr') {
      const number = Number(args[2]);
      views++;
      return {
        number, title: `PR ${number}`, state: 'OPEN', isDraft: number === 3,
        headRefOid: number === 4 && views > 1 ? 'c'.repeat(40) : head,
        baseRefOid: 'b'.repeat(40), baseRefName: 'main', changedFiles: 1,
        reviewDecision: number === 2 ? 'CHANGES_REQUESTED' : 'APPROVED',
        mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN',
        statusCheckRollup: [{ __typename: 'CheckRun', status: 'COMPLETED', conclusion: number === 2 ? 'FAILURE' : 'SUCCESS' }],
      };
    }
    if (args[1].startsWith(`${pulls}?`)) {
      const params = new URLSearchParams(args[1].split('?')[1]);
      return params.get('page') === '1' ? [{ number: 1 }, { number: 2 }].slice(0, Number(params.get('per_page'))) : [];
    }
    if (args[1].endsWith('/files?per_page=100')) {
      const code = args[1].includes('/2/') ? 'test.only("x", f)' : 'const x = 1;';
      return [{ filename: 'a.ts', additions: 1, deletions: 0, patch: `@@ -0,0 +7 @@\n+${code}` }];
    }
    if (args[1].endsWith('/merge')) {
      assert.deepEqual(args, ['api', `${pulls}/1/merge`, '-X', 'PUT', '-f', `sha=${head}`, '-f', 'merge_method=squash']);
      return { merged: true };
    }
    assert.deepEqual(args, ['api', `${pulls}/2/reviews`, '-X', 'POST', '-f', `commit_id=${head}`, '-f', 'event=COMMENT', '-f', 'body=Remove test.only']);
    return { state: 'COMMENTED', commit_id: head };
  };
}
