import { expect, it } from 'vitest';
import { buildFleetPulseBlock } from '../src/core/fleet-pulse.js';
import { enqueueSessionNote } from '../src/core/session-notes.js';
import { renderDomainGlossary } from '../src/core/system-prompt-glossary.js';
import { parseIncomingAttachments } from '../src/utils/incoming-images.js';
import { validateAgainstSchema } from '../src/utils/json-schema-validate.js';

it('peerLine preserves UTF-16 at the 60-unit boundary (F4274)', async () => {
  const render = async (x: string) =>
    buildFleetPulseBlock(
      [{ agentId: 'a', name: 'a', online: true, status: 'running', currentTask: x } as never],
      { selfId: 'leader' } as never,
    )!.text;
  const prefix = 'a'.repeat(59);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('clipBody preserves UTF-16 at the 2000-unit boundary (F4275)', async () => {
  const render = async (x: string) => {
    const ctx = { meta: {} } as never;
    enqueueSessionNote(ctx, { kind: 'note', from: 'a', body: x } as never);
    return (await import('../src/core/session-notes.js')).consumeSessionNotes(ctx)[0]!.body;
  };
  const prefix = 'a'.repeat(1999);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('renderDomainGlossary preserves UTF-16 at the 80-unit boundary (F4276)', async () => {
  const render = async (x: string) =>
    (await renderDomainGlossary(
      { projectRoot: '/r' } as never,
      { list: async () => [{ text: 'Term — ' + x, tags: ['domain-term'] }] } as never,
    ))!;
  const prefix = 'a'.repeat(79);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('parseIncomingAttachments preserves UTF-16 at the 200-unit boundary (F4277)', async () => {
  const render = async (x: string) =>
    parseIncomingAttachments([
      { mediaType: 'application/pdf', name: x, data: 'JVBERi0xLjQKJSVFT0Y=' },
    ]).pdfs[0]!.name;
  const prefix = 'a'.repeat(199);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('previewValue preserves UTF-16 at the 79-unit boundary (F4278)', async () => {
  const render = async (x: string) =>
    validateAgainstSchema(x, { type: 'number' }).errors[0]!.message;
  const prefix = 'a'.repeat(78);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
