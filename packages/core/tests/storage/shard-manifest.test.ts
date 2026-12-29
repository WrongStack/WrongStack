import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readOrBuildShardManifestEntry } from '../../src/storage/session-store/shard-manifest.js';

const temps: string[] = [];

afterEach(async () => {
  for (const dir of temps.splice(0)) {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('readOrBuildShardManifestEntry (F505)', () => {
  async function fixture() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'shard-recovery-'));
    temps.push(dir);
    const header = {
      id: 's1',
      title: 'original',
      startedAt: '2026-01-01T00:00:00Z',
      model: 'm',
      provider: 'p',
      tokenTotal: 0,
    };
    return {
      shardKey: '',
      manifestPath: path.join(dir, 'manifest.json'),
      concurrency: 1,
      collectSessionFilesInShard: async () => [{ id: header.id, filePath: 's1.jsonl' }],
      readSummaryManifest: async () => null,
      summaryHeaderFor: async () => header,
      summaryFor: async () => ({ ...header, name: 'renamed' }),
    };
  }

  it.each(['{}', '{"summaries":[null],"ids":["s1"]}', '{"summaries":[],"ids":[1]}'])(
    'rebuilds a malformed shard cache %s',
    async (raw) => {
      const opts = await fixture();
      await fs.writeFile(opts.manifestPath, raw);
      const entry = await readOrBuildShardManifestEntry(opts);
      expect(entry.ids).toEqual(['s1']);
      expect(entry.summaries[0]?.name).toBe('renamed');
      expect(JSON.parse(await fs.readFile(opts.manifestPath, 'utf8'))).toEqual(entry);
    },
  );

  it('only uses the header for this listing if the second summary read fails', async () => {
    const opts = await fixture();
    const entry = await readOrBuildShardManifestEntry({
      ...opts,
      summaryFor: async () => {
        throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      },
    });
    expect(entry.ids).toEqual(['s1']);
    expect(entry.transient).toBe(true);
    await expect(fs.stat(opts.manifestPath)).rejects.toMatchObject({ code: 'ENOENT' });
    const recovered = await readOrBuildShardManifestEntry(opts);
    expect(recovered.summaries[0]?.name).toBe('renamed');
  });

  it('parses UTF-8 BOM manifest files without triggering a full shard rebuild', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'f505-'));
    temps.push(dir);
    const manifestPath = path.join(dir, 'manifest.json');
    await fs.writeFile(
      manifestPath,
      `\uFEFF${JSON.stringify({ summaries: [], ids: ['s1'] })}`,
      'utf8',
    );

    let rebuilt = false;
    const entry = await readOrBuildShardManifestEntry({
      shardKey: '2026-11',
      manifestPath,
      concurrency: 2,
      async collectSessionFilesInShard() {
        rebuilt = true;
        return [];
      },
      async readSummaryManifest() {
        return null;
      },
      async summaryHeaderFor() {
        return null;
      },
      async summaryFor(id: string) {
        throw new Error(`unexpected ${id}`);
      },
    });

    expect(entry.ids).toEqual(['s1']);
    expect(rebuilt).toBe(false);
  });
});
