import { expect, it } from 'vitest';
import { AgentMonitorService } from '../src/agent-monitor.js';
import { rosterSummaryFromConfigs } from '../src/director-prompts.js';

it('_formatToolUse preserves UTF-16 at the 159-unit boundary (F4235)', async () => {
  const render = async (x: string) =>
    AgentMonitorService.prototype['_formatToolUse']('read', x).split('\n')[0]!;
  const prefix = 'a'.repeat(158);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('_capTimelineText preserves UTF-16 at the 79-unit boundary (F4236)', async () => {
  const render = async (x: string) => AgentMonitorService.prototype['_capTimelineText'](x, 80);
  const prefix = 'a'.repeat(78);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('rosterSummaryFromConfigs preserves UTF-16 at the 149-unit boundary (F4237)', async () => {
  const render = async (x: string) =>
    rosterSummaryFromConfigs({ a: { name: 'a', prompt: x } } as never);
  const prefix = 'a'.repeat(148);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
