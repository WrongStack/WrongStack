import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { SubagentConfig } from '@wrongstack/contracts/types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  constrainTribunalJudge,
  isTribunalJudge,
  isTribunalSnapshotRoot,
  TRIBUNAL_SNAPSHOT_MARKER,
} from '../src/chimera-reviewer-policy.js';

let root: string;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'tribunal-judge-'));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('Tribunal judge policy', () => {
  it('recognises only the two judge names in the reviewer role', () => {
    expect(isTribunalJudge({ name: 'tribunal-reviewer', role: 'reviewer' } as SubagentConfig)).toBe(
      true,
    );
    expect(isTribunalJudge({ name: 'tribunal-verifier', role: 'reviewer' } as SubagentConfig)).toBe(
      true,
    );
    expect(isTribunalJudge({ name: 'tribunal-reviewer', role: 'executor' } as SubagentConfig)).toBe(
      false,
    );
    expect(isTribunalJudge({ name: 'chimera-review', role: 'reviewer' } as SubagentConfig)).toBe(
      false,
    );
  });

  it('reapplies the read-only surface with plain file tools after overrides', () => {
    const widened = {
      name: 'tribunal-reviewer',
      role: 'reviewer',
      tools: ['read', 'write', 'bash'],
      allowedCapabilities: ['fs.write', 'process.spawn'],
      worktree: 'on',
      gracefulFinish: false,
    } as unknown as SubagentConfig;
    expect(constrainTribunalJudge(widened)).toMatchObject({
      tools: ['read', 'grep', 'glob'],
      allowedCapabilities: ['fs.read'],
      worktree: 'off',
      gracefulFinish: true,
      spawnBudgetExempt: true,
    });
  });

  it('moves the project root only into a completed snapshot export', async () => {
    const snapshot = path.join(root, 'projects', 'p', 'tribunal', 'snapshots', 'abc123');
    await fs.mkdir(snapshot, { recursive: true });
    expect(isTribunalSnapshotRoot(snapshot)).toBe(false);
    await fs.writeFile(path.join(snapshot, TRIBUNAL_SNAPSHOT_MARKER), 'abc123\nfull\n');
    expect(isTribunalSnapshotRoot(snapshot)).toBe(true);

    // A judge name with an arbitrary cwd gets no root move, marker or not.
    const elsewhere = path.join(root, 'home', 'user');
    await fs.mkdir(elsewhere, { recursive: true });
    await fs.writeFile(path.join(elsewhere, TRIBUNAL_SNAPSHOT_MARKER), '');
    expect(isTribunalSnapshotRoot(elsewhere)).toBe(false);
    expect(isTribunalSnapshotRoot(root)).toBe(false);
  });
});
