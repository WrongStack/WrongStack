import { expect, it } from 'vitest';
import { decideReviewedTask } from '../src/task-review.js';

it('decideReviewedTask preserves UTF-16 at the 4000-unit boundary (F4282)', async () => {
  const render = async (x: string) => {
    let result = '';
    decideReviewedTask(
      {
        getNode: () => ({ status: 'review' }),
        patchMetadata: (_: string, m: { reviewNote: string }) => {
          result = m.reviewNote;
        },
        updateNodeStatus: () => {},
      } as never,
      'a',
      'send_back',
      x,
    );
    return result;
  };
  const prefix = 'a'.repeat(3999);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
