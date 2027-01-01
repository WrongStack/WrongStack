import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { matchTargetRules } from '../src/security/directory-permission-matching.js';
import { shellCommandReadsSensitivePath } from '../src/security/permission-sensitive-read.js';
import {
  acquireDirectorStateLock,
  DirectorStateCheckpoint,
} from '../src/storage/director-state.js';

describe('core Wave 2 security & lock ownership regressions (F939, F940, F942)', () => {
  it('matches mid-segment wildcard selectors against directory deny rules', () => {
    const policy = {
      schemaVersion: 1 as const,
      rules: [{ directory: 'secrets/**', denyTools: ['read'] }],
    };
    expect(matchTargetRules(policy, 'sec*/*.pem', new Set(['sec*/*.pem']))).toHaveLength(1);
  });

  it('flags path-qualified verbs and unspaced shell separators reading sensitive paths', () => {
    expect(shellCommandReadsSensitivePath('/bin/cat .env')).toBe(true);
    expect(shellCommandReadsSensitivePath('true;cat .env')).toBe(true);
    expect(shellCommandReadsSensitivePath('cat .env;true')).toBe(true);
    expect(shellCommandReadsSensitivePath('cat<.env')).toBe(true);
    expect(shellCommandReadsSensitivePath('cat README.md')).toBe(false);
  });

  it('prevents a loser DirectorStateCheckpoint from deleting a live owner lock', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'core-f942-'));
    const filePath = path.join(base, 'director');
    const lockPath = `${filePath}.lock`;
    try {
      const cpA = new DirectorStateCheckpoint(filePath, {
        directorRunId: 'a',
        spawnDepth: 0,
        maxSpawnDepth: 2,
      });
      const cpB = new DirectorStateCheckpoint(filePath, {
        directorRunId: 'b',
        spawnDepth: 0,
        maxSpawnDepth: 2,
      });
      expect(await cpA.acquireLock()).toBe(true);
      expect(await cpB.acquireLock()).toBe(false);
      await cpB.releaseLock();
      expect(await acquireDirectorStateLock(lockPath, process.pid)).toBe(false);
      await cpA.releaseLock();
      expect(await acquireDirectorStateLock(lockPath, process.pid)).toBe(true);
    } finally {
      await fs.rm(base, { recursive: true, force: true }).catch(() => {});
    }
  });
});
