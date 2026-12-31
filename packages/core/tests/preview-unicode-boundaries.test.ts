import { expect, it } from 'vitest';
import { buildLiveNextStepsGateBlock } from '../src/core/next-steps-gate.js';
import { renderOnlineAgents } from '../src/core/system-prompt-memory-skills.js';
import { IntelligentCompactor } from '../src/execution/intelligent-compactor.js';
import { compactText, recentTextTurns } from '../src/execution/prompt-enhancer-context.js';
import { malformedInputResult } from '../src/execution/tool-executor-results.js';
import { classifyToolError } from '../src/execution/tool-executor-support.js';
import { boundPresenceValue } from '../src/session-catalog/store-schema.js';
import { normalizeEvidenceText } from '../src/storage/consolidator-evidence.js';
import { extractInterruptedTools } from '../src/storage/session-recovery.js';
import { simplifyToolDescription } from '../src/utils/tool-description-mode.js';

it('buildLiveNextStepsGateBlock preserves UTF-16 at the 179-unit boundary (F4238)', async () => {
  const render = async (x: string) =>
    buildLiveNextStepsGateBlock({
      agentId: 'leader',
      todos: [{ content: x, id: '1', status: 'pending' }],
    } as never)!.text;
  const prefix = 'a'.repeat(178);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('renderOnlineAgents preserves UTF-16 at the 120-unit boundary (F4239)', async () => {
  const render = async (x: string) =>
    renderOnlineAgents([{ name: 'a', currentTask: x } as never], 'off' as never, undefined).text;
  const prefix = 'a'.repeat(119);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('boundedMessageText preserves UTF-16 at the 500-unit boundary (F4240)', async () => {
  const render = async (x: string) =>
    IntelligentCompactor.prototype['boundedMessageText']({ content: x } as never);
  const prefix = 'a'.repeat(499);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('boundedMessageText (blocks) preserves UTF-16 at the 500-unit boundary (F4240)', async () => {
  const render = async (x: string) =>
    IntelligentCompactor.prototype['boundedMessageText']({
      content: [{ type: 'text', text: x }],
    } as never);
  const prefix = 'a'.repeat(499);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('compactText preserves UTF-16 at the 77-unit boundary (F4241)', async () => {
  const render = async (x: string) => compactText(x, 80);
  const prefix = 'a'.repeat(76);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('recentTextTurns preserves UTF-16 at the 79-unit boundary (F4242)', async () => {
  const render = async (x: string) =>
    recentTextTurns([{ role: 'user', content: x } as never], 1, 80)[0]!.text;
  const prefix = 'a'.repeat(78);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('malformedInputResult preserves UTF-16 at the 800-unit boundary (F4243)', async () => {
  const render = async (x: string) =>
    String(
      malformedInputResult(
        { name: 'read', id: 't' } as never,
        { name: 'read', inputSchema: {} } as never,
        x,
      ).content,
    );
  const prefix = 'a'.repeat(799);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('classifyToolError preserves UTF-16 at the 100-unit boundary (F4244)', async () => {
  const render = async (x: string) => classifyToolError(new Error(x)).detail!;
  const prefix = 'a'.repeat(99);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('boundPresenceValue preserves UTF-16 at the 5988-unit boundary (F4245)', async () => {
  const render = async (x: string) => String(boundPresenceValue(x, 0));
  const prefix = 'a'.repeat(5987);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('normalizeEvidenceText preserves UTF-16 at the 400-unit boundary (F4246)', async () => {
  const render = async (x: string) => normalizeEvidenceText(x);
  const prefix = 'a'.repeat(399);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('extractInterruptedTools preserves UTF-16 at the 71-unit boundary (F4247)', async () => {
  const render = async (x: string) =>
    extractInterruptedTools({
      pendingEvents: [{ type: 'tool_use', id: 't', name: 'read', input: { a: x } }],
    } as never)[0]!.argsSummary!;
  const prefix = 'a'.repeat(70);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('simplifyToolDescription preserves UTF-16 at the 96-unit boundary (F4248)', async () => {
  const render = async (x: string) => simplifyToolDescription(x, { maxChars: 100 });
  const prefix = 'a'.repeat(95);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
