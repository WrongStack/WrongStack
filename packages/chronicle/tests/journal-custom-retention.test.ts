import { mkdtemp, rm, utimes } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, it } from 'vitest';
import { createChronicleContext } from '../src/context.js';
import { ChronicleJournal } from '../src/journal.js';

it.each(['2026-07-18.events.jsonl', 'events.jsonl'])(
  'purges the expired base partition without removing the active rotation: %s',
  async (name) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'wrongstack-chronicle-retention-'));
    try {
      const filePath = path.join(dir, name);
      const journal = new ChronicleJournal({
        filePath,
        batchWindowMs: 0,
        maxPartitionSizeBytes: 1,
        rotationWindowMs: Infinity,
      });
      const context = createChronicleContext({ installationId: 'i', machineId: 'm' }, 'trace');
      await journal.append({ eventType: 'first', ...context });
      await journal.append({ eventType: 'second', ...context });
      expect(journal.path).not.toBe(filePath);
      const expired = new Date('2001-01-01T00:00:00Z');
      await utimes(filePath, expired, expired);
      await utimes(journal.path, expired, expired);

      const preview = await journal.purge({ retentionDays: 1, dryRun: true });
      expect(
        preview.candidates,
        'retention must visit the expired base before the active rotation',
      ).toEqual([filePath]);
      const purge = await journal.purge({ retentionDays: 1 });
      expect(purge).toMatchObject({ deletedCount: 1, errors: [] });
      expect((await journal.readAll()).map((entry) => entry.eventType)).toEqual(['second']);
      await expect(journal.verify()).resolves.toMatchObject({ ok: true, entries: 1, lastSequence: 2 });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);
