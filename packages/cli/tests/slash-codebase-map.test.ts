import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  generateRepoMapMock,
  writeProjectAtlasMock,
  checkProjectAtlasFreshnessMock,
  exportProjectAtlasHtmlMock,
  enrichProjectConceptsMock,
} = vi.hoisted(() => ({
  enrichProjectConceptsMock: vi.fn(async (..._args: unknown[]) => ({ indexed: false })),
  generateRepoMapMock: vi.fn(async (_options: { projectRoot: string; maxTokens?: number }) => ({
    map: '// Repo map — ranked by graph centrality (1.00 = most central).',
    filesCount: 7,
    totalFilesScanned: 8412,
    estimatedTokens: 1198,
    rankedFiles: ['packages/kanban/src/types.ts'],
  })),
  writeProjectAtlasMock: vi.fn(async () => ({
    dir: '.wrongstack/atlas',
    files: ['atlas.json', 'manifest.json', 'ATLAS.md'],
    fileCount: 300,
    packageCount: 30,
  })),
  checkProjectAtlasFreshnessMock: vi.fn(async () => ({
    fresh: true,
    changed: [],
    removed: [],
    added: 0,
    digestMatches: true,
  })),
  exportProjectAtlasHtmlMock: vi.fn(async () => '<!doctype html>\n<html></html>\n'),
}));

vi.mock('@wrongstack/tools', () => ({
  ATLAS_DIR: '.wrongstack\\atlas',
  MAX_REPORTED_DRIFT: 20,
  generateRepoMap: generateRepoMapMock,
  writeProjectAtlas: writeProjectAtlasMock,
  checkProjectAtlasFreshness: checkProjectAtlasFreshnessMock,
  exportProjectAtlasHtml: exportProjectAtlasHtmlMock,
  enrichProjectConcepts: enrichProjectConceptsMock,
}));

const { buildCodebaseMapCommand } = await import('../src/slash-commands/codebase-map.js');

const build = () =>
  buildCodebaseMapCommand({ renderer: { write: () => {} }, projectRoot: '/proj' } as never);

const ctx = {} as never;

/** Strip ANSI so assertions read the text, not the escape codes. */
const plain = (s: string) => s.replace(/\[[0-9;]*m/g, '');

type RunResult = Awaited<ReturnType<ReturnType<typeof buildCodebaseMapCommand>['run']>>;

/**
 * `run` is declared `void | {...}` because some slash commands render
 * themselves and answer with nothing. Every /codebase-map path returns a
 * message, so narrow that here once — a missing message is a real failure,
 * not something each assertion should paper over with `?? ''`.
 */
const messageOf = (result: RunResult): string => {
  if (!result || result.message === undefined) {
    throw new Error('/codebase-map returned no message');
  }
  return plain(result.message);
};

describe('buildCodebaseMapCommand', () => {
  beforeEach(() => {
    generateRepoMapMock.mockClear();
    writeProjectAtlasMock.mockClear();
    checkProjectAtlasFreshnessMock.mockClear();
    exportProjectAtlasHtmlMock.mockClear();
  });

  it('applies the saved indexing.concepts limits, and lets --max-files win', async () => {
    const enrich = (concepts: Record<string, unknown>) =>
      buildCodebaseMapCommand({
        renderer: { write: () => {} },
        projectRoot: '/proj',
        codebaseConceptSummarizer: {},
        configStore: { get: () => ({ indexing: { concepts } }) },
      } as never);
    const options = () => enrichProjectConceptsMock.mock.calls.at(-1)?.[2];

    const limited = enrich({ enabled: true, concurrency: 2, maxFiles: 30, subsystems: false });
    await limited.run('--enrich', ctx);
    expect(options()).toMatchObject({ concurrency: 2, maxFiles: 30, subsystems: false });
    await limited.run('--enrich --max-files 5', ctx);
    expect(options()).toMatchObject({ maxFiles: 5 });

    await enrich({ enabled: true }).run('--enrich', ctx);
    expect(options()).toMatchObject({ subsystems: true });
    expect(options()).not.toHaveProperty('maxFiles');
  });

  it('registers under codebase-map with an atlas alias', () => {
    const cmd = build();
    expect(cmd.name).toBe('codebase-map');
    expect(cmd.aliases).toContain('atlas');
  });

  it('prints the ranked map by default', async () => {
    const result = await build().run('', ctx);

    expect(generateRepoMapMock).toHaveBeenCalledTimes(1);
    expect(writeProjectAtlasMock).not.toHaveBeenCalled();
    expect(messageOf(result)).toContain('graph centrality');
    expect(messageOf(result)).toContain('7 of 8412 files');
  });

  it('passes a token budget through', async () => {
    await build().run('--tokens 2000', ctx);
    expect(generateRepoMapMock.mock.calls[0]?.[0]).toMatchObject({ maxTokens: 2000 });
  });

  it('clamps the token budget to the repo-map tool bounds', async () => {
    await build().run('--tokens 0', ctx);
    expect(generateRepoMapMock.mock.calls[0]?.[0]).toMatchObject({ maxTokens: 100 });
    await build().run('--tokens 999999', ctx);
    expect(generateRepoMapMock.mock.calls[1]?.[0]).toMatchObject({ maxTokens: 20_000 });
  });

  it('writes the atlas on --write', async () => {
    const result = await build().run('--write', ctx);

    expect(writeProjectAtlasMock).toHaveBeenCalledTimes(1);
    expect(generateRepoMapMock).not.toHaveBeenCalled();
    expect(messageOf(result)).toContain('.wrongstack/atlas');
    expect(messageOf(result)).toContain('300 files');
  });

  it('reports a current atlas on --check', async () => {
    const result = await build().run('--check', ctx);

    expect(checkProjectAtlasFreshnessMock).toHaveBeenCalledTimes(1);
    expect(messageOf(result)).toContain('atlas is current');
  });

  it('names the drifted files on --check', async () => {
    checkProjectAtlasFreshnessMock.mockResolvedValueOnce({
      fresh: false,
      reason: 'drift',
      changed: ['packages/core/src/types/provider.ts'],
      removed: [],
      added: 0,
      digestMatches: false,
    } as never);

    const message = messageOf(await build().run('--check', ctx));

    expect(message).toContain('drifted');
    expect(message).toContain('packages/core/src/types/provider.ts');
  });

  it('says drift happened outside the atlas when no atlas file changed', async () => {
    checkProjectAtlasFreshnessMock.mockResolvedValueOnce({
      fresh: false,
      reason: 'drift',
      changed: [],
      removed: [],
      added: 3,
      digestMatches: false,
    } as never);

    const message = messageOf(await build().run('--check', ctx));
    expect(message).toContain('outside the atlas');
    expect(message).toContain('at least 3 added');
  });

  it('points at --write when no atlas exists yet', async () => {
    checkProjectAtlasFreshnessMock.mockResolvedValueOnce({
      fresh: false,
      reason: 'missing',
      changed: [],
      removed: [],
      added: 0,
      digestMatches: false,
    } as never);

    expect(messageOf(await build().run('--check', ctx))).toContain('No atlas written yet');
  });

  it('points at /codebase-reindex when the project has no index', async () => {
    writeProjectAtlasMock.mockResolvedValueOnce({ indexed: false } as never);

    expect(messageOf(await build().run('--write', ctx))).toContain('/codebase-reindex');
  });

  it('reports a failure instead of throwing', async () => {
    generateRepoMapMock.mockRejectedValueOnce(new Error('index exploded'));

    expect(messageOf(await build().run('', ctx))).toContain('index exploded');
  });
});

describe('/codebase-map --export', () => {
  let projectRoot: string;

  beforeEach(async () => {
    // The mock-clearing beforeEach in the first describe is scoped there, so
    // clear here too: calls leaked from earlier describes (e.g. the /proj
    // print-map test) would fail the not.toHaveBeenCalled() assertion below.
    generateRepoMapMock.mockClear();
    writeProjectAtlasMock.mockClear();
    checkProjectAtlasFreshnessMock.mockClear();
    exportProjectAtlasHtmlMock.mockClear();
    projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-mapexport-'));
  });

  afterEach(async () => {
    await fs.rm(projectRoot, { recursive: true, force: true });
  });

  const run = (args: string) =>
    buildCodebaseMapCommand({
      renderer: { write: () => {} },
      projectRoot,
    } as never).run(args, ctx);

  it('writes atlas.html into the project root by default', async () => {
    const message = messageOf(await run('--export'));

    const written = await fs.readFile(path.join(projectRoot, 'atlas.html'), 'utf8');
    expect(written.startsWith('<!doctype html>')).toBe(true);
    expect(message).toContain('atlas.html');
  });

  it('honours an explicit destination, creating the directory', async () => {
    await run('--export dist/reports/map.html');

    const written = await fs.readFile(
      path.join(projectRoot, 'dist', 'reports', 'map.html'),
      'utf8',
    );
    expect(written).toContain('<html>');
  });

  it('does not take a following flag as the export path', async () => {
    await run('--export --tokens 2000');

    expect(await fs.readFile(path.join(projectRoot, 'atlas.html'), 'utf8')).toContain('<html>');
    await expect(fs.access(path.join(projectRoot, '--tokens'))).rejects.toThrow();
  });

  it('points at /codebase-reindex instead of writing an empty file', async () => {
    exportProjectAtlasHtmlMock.mockResolvedValueOnce({ indexed: false } as never);

    const message = messageOf(await run('--export'));

    expect(message).toContain('/codebase-reindex');
    await expect(fs.access(path.join(projectRoot, 'atlas.html'))).rejects.toThrow();
  });

  it('takes precedence over printing the map', async () => {
    await run('--export');

    expect(generateRepoMapMock).not.toHaveBeenCalled();
  });
});
