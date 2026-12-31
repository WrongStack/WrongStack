import { expect, it } from 'vitest';
import { text, toGitHubLabels } from '../src/server/github-client.js';
import { safeReport } from '../src/server/loom-agent-views.js';
import { capValue } from '../src/server/loom-host.js';
import { rosterPromptSummary } from '../src/server/roster-summary.js';

it('text preserves UTF-16 at the 500-unit boundary (F4261)', async () => {
  const render = async (x: string) => text(x);
  const prefix = 'a'.repeat(499);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('toGitHubLabels preserves UTF-16 at the 100-unit boundary (F4262)', async () => {
  const render = async (x: string) => toGitHubLabels([{ name: x }])[0]!.name;
  const prefix = 'a'.repeat(99);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('safeReport preserves UTF-16 at the 14999-unit boundary (F4263)', async () => {
  const render = async (x: string) => (safeReport(x) as { preview: string }).preview;
  const prefix = 'a'.repeat(14998);
  const result = await render(prefix + '🚀' + 'z'.repeat(1200));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('capValue preserves UTF-16 at the 4000-unit boundary (F4264)', async () => {
  const render = async (x: string) => String(capValue(x));
  const prefix = 'a'.repeat(3999);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('rosterPromptSummary preserves UTF-16 at the 280-unit boundary (F4265)', async () => {
  const render = async (x: string) => rosterPromptSummary(x);
  const prefix = 'a'.repeat(279);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
