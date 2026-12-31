import { expect, it } from 'vitest';
import { toMemoryLifecycleItem } from '../src/stores/memory-lifecycle-store.js';

it('shortNode preserves UTF-16 at the 23-unit boundary (F4288)', async () => {
  const render = async (x: string) =>
    toMemoryLifecycleItem(
      { event: 'memory.graph_edge_added', from: 'mem:' + x, to: 'mem:b' },
      new Date(0),
    )!.label;
  const prefix = 'a'.repeat(22);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
