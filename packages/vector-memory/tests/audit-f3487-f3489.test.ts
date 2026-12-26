import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { forgetStaleSageMirrors } from '../src/sage-event-mirror.js';
import { VectorMemoryStore } from '../src/store.js';

describe('Round 9 vector-memory audit regressions (F3487-F3489)', () => {
  it('skips whitespace-only SAGE memories in forgetStaleSageMirrors instead of deleting the mirror (F3487)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-f3487-test-'));
    try {
      const store = new VectorMemoryStore({
        provider: {
          id: 'fake',
          dimensions: 2,
          embed: async (t: string[]) => t.map(() => [1, 0]),
        } as never,
        projectRoot: dir,
      });
      try {
        await store.remember({ text: 'valid text', metadata: { source: 'sage', sageId: 'm1' } });
        const mockPort = {
          getCapability: () => ({
            getSage: async () => ({
              id: 'm1',
              text: '   ',
              scope: 'project',
              status: 'active',
              kind: 'fact',
              tags: [],
              importance: 0.5,
              confidence: 0.5,
            }),
          }),
        } as never;
        const res = await forgetStaleSageMirrors(store, mockPort);
        expect(res.removed).toBe(0);
        expect(store.findBySageId('m1')).toBeDefined();
      } finally {
        store.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects "." and ".." filenames with validation error (F3489)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-f3489-test-'));
    try {
      for (const bad of ['.', '..']) {
        expect(
          () =>
            new VectorMemoryStore({
              provider: {
                id: 'fake',
                dimensions: 2,
                embed: async (t: string[]) => t.map(() => [1, 0]),
              } as never,
              projectRoot: dir,
              filename: bad,
            }),
        ).toThrow(/Vector memory filename must be a non-empty file name/);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
