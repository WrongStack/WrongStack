/**
 * loop-breaker's no-change check fingerprints the file a step touched by path
 * and whole content. A digest that stopped after the first megabyte once made a
 * 1.2 MB file with a rewritten tail look unchanged, and the run was blocked.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// An edit must not cost a process: any spawn from the fingerprint fails the test.
const spawned = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => ({ execFile: spawned, spawn: spawned }));

const { fileFingerprint } = await import('../src/loop-breaker/loop-breaker-fingerprint.js');

let dir: string;
const signal = new AbortController().signal;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'loop-breaker-fingerprint-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function fingerprint(content: string): Promise<string> {
  const file = join(dir, 'generated.txt');
  writeFileSync(file, content, 'utf8');
  const value = await fileFingerprint(dir, file, signal);
  // A null fingerprint makes the post hook skip the no-diff check entirely, so
  // a null-vs-null "difference" would be a broken harness, not a passing test.
  expect(value).toMatch(/^[0-9a-f]{64}$/);
  return value as string;
}

describe('loop-breaker no-diff fingerprint over large payloads', () => {
  it('distinguishes a 1.2 MB file rewritten past the first megabyte', async () => {
    const prefix = 'x'.repeat(1_200_000);
    const before = await fingerprint(`${prefix}ALPHA`);
    const after = await fingerprint(`${prefix}BETA`);

    expect(after).not.toBe(before);
  });

  it('distinguishes content that differs exactly at the old 1,000,000-char cut', async () => {
    const prefix = 'x'.repeat(1_000_000);
    const before = await fingerprint(`${prefix}A`);
    const after = await fingerprint(`${prefix}B`);

    expect(after).not.toBe(before);
  });

  it('keeps reporting a repeat when the same large content is rewritten unchanged', async () => {
    const content = `${'y'.repeat(1_200_000)}TAIL`;
    const first = await fingerprint(content);
    const second = await fingerprint(content);

    expect(second).toBe(first);
  });

  it('distinguishes a small content change (control)', async () => {
    const before = await fingerprint('first version\n');
    const after = await fingerprint('second version\n');

    expect(after).not.toBe(before);
  });

  it('starts no process, and does not judge a file it cannot read (F3411)', async () => {
    await fingerprint('content\n');
    expect(await fileFingerprint(dir, join(dir, 'deleted.txt'), signal)).toBeNull();
    expect(spawned).not.toHaveBeenCalled();
  });
});
