import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { SessionWriter } from '@wrongstack/contracts/types/session';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DefaultSecretScrubber } from '../../src/security/index.js';
import { DefaultSessionRewinder, DefaultSessionStore } from '../../src/storage/index.js';
import { reapplySnapshots } from '../../src/storage/session-rewinder.js';

// Assembled at run time so no scanner mistakes the fixture for a real token.
const SECRET = `GITHUB_TOKEN=${['ghp', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'].join('_')}\n`;

describe('rewinding files that hold a secret', () => {
  let tmp: string;
  let sessions: string;
  let project: string;
  let writer: SessionWriter;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-rewind-secret-'));
    sessions = path.join(tmp, 'sessions');
    project = path.join(tmp, 'project');
    await fs.mkdir(sessions);
    await fs.mkdir(project);
    const store = new DefaultSessionStore({
      dir: sessions,
      secretScrubber: new DefaultSecretScrubber(),
    });
    writer = await store.create({ id: '', model: 'm', provider: 'p' });
    await writer.writeCheckpoint(0, 'prompt');
  });

  afterEach(async () => {
    await writer.close();
    await fs.rm(tmp, { recursive: true, force: true });
  });

  async function change(
    name: string,
    action: 'created' | 'modified' | 'deleted',
    before: string | null,
    after: string | null,
  ): Promise<string> {
    const file = path.join(project, name);
    if (after === null) await fs.rm(file, { force: true });
    else await fs.writeFile(file, after);
    writer.recordFileChange({ path: file, action, before, after });
    await writer.flush?.();
    return file;
  }

  const rewind = () =>
    new DefaultSessionRewinder(sessions, project).rewindToCheckpoint(writer.id, 0);
  const journal = () => fs.readFile(path.join(sessions, `${writer.id}.jsonl`), 'utf8');

  it('reports the file and leaves it alone instead of writing the redacted text', async () => {
    const file = await change('.env', 'modified', SECRET, `${SECRET}DEBUG=1\n`);
    const result = await rewind();
    expect(await fs.readFile(file, 'utf8')).toBe(`${SECRET}DEBUG=1\n`);
    expect(result.revertedFiles).toEqual([]);
    expect(result.errors).toEqual([expect.stringContaining('content was not recorded')]);
    expect(await journal()).not.toContain(SECRET.trim());
  });

  it('does not recreate a deleted file with redacted text', async () => {
    const file = await change('.env', 'deleted', SECRET, null);
    expect((await rewind()).errors).toHaveLength(1);
    await expect(fs.stat(file)).rejects.toThrow();
  });

  it('still removes the secret a turn added, and restores text that only looks redacted', async () => {
    const added = await change('.env', 'modified', 'PORT=1\n', SECRET);
    const literal = await change('doc.md', 'modified', 'shows [REDACTED:github_pat]\n', 'x\n');
    expect((await rewind()).errors).toEqual([]);
    expect(await fs.readFile(added, 'utf8')).toBe('PORT=1\n');
    expect(await fs.readFile(literal, 'utf8')).toBe('shows [REDACTED:github_pat]\n');
  });

  it('refuses a redo that would write redacted text', async () => {
    const file = await change('.env', 'modified', 'PORT=1\n', SECRET);
    await rewind();
    const events = (await journal())
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    const redo = await reapplySnapshots(
      events.filter((event) => event.type === 'file_snapshot'),
      project,
    );
    expect(redo.conflicts).toHaveLength(1);
    expect(await fs.readFile(file, 'utf8')).toBe('PORT=1\n');
  });
});
