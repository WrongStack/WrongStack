import { createHash } from 'node:crypto';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VcsRunResult } from '../../src/vcs/vcs-runner.js';

/**
 * F2961 / F2962: a checkpoint capture racing `/prune --checkpoints`.
 *
 * F2961: dedupe of an existing CAS object or manifest is `readFile` + `touch`.
 * A sweep that unlinks the old file between the two left the new checkpoint
 * referencing content that no longer exists (touch swallowed ENOENT).
 * F2962: an ENOENT from the CAS store itself (the sweep removed the emptied
 * shard dir before putBlob opened its temp file) was classified as "workspace
 * file deleted", so materializing the checkpoint deleted the changed file.
 *
 * The real sweep runs at an exact fs call via a gate on the fs dependency seam;
 * no timing is involved.
 */
type Hook = (file: string) => Promise<void>;
const gates: { onUtimes?: Hook | undefined; onOpen?: Hook | undefined } = {};

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const fire = async (key: 'onUtimes' | 'onOpen', file: unknown, match: (f: string) => boolean) => {
    const hook = gates[key];
    if (hook && typeof file === 'string' && match(file)) {
      gates[key] = undefined;
      await hook(file);
    }
  };
  const utimes = (async (...args: Parameters<typeof actual.utimes>) => {
    await fire('onUtimes', args[0], () => true);
    return actual.utimes(...args);
  }) as typeof actual.utimes;
  const open = (async (...args: Parameters<typeof actual.open>) => {
    await fire('onOpen', args[0], (f) => f.endsWith('.tmp'));
    return actual.open(...args);
  }) as typeof actual.open;
  return { ...actual, utimes, open, default: { ...actual, utimes, open } };
});

const { SessionCheckpointCas } = await import('../../src/storage/session-checkpoint-cas.js');
const { sweepCheckpointCas } = await import('../../src/storage/session-checkpoint-gc.js');

const HEAD = 'a'.repeat(40);
const OLD = new Date('2020-01-01T00:00:00Z');

function vcs() {
  return {
    runner: async (_bin: string, args: readonly string[]): Promise<VcsRunResult> => {
      if (args[0] === 'rev-parse') return { code: 0, stdout: `${HEAD}\n`, stderr: '' };
      if (args[0] === 'diff') return { code: 0, stdout: 'src/a.ts\0', stderr: '' };
      if (args[0] === 'ls-files') return { code: 0, stdout: '\0', stderr: '' };
      if (args[0] === 'status') return { code: 0, stdout: '', stderr: '' };
      return { code: 1, stdout: '', stderr: 'unexpected git invocation' };
    },
  };
}

let tmp: string;
let project: string;
let target: string;
let casRoot: string;

beforeEach(async () => {
  tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'wstack-cas-gc-race-'));
  project = path.join(tmp, 'project');
  target = path.join(tmp, 'target');
  casRoot = path.join(tmp, 'cas');
  for (const dir of [project, target]) {
    await fsp.mkdir(path.join(dir, 'src'), { recursive: true });
    await fsp.mkdir(path.join(dir, '.git'), { recursive: true });
  }
  await fsp.writeFile(path.join(target, 'src', 'a.ts'), 'base\n');
});

afterEach(async () => {
  gates.onUtimes = undefined;
  gates.onOpen = undefined;
  await fsp.rm(tmp, { recursive: true, force: true });
});

const sweep = () =>
  sweepCheckpointCas({
    casRoot,
    reachableManifestHashes: new Set(),
    keepNewerThanMs: Date.now() - 24 * 60 * 60 * 1000,
  });

function cas() {
  return new SessionCheckpointCas({ rootDir: casRoot, projectRoot: project, vcs: vcs() });
}

async function ageTree(dir: string): Promise<void> {
  for (const entry of await fsp.readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) {
      const file = path.join(entry.parentPath, entry.name);
      await fsp.utimes(file, OLD, OLD);
    }
  }
}

describe('SessionCheckpointCas vs a concurrent checkpoint sweep', () => {
  it('re-publishes a deduped object the sweep deleted before it was touched (F2961)', async () => {
    const content = 'shared bytes\n';
    await fsp.writeFile(path.join(project, 'src', 'a.ts'), content);
    const hash = createHash('sha256').update(content).digest('hex');
    const blob = path.join(casRoot, 'objects', hash.slice(0, 2), hash.slice(2));
    await fsp.mkdir(path.dirname(blob), { recursive: true });
    await fsp.writeFile(blob, content);
    await fsp.utimes(blob, OLD, OLD);

    let swept = 0;
    gates.onUtimes = async (file) => {
      if (path.resolve(file) !== path.resolve(blob)) return;
      swept = (await sweep()).objectsDeleted;
    };
    const ref = await cas().capture('s', 0);
    expect(swept).toBe(1);
    expect(ref).toBeDefined();
    await expect(fsp.readFile(blob, 'utf8')).resolves.toBe(content);
    const result = await cas().materialize(ref!, target);
    expect(result.errors).toEqual([]);
    await expect(fsp.readFile(path.join(target, 'src', 'a.ts'), 'utf8')).resolves.toBe(content);
  });

  it('re-publishes a deduped manifest the sweep deleted before it was touched (F2961)', async () => {
    const content = 'unchanged between prompts\n';
    await fsp.writeFile(path.join(project, 'src', 'a.ts'), content);
    const first = await cas().capture('s', 0);
    expect(first).toBeDefined();
    await ageTree(casRoot);
    const manifest = path.join(casRoot, 'manifests', `${first!.manifestHash}.json`);

    let swept = 0;
    gates.onUtimes = async (file) => {
      if (path.resolve(file) !== path.resolve(manifest)) {
        // putBlob's touch of the object comes first; arm again for the manifest.
        gates.onUtimes = arm;
        return;
      }
      swept = (await sweep()).manifestsDeleted;
    };
    const arm = gates.onUtimes;
    const second = await cas().capture('s', 1);
    expect(swept).toBe(1);
    expect(second?.manifestHash).toBe(first!.manifestHash);
    const result = await cas().materialize(second!, target);
    expect(result.errors).toEqual([]);
    await expect(fsp.readFile(path.join(target, 'src', 'a.ts'), 'utf8')).resolves.toBe(content);
  });

  it('never records a changed file as deleted when the store itself fails (F2962)', async () => {
    const content = 'changed in the session\n';
    await fsp.writeFile(path.join(project, 'src', 'a.ts'), content);
    let swept = false;
    gates.onOpen = async () => {
      await sweep();
      swept = true;
    };
    const ref = await cas().capture('s', 0);
    expect(swept).toBe(true);
    expect(ref).toBeDefined();
    const outcome = await cas()
      .materialize(ref!, target)
      .then((r) => ({ deletedFiles: r.deletedFiles, errors: r.errors }))
      .catch((err: Error) => ({ deletedFiles: [] as string[], errors: [err.message] }));
    expect(outcome.deletedFiles).not.toContain('src/a.ts');
    // Stored or refused, never deleted: the target keeps a file either way.
    await expect(fsp.readFile(path.join(target, 'src', 'a.ts'), 'utf8')).resolves.toMatch(
      /^(base|changed in the session)\n$/,
    );
  });
});
