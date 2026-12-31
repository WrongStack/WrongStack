import { expect, it } from 'vitest';
import { buildTribunalReviewerTask } from '../src/tribunal/task.js';

it('intentSection preserves UTF-16 at the 6000-unit boundary (F4267)', async () => {
  const render = async (x: string) =>
    buildTribunalReviewerTask(
      {
        intent: x,
        target: { label: 't', commits: [] },
        changeset: { files: [], skipped: [], patch: '' },
        blastRadius: { references: [], symbols: [], relatedTests: [] },
      } as never,
      'export',
    );
  const prefix = 'a'.repeat(5999);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
