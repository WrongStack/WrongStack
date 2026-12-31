import { expect, it } from 'vitest';
import { campusDispatches } from '../src/office/campus/campus-dispatch.js';

it('campusDispatches preserves UTF-16 at the 480-unit boundary (F4280)', async () => {
  const render = async (x: string) =>
    campusDispatches(
      { agents: [], machines: [] } as never,
      [],
      [
        {
          hookBlocked: true,
          agent: { id: 'a' },
          call: { fileTargets: [], output: x, status: 'error' },
          station: 'desk',
        } as never,
      ],
      [],
      [],
    )[0]!.detail!;
  const prefix = 'a'.repeat(479);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
