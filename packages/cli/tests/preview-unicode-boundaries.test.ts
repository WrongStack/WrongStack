import { expect, it } from 'vitest';
import { formatSageShow } from '../src/slash-commands/memory-formatters.js';
import { formatSddStatusView, formatTaskListView } from '../src/slash-commands/sdd-format.js';
import { fmtTaskResultLine } from '../src/utils.js';

it('formatSageShow preserves UTF-16 at the 120-unit boundary (F4231)', async () => {
  const render = async (x: string) =>
    formatSageShow({ byStatus: {}, byKind: {}, total: 1, edges: 0 } as never, [
      { tags: [], text: x, id: 'a', kind: 'note', status: 'active' } as never,
    ]);
  const prefix = 'a'.repeat(119);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('formatTaskListView preserves UTF-16 at the 35-unit boundary (F4232)', async () => {
  const render = async (x: string) =>
    formatTaskListView(
      [{ priority: 'high', title: x, status: 'pending' } as never],
      {} as never,
      'executing',
      () => '',
      () => '',
    );
  const prefix = 'a'.repeat(34);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('formatSddStatusView preserves UTF-16 at the 41-unit boundary (F4233)', async () => {
  const render = async (x: string) =>
    formatSddStatusView(
      {
        id: 's',
        title: 't',
        phase: 'spec_review',
        questionCount: 1,
        spec: { title: 't', requirements: [{ priority: 'high', description: x }] },
      } as never,
      null,
      null,
      0,
      0,
      () => '',
      () => '',
    );
  const prefix = 'a'.repeat(40);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('fmtTaskResultLine preserves UTF-16 at the 80-unit boundary (F4234)', async () => {
  const render = async (x: string) =>
    fmtTaskResultLine(
      { status: 'failed', error: x, iterations: 1, toolCalls: 1, durationMs: 0 },
      { green: (s) => s, red: (s) => s, yellow: (s) => s, dim: (s) => s },
    ).tail;
  const prefix = 'a'.repeat(79);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
