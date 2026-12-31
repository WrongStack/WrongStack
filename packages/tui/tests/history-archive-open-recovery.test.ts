import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HistoryArchive } from '../src/history-archive.js';

describe('TUI HistoryArchive recovery regression (F840)', () => {
  it('clears rejected open promise so a transient open failure does not poison future opens', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tui-f840-'));
    try {
      const blocked = path.join(dir, 'session');
      await fs.writeFile(blocked, 'blocker');
      const archive = new HistoryArchive(blocked);
      await expect(
        (archive as unknown as { ensureOpen(): Promise<unknown> }).ensureOpen(),
      ).rejects.toThrow();

      await fs.rm(blocked);
      await fs.mkdir(blocked);
      const handle = await (archive as unknown as { ensureOpen(): Promise<unknown> }).ensureOpen();
      expect(handle).toBeTruthy();
      await archive.close();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
