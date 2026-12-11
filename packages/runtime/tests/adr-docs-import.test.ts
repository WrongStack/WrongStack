import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Tool } from '@wrongstack/contracts/types/tool';
import { ArchitectureDecisionStore, validateDecisionContent } from '@wrongstack/core/storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildAdrCommand } from '../src/portable-commands/adr.js';
import {
  ADR_DOCS_IMPORT_MAX_BYTES,
  type AdrDocsImportPlan,
  parseAdrMarkdown,
} from '../src/portable-commands/adr-docs-import.js';

const HANDWRITTEN = [
  '# Architecture Decision Record — 007: Keep the cache local',
  '',
  '| Field | Value |',
  '|---|---|',
  '| **Date** | 2026-05-20 |',
  '| **Status** | Accepted (audit predictions confirmed) |',
  '',
  '## Context',
  '',
  'Cold starts fetch every catalog.',
  '',
  '```md',
  '## Decision',
  'This heading is inside a code block and must not start a section.',
  '```',
  '',
  '## Decision',
  '',
  'Persist catalogs under the profile.',
  '',
  '## Reasons',
  '',
  'Because it is faster.',
  '',
  '## Options considered',
  '',
  '### Option A — Fetch every time',
  '',
  '- Simple',
  '- Slow',
  '',
  '### Option B — Persist',
  '',
  'Faster, possibly stale.',
  '',
  '## Consequences',
  '',
  '### Positive',
  '',
  '- Faster start',
  '',
  '### Negative',
  '',
  '- Stale for a day',
  '',
  '## When to Re-evaluate',
  '',
  'When catalogs change hourly.',
  '',
  '## Enforcement',
  '',
  '- Never block the first prompt on a fetch.',
  '',
].join('\n');

describe('/adr docs-import', () => {
  let dir: string;
  let root: string;
  const docs = (...parts: string[]) => path.join(root, 'docs', 'adr', ...parts);

  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'adr-import-'));
    vi.stubEnv('WRONGSTACK_HOME', path.join(dir, 'home'));
    root = path.join(dir, 'project');
    mkdirSync(docs(), { recursive: true });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });
  const json = async (command: ReturnType<typeof buildAdrCommand>, args: string) =>
    JSON.parse((await command.run(args))!.message!) as AdrDocsImportPlan;

  it('reads a hand-written ADR into a valid proposal and reports what stays only in the file', () => {
    const parsed = parseAdrMarkdown(HANDWRITTEN.replace(/\n/g, '\r\n'), 'docs/adr/adr-007.md');
    expect(parsed.reason).toBeUndefined();
    const proposal = parsed.proposal!;
    expect(() => validateDecisionContent(proposal)).not.toThrow();
    expect(proposal.title).toBe('Keep the cache local');
    expect(parsed.documentedStatus).toBe('Accepted (audit predictions confirmed)');
    // The code block's heading is part of the context, not a second Decision section.
    expect(proposal.context).toContain('inside a code block');
    expect(proposal.context).toMatch(
      /^Imported from `docs\/adr\/adr-007\.md` \(the file says: Accepted/,
    );
    expect(proposal.decision).toBe('Persist catalogs under the profile.');
    expect(proposal.alternatives).toEqual([
      'Option A — Fetch every time: - Simple\n- Slow',
      'Option B — Persist: Faster, possibly stale.',
    ]);
    expect(proposal.consequences).toEqual(['Positive: Faster start', 'Negative: Stale for a day']);
    expect(proposal.constraints).toEqual(['Never block the first prompt on a fetch.']);
    expect(proposal.revisitWhen).toBe('When catalogs change hourly.');
    expect(parsed.dropped).toEqual(['Reasons']);
    expect(parsed.truncated).toEqual([]);
  });

  it('keeps a fenced example out of the lists it copies, because code is not a decision', () => {
    const doc = [
      '# ADR 12: Choose storage',
      '',
      '## Context',
      '',
      'Cold starts hurt.',
      '',
      '## Decision',
      '',
      'Persist the catalog locally.',
      '',
      '## Alternatives considered',
      '',
      '```yaml',
      '- Postgres',
      '- MySQL',
      '```',
      '',
      '- A JSON file',
      '',
      '## Consequences',
      '',
      '```sh',
      '1. run the migration',
      '2. restart',
      '```',
      '',
      '- Cold start drops',
      '',
      '## Constraints',
      '',
      '```md',
      '* not a rule',
      '```',
      '',
    ].join('\n');
    const parsed = parseAdrMarkdown(doc, 'docs/adr/adr-012.md');
    expect(parsed.proposal!.alternatives).toEqual(['A JSON file']);
    expect(parsed.proposal!.consequences).toEqual(['Cold start drops']);
    // A section holding only a fenced example keeps it whole instead of dropping it.
    expect(parsed.proposal!.constraints).toEqual(['```md\n* not a rule\n```']);
    const plain = doc.replace(/```(?:yaml|sh|md)\n/g, '').replace(/```\n/g, '');
    expect(parseAdrMarkdown(plain, 'docs/adr/adr-012.md').proposal!.alternatives).toEqual([
      'Postgres',
      'MySQL',
      'A JSON file',
    ]);
  });

  it('shortens a long decision with a pointer to the file and skips a file without one', () => {
    const long = HANDWRITTEN.replace(
      'Persist catalogs under the profile.',
      'Persist catalogs. '.repeat(400),
    );
    const parsed = parseAdrMarkdown(long, 'docs/adr/long.md');
    expect(parsed.truncated).toContain('decision');
    expect(parsed.proposal!.decision.length).toBeLessThanOrEqual(3000);
    expect(parsed.proposal!.decision).toMatch(/… \(continues in docs\/adr\/long\.md\)$/);
    expect(parseAdrMarkdown('# Notes\n\n## Context\n\nOnly context.\n', 'x.md').reason).toMatch(
      /Decision/,
    );
  });

  it('names the headings it could not match, so another language does not read as a missing section', () => {
    const localized = parseAdrMarkdown(
      '# Önbellek yerel kalsın\n\n## Bağlam\n\nSoğuk başlangıç.\n\n## Karar\n\nKatalog yerelde.\n',
      'docs/adr/adr-009.md',
    );
    expect(localized.proposal).toBeUndefined();
    expect(localized.dropped).toEqual(['Bağlam', 'Karar']);
    expect(localized.reason).toBe(
      'Needs a "## Context" and a "## Decision" section. No heading was recognized as "## Context" or "## Decision"; section names are matched in English only (found: "Bağlam", "Karar").',
    );
    // With no headings at all there is nothing to name: the reason stays the short one.
    expect(parseAdrMarkdown('# Notes\n\nJust prose.\n', 'x.md').reason).toBe(
      'Needs a "## Context" and a "## Decision" section.',
    );
    // Only the section that is missing is named.
    expect(
      parseAdrMarkdown('# Notes\n\n## Context\n\nx\n\n## Karar\n\ny\n', 'x.md').reason,
    ).toContain('No heading was recognized as "## Decision";');
  });

  it('proposes each file once, never accepts, and leaves generated, index and oversized files out', async () => {
    writeFileSync(docs('adr-007-cache.md'), HANDWRITTEN);
    writeFileSync(docs('README.md'), '# Index\n\n## Context\n\nx\n\n## Decision\n\ny\n');
    writeFileSync(docs('adr-0123abcd-generated.md'), '<!-- wrongstack-adr id=ADR-1 -->\n# G\n');
    writeFileSync(docs('notes.md'), '# Notes\n\nNo sections.\n');
    writeFileSync(docs('huge.md'), `# Huge\n\n${'x'.repeat(ADR_DOCS_IMPORT_MAX_BYTES)}`);
    const command = buildAdrCommand({ projectRoot: root });
    const store = new ArchitectureDecisionStore(root);

    const preview = await json(command, 'docs-import-preview-json');
    expect(preview.files.map((file) => [file.path, file.action])).toEqual([
      ['docs/adr/adr-007-cache.md', 'import'],
      ['docs/adr/huge.md', 'skipped'],
      ['docs/adr/notes.md', 'skipped'],
    ]);
    expect(store.list()).toEqual([]);

    const done = await json(command, 'docs-import-json');
    const proposed = done.files.find((file) => file.action === 'proposed')!;
    const record = store.get(proposed.id!)!;
    expect(record.status).toBe('proposed');
    expect(record.proposedBy).toBe('user:docs-import:docs/adr/adr-007-cache.md');

    // A revision by someone else changes the current proposer; the import still happens once.
    store.revise(
      record.id,
      record.revision,
      record.contentHash,
      { ...record, decision: 'Persist catalogs, refreshed in the background.' },
      'agent',
    );
    const again = await json(command, 'docs-import-json');
    expect(again.files.find((file) => file.path.endsWith('adr-007-cache.md'))).toMatchObject({
      action: 'imported',
      id: record.id,
    });
    expect(store.list()).toHaveLength(1);
    expect((await command.run('docs-import-preview'))?.message).toContain('nothing is accepted');
  });

  it('reads a file saved with a UTF-8 byte-order mark like one without', async () => {
    const generated =
      '<!-- wrongstack-adr id=ADR-01ABC -->\n\n# Generated\n\n## Context\n\nx\n\n## Decision\n\ny\n';
    // An editor that saves with a BOM must not turn a register file into a second proposal...
    writeFileSync(docs('adr-01abc-generated.md'), `\uFEFF${generated}`);
    // ...nor hide the title of a hand-written one.
    writeFileSync(docs('adr-007-cache.md'), `\uFEFF${HANDWRITTEN.replace(/\n/g, '\r\n')}`);
    const command = buildAdrCommand({ projectRoot: root });

    const done = await json(command, 'docs-import-json');
    expect(done.files.map((file) => [file.path, file.action, file.title])).toEqual([
      ['docs/adr/adr-007-cache.md', 'proposed', 'Keep the cache local'],
    ]);
    expect(new ArchitectureDecisionStore(root).list()).toHaveLength(1);
  });

  it('skips a file the permission policy denies to the read tool', async () => {
    writeFileSync(docs('adr-007-cache.md'), HANDWRITTEN);
    const readTool = { name: 'read' } as Tool;
    const command = buildAdrCommand({
      projectRoot: root,
      permissionPolicy: {
        explain: async () => ({ decision: { permission: 'deny' } }),
      } as never,
      toolRegistry: { get: (name) => (name === 'read' ? readTool : undefined) },
    });
    const plan = JSON.parse(
      (await command.run('docs-import-json', { session: { id: 's' } } as never))!.message!,
    ) as AdrDocsImportPlan;
    expect(plan.files[0]).toMatchObject({ action: 'skipped', reason: /denies reading/ });
    expect(new ArchitectureDecisionStore(root).list()).toEqual([]);
  });
});
