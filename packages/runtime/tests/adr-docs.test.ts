import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Tool } from '@wrongstack/contracts/types/tool';
import { type ArchitectureDecision, ArchitectureDecisionStore } from '@wrongstack/core/storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildAdrCommand } from '../src/portable-commands/adr.js';
import {
  type AdrDocsPlan,
  adrDocsFileName,
  adrDocsIndexEntry,
  planAdrDocs,
  renderAdrDocument,
  writeAdrDocs,
} from '../src/portable-commands/adr-docs.js';

describe('/adr docs-preview and docs-write', () => {
  let dir: string;
  let root: string;
  const content = {
    title: 'Provider boundary',
    context: 'Keep core independent.',
    decision: 'Use a provider port.',
    alternatives: ['Direct imports'],
    consequences: ['More interfaces'],
    constraints: ['No provider imports in core'],
    scope: ['packages/core'],
    revisitWhen: '',
  };

  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'adr-docs-'));
    vi.stubEnv('WRONGSTACK_HOME', path.join(dir, 'home'));
    root = path.join(dir, 'project');
    mkdirSync(root);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  function review(
    store: ArchitectureDecisionStore,
    id: string,
    action: 'accept' | 'reject' = 'accept',
  ) {
    const record = store.get(id)!;
    return store.review(
      {
        projectId: record.projectId,
        id,
        revision: record.revision,
        contentHash: record.contentHash,
        action,
        reason: `Reviewed: ${action}`,
      },
      'user',
    );
  }
  const json = async (command: ReturnType<typeof buildAdrCommand>, args: string) =>
    JSON.parse((await command.run(args))!.message!) as AdrDocsPlan;
  const docs = (...parts: string[]) => path.join(root, 'docs', 'adr', ...parts);

  it('previews without writing, then documents every reviewed decision and an index, idempotently', async () => {
    const store = new ArchitectureDecisionStore(root);
    const accepted = review(store, store.propose(content, 'agent').id);
    const rejected = review(
      store,
      store.propose({ ...content, title: 'Use Supabase' }, 'agent').id,
      'reject',
    );
    const pending = store.propose({ ...content, title: 'Still pending' }, 'agent');
    const command = buildAdrCommand({ projectRoot: root });

    const preview = await json(command, 'docs-preview-json');
    expect(preview.dir).toBe('docs/adr');
    expect(preview.files.map((file) => file.action)).toEqual(['create', 'create', 'create']);
    expect(existsSync(docs())).toBe(false);
    expect((await command.run('docs-preview'))?.message).toContain('Run /adr docs-write docs/adr');

    const written = await json(command, 'docs-write-json');
    expect(written.files.map((file) => [file.path, file.action])).toEqual([
      [`docs/adr/${adrDocsFileName(accepted)}`, 'create'],
      [`docs/adr/${adrDocsFileName(rejected)}`, 'create'],
      ['docs/adr/README.md', 'create'],
    ]);
    const doc = readFileSync(docs(adrDocsFileName(accepted)), 'utf8');
    expect(doc.split('\n')[0]).toBe(`<!-- wrongstack-adr id=${accepted.id} -->`);
    expect(doc).toContain('# Provider boundary');
    expect(doc).toContain('| Status | Accepted |');
    expect(doc).toContain('## Decision\n\nUse a provider port.');
    const index = readFileSync(docs('README.md'), 'utf8');
    expect(index).toContain(`[Provider boundary](${adrDocsFileName(accepted)})`);
    expect(index).not.toContain(pending.title);
    expect(existsSync(docs(adrDocsFileName(pending)))).toBe(false);

    const again = await json(command, 'docs-write-json');
    expect(again.files.every((file) => file.action === 'unchanged')).toBe(true);
  });

  it('leaves hand-written files alone, keeps unknown generated files and links a replacement both ways', async () => {
    const store = new ArchitectureDecisionStore(root);
    const first = review(store, store.propose(content, 'agent').id);
    const command = buildAdrCommand({ projectRoot: root });
    mkdirSync(docs(), { recursive: true });
    writeFileSync(docs('README.md'), '# Our own index\n');
    writeFileSync(docs('adr-001-hand-written.md'), '# Hand written\n');
    writeFileSync(
      docs('adr-deadbeef-foreign.md'),
      '<!-- wrongstack-adr id=ADR-deadbeef-x -->\n# Foreign\n',
    );
    await command.run('docs-write');

    const replacement = store.propose(
      { ...content, title: 'Provider port v2', supersedes: first.id },
      'agent',
    );
    review(store, replacement.id);
    const plan = await json(command, 'docs-write-json');
    const byPath = new Map(plan.files.map((file) => [file.path, file]));
    expect(byPath.get(`docs/adr/${adrDocsFileName(first)}`)?.action).toBe('update');
    expect(byPath.get(`docs/adr/${adrDocsFileName(replacement)}`)?.action).toBe('create');
    expect(byPath.get('docs/adr/README.md')).toMatchObject({ action: 'blocked' });
    expect(plan.unknown).toEqual(['docs/adr/adr-deadbeef-foreign.md']);

    expect(readFileSync(docs('README.md'), 'utf8')).toBe('# Our own index\n');
    expect(readFileSync(docs('adr-001-hand-written.md'), 'utf8')).toBe('# Hand written\n');
    expect(existsSync(docs('adr-deadbeef-foreign.md'))).toBe(true);
    const old = readFileSync(docs(adrDocsFileName(first)), 'utf8');
    expect(old).toContain('| Status | Superseded |');
    expect(old).toContain(`[${replacement.id}](${adrDocsFileName(replacement)})`);
  });

  it('refuses a folder outside the project, the project root itself, or one reached through a link', async () => {
    const command = buildAdrCommand({ projectRoot: root });
    await expect(command.run('docs-write ../outside')).rejects.toThrow(/inside the project/);
    await expect(command.run(`docs-write ${path.join(dir, 'abs')}`)).rejects.toThrow(
      /inside the project/,
    );
    await expect(command.run('docs-write .')).rejects.toThrow(/inside the project/);
    const outside = path.join(dir, 'outside');
    mkdirSync(outside);
    symlinkSync(outside, path.join(root, 'linked'), 'junction');
    await expect(command.run('docs-write linked/adr')).rejects.toThrow(/through a link/);
    expect(existsSync(path.join(outside, 'adr'))).toBe(false);
  });

  it('leaves a path the permission policy denies to the write tool', async () => {
    const store = new ArchitectureDecisionStore(root);
    review(store, store.propose(content, 'agent').id);
    const writeTool = { name: 'write' } as Tool;
    const explain = vi.fn(async (_tool: Tool, input: unknown) => ({
      decision: {
        permission: String((input as { path: string }).path).endsWith('README.md')
          ? 'deny'
          : 'auto',
      },
    }));
    const command = buildAdrCommand({
      projectRoot: root,
      permissionPolicy: { explain } as never,
      toolRegistry: { get: (name) => (name === 'write' ? writeTool : undefined) },
    });
    const plan = JSON.parse(
      (await command.run('docs-write-json', { session: { id: 's' } } as never))!.message!,
    ) as AdrDocsPlan;
    expect(plan.files.find((file) => file.path.endsWith('README.md'))?.action).toBe('blocked');
    expect(existsSync(docs('README.md'))).toBe(false);
    expect(explain).toHaveBeenCalled();
  });

  it('keeps another register’s decisions in a generated index, so two machines agree on it', async () => {
    const store = new ArchitectureDecisionStore(root);
    const ours = review(store, store.propose(content, 'agent').id);
    const command = buildAdrCommand({ projectRoot: root });
    await command.run('docs-write');
    // A teammate's export of a decision this register never held.
    writeFileSync(
      docs('adr-cafebabe-shared-cache.md'),
      [
        '<!-- wrongstack-adr id=ADR-cafebabe-1 -->',
        '# Shared cache',
        '',
        '| Field | Value |',
        '|---|---|',
        '| Status | Accepted |',
        '| Reviewed | 2026-11-01 by user |',
        '',
      ].join('\n'),
    );
    const plan = await json(command, 'docs-write-json');
    expect(plan.files.find((file) => file.path.endsWith('README.md'))?.action).toBe('update');
    const index = readFileSync(docs('README.md'), 'utf8');
    expect(index).toContain('[Shared cache](adr-cafebabe-shared-cache.md) | accepted | 2026-11-01');
    expect(index).toContain(`[Provider boundary](${adrDocsFileName(ours)})`);
    const again = await json(command, 'docs-write-json');
    expect(again.files.every((file) => file.action === 'unchanged')).toBe(true);
  });

  it('reads a CRLF checkout of unchanged files as unchanged and names the reviewer by role', async () => {
    const store = new ArchitectureDecisionStore(root);
    const record = store.propose(content, 'agent');
    store.review(
      {
        projectId: record.projectId,
        id: record.id,
        revision: record.revision,
        contentHash: record.contentHash,
        action: 'accept',
        reason: 'Reviewed',
      },
      'user:sess_secret123',
    );
    const command = buildAdrCommand({ projectRoot: root });
    await command.run('docs-write');
    const file = docs(adrDocsFileName(record));
    const text = readFileSync(file, 'utf8');
    expect(text).toContain('by user |');
    expect(text).not.toContain('sess_secret123');
    writeFileSync(file, text.replace(/\n/g, '\r\n'));
    const plan = await json(command, 'docs-preview-json');
    expect(plan.files.every((entry) => entry.action === 'unchanged')).toBe(true);
  });

  it('reads the Reviewed date rather than the earlier Proposed row when rebuilding the index across machines', async () => {
    const decision: ArchitectureDecision = {
      ...content,
      id: 'ADR-12345678-aaaa-4bbb-8ccc-1234567890ab',
      projectId: 'proj-a',
      revision: 2,
      contentHash: 'a'.repeat(64),
      status: 'accepted',
      createdAt: '2026-10-01T10:00:00.000Z',
      updatedAt: '2026-11-15T14:30:00.000Z',
      proposedBy: 'agent',
      resolvedBy: 'user:session-a',
      resolutionReason: 'Approved after review',
    };
    const fileName = adrDocsFileName(decision);
    const rendered = renderAdrDocument(decision, (id) => `\`${id}\``);

    expect(adrDocsIndexEntry(fileName, rendered)).toEqual({
      title: decision.title,
      status: 'accepted',
      date: '2026-11-15',
      file: fileName,
    });
    expect(adrDocsIndexEntry(fileName, rendered.replace(/\n/g, '\r\n'))?.date).toBe('2026-11-15');

    // Fallback when no Reviewed row exists in the header; a matching row in the body must not override it.
    const proposedOnly = [
      `<!-- wrongstack-adr id=${decision.id} -->`,
      '# Proposed only',
      '',
      '| Field | Value |',
      '|---|---|',
      '| Status | Accepted |',
      '| Proposed | 2026-10-01 by agent |',
      '',
      '## Context',
      '',
      '| Field | Value |',
      '|---|---|',
      '| Reviewed | 1999-01-01 by example |',
      '',
    ].join('\n');
    expect(adrDocsIndexEntry('adr-proposed.md', proposedOnly)?.date).toBe('2026-10-01');

    // Machine A exports the reviewed decision; Machine B (without it in its register) must agree on README.md.
    await writeAdrDocs(root, 'docs/adr', [decision]);
    const machineAReadme = readFileSync(docs('README.md'), 'utf8');
    expect(machineAReadme).toContain(`[${decision.title}](${fileName}) | accepted | 2026-11-15`);

    const machineB = await planAdrDocs(root, 'docs/adr', []);
    expect(machineB.plan.files.find((file) => file.path === 'docs/adr/README.md')?.action).toBe(
      'unchanged',
    );
  });

  it('spells letters NFKD leaves whole in the file name instead of cutting the word', () => {
    const name = (title: string) => adrDocsFileName({ id: 'adr_0123abcd', title });
    expect(name('Ørsted plan')).toBe('adr-0123abcd-orsted-plan.md');
    expect(name('Đorđe plan')).toBe('adr-0123abcd-dorde-plan.md');
    expect(name('Łódź plan')).toBe('adr-0123abcd-lodz-plan.md');
    expect(name('Straße, Æther & Œuvre')).toBe('adr-0123abcd-strasse-aether-oeuvre.md');
    expect(name('Çalışma İlkesi')).toBe('adr-0123abcd-calisma-ilkesi.md');
  });

  it('takes a folder name with spaces whole', async () => {
    const store = new ArchitectureDecisionStore(root);
    review(store, store.propose(content, 'agent').id);
    const command = buildAdrCommand({ projectRoot: root });
    const plan = await json(command, 'docs-write-json docs/arch decisions');
    expect(plan.dir).toBe('docs/arch decisions');
    expect(existsSync(path.join(root, 'docs', 'arch decisions', 'README.md'))).toBe(true);
  });
});
