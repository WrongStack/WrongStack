/**
 * Git hash batch alignment — `git hash-object --stdin-paths` can emit fewer
 * lines than input paths when a read fails. A shifted hash must never turn an
 * unreadable anchor into a false stale verdict.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, it, vi } from 'vitest';
import type { Sage } from '../src/types.js';

const proofState = vi.hoisted(() => ({ stdout: '' }));

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return {
    ...actual,
    execFile: ((...args: unknown[]) => {
      const callback = args[args.length - 1];
      if (typeof callback === 'function') {
        queueMicrotask(() => callback(null, proofState.stdout, ''));
      }
      return { stdin: { once: () => undefined, end: () => undefined } };
    }) as unknown as typeof actual.execFile,
  };
});

vi.mock('../../primitives/src/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../primitives/src/index.js')>();
  return { ...actual, gitIsolationEnv: async () => ({}) };
});

const { verifyMemoryAnchors } = await import('../src/anchors/verify.js');

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sage-hash-batch-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function blobHash(content: string): string {
  const body = Buffer.from(content, 'utf8');
  return createHash('sha1').update(`blob ${body.length}\0`).update(body).digest('hex');
}

function makeMemory(hashA: string, hashB: string): Sage {
  return {
    id: 'mem_git_batch',
    revision: 1,
    scope: 'project',
    kind: 'fact',
    status: 'active',
    text: 'Git batch alignment regression.',
    importance: 0.5,
    confidence: 0.5,
    freshness: 0.5,
    tags: [],
    anchors: [
      { type: 'git', path: 'a.ts', gitBlobHash: hashA },
      { type: 'git', path: 'b.ts', gitBlobHash: hashB },
    ],
    sources: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

it('maps a complete git hash batch to both anchors', async () => {
  await fs.writeFile(path.join(tmpDir, 'a.ts'), 'const a = 1;\n', 'utf8');
  await fs.writeFile(path.join(tmpDir, 'b.ts'), 'const b = 2;\n', 'utf8');
  const hashA = blobHash('const a = 1;\n');
  const hashB = blobHash('const b = 2;\n');
  proofState.stdout = `${hashA}\n${hashB}\n`;

  const result = await verifyMemoryAnchors(tmpDir, makeMemory(hashA, hashB));
  assert.deepEqual(
    result.anchors.map((anchor) => anchor.status),
    ['verified', 'verified'],
  );
});

it('reports unknown, not a shifted stale verdict, when the batch is short', async () => {
  await fs.writeFile(path.join(tmpDir, 'a.ts'), 'const a = 1;\n', 'utf8');
  await fs.writeFile(path.join(tmpDir, 'b.ts'), 'const b = 2;\n', 'utf8');
  const hashA = blobHash('const a = 1;\n');
  const hashB = blobHash('const b = 2;\n');
  // Simulate git emitting no line for a failed read of a.ts.
  proofState.stdout = `${hashB}\n`;

  const result = await verifyMemoryAnchors(tmpDir, makeMemory(hashA, hashB));
  assert.deepEqual(
    result.anchors.map((anchor) => anchor.status),
    ['unknown', 'unknown'],
  );
  assert.match(String(result.anchors[0]?.reason), /Git blob could not be calculated/);
});

it('rejects a batch with more hashes than paths', async () => {
  await fs.writeFile(path.join(tmpDir, 'a.ts'), 'const a = 1;\n', 'utf8');
  await fs.writeFile(path.join(tmpDir, 'b.ts'), 'const b = 2;\n', 'utf8');
  const hashA = blobHash('const a = 1;\n');
  const hashB = blobHash('const b = 2;\n');
  proofState.stdout = `${hashA}\n${hashB}\n${hashB}\n`;

  const result = await verifyMemoryAnchors(tmpDir, makeMemory(hashA, hashB));
  assert.deepEqual(
    result.anchors.map((anchor) => anchor.status),
    ['unknown', 'unknown'],
  );
});
