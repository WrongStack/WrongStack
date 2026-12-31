/**
 * `/redo` undoes `/rewind`: the rewound file changes come back and the
 * journal is restored byte for byte. It refuses (and changes nothing) when a
 * file was edited after the rewind, and a new prompt ends the redo history.
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { SessionWriter } from '@wrongstack/contracts/types/session';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DefaultSessionRewinder, DefaultSessionStore } from '../../src/index.js';
import {
  applyRewindToConversation,
  redoLastRewind,
} from '../../src/storage/session-rewind-apply.js';

let root: string;
let sessionsDir: string;
let fileA: string;

beforeEach(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-redo-')));
  sessionsDir = path.join(root, 'sessions');
  await fs.mkdir(sessionsDir, { recursive: true });
  fileA = path.join(root, 'project', 'a.txt');
  await fs.mkdir(path.dirname(fileA), { recursive: true });
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

const ts = () => new Date().toISOString();
const state = () => ({ replaceMessages: vi.fn() });

/** Prompt `n`: user turn, checkpoint, a file change on disk and in the journal. */
async function prompt(writer: SessionWriter, n: number, before: string | null, after: string) {
  const content = [{ type: 'text' as const, text: `prompt ${n}` }];
  await writer.append({ type: 'user_input', ts: ts(), content });
  await writer.append({
    type: 'message_appended',
    ts: ts(),
    version: 1,
    message: { role: 'user', content },
  });
  await writer.writeCheckpoint(n, `prompt ${n}`);
  await fs.writeFile(fileA, after);
  await writer.writeFileSnapshot(n, [
    { path: fileA, action: before === null ? 'created' : 'modified', before, after },
  ]);
  await writer.flush();
}

async function rewind(writer: SessionWriter, to: number) {
  const reverted = await new DefaultSessionRewinder(sessionsDir, root).rewindToCheckpoint(
    writer.id,
    to,
  );
  await applyRewindToConversation({
    session: writer,
    state: state(),
    sessionsDir,
    promptIndex: to,
    revertedFiles: reverted.revertedFiles,
  });
}

const journalPath = (writer: SessionWriter) => path.join(sessionsDir, `${writer.id}.jsonl`);
const journal = (writer: SessionWriter) => fs.readFile(journalPath(writer), 'utf8');
const redo = (
  writer: SessionWriter,
  onMessagesReplaced?: Parameters<typeof redoLastRewind>[0]['onMessagesReplaced'],
) =>
  redoLastRewind({
    session: writer,
    state: state(),
    sessionsDir,
    projectRoot: root,
    onMessagesReplaced,
  });

describe('redoLastRewind', () => {
  it('puts back the rewound file change and the journal, byte for byte', async () => {
    const writer = await new DefaultSessionStore({ dir: sessionsDir }).create({
      id: 'redo-a',
      model: 'm',
      provider: 'p',
    });
    await prompt(writer, 0, null, 'one');
    await prompt(writer, 1, 'one', 'two');
    const before = await journal(writer);

    await rewind(writer, 1);
    expect(await fs.readFile(fileA, 'utf8')).toBe('one');
    expect(await journal(writer)).not.toBe(before);

    // Combined rewinds still exercise the legacy entry shape, with no scope marker.
    expect(await writer.peekRedo?.()).not.toHaveProperty('historyOnly');
    const onMessagesReplaced = vi.fn();
    const result = await redo(writer, onMessagesReplaced);
    expect(result?.conflicts).toEqual([]);
    expect(result?.reappliedFiles).toEqual([fileA]);
    expect(await fs.readFile(fileA, 'utf8')).toBe('two');
    expect((await journal(writer)).startsWith(before)).toBe(true);
    expect(onMessagesReplaced).toHaveBeenCalledWith(result?.conversation?.messages);
    // Nothing left to redo.
    expect(await redo(writer)).toBeNull();
    await writer.close();
  });

  it.each(['writer', 'conversation helper'])(
    'replays files when a legacy %s caller omits the reverted paths',
    async (caller) => {
      const writer = await new DefaultSessionStore({ dir: sessionsDir }).create({
        id: 'redo-omitted',
        model: 'm',
        provider: 'p',
      });
      try {
        await prompt(writer, 0, null, 'one');
        await prompt(writer, 1, 'one', 'two');
        const before = await journal(writer);
        await new DefaultSessionRewinder(sessionsDir, root).rewindToCheckpoint(writer.id, 1);
        expect(await fs.readFile(fileA, 'utf8')).toBe('one');
        if (caller === 'writer') {
          await writer.truncateToCheckpoint(1);
        } else {
          await applyRewindToConversation({
            session: writer,
            state: state(),
            sessionsDir,
            promptIndex: 1,
          });
        }
        const result = await redo(writer);
        expect(await fs.readFile(fileA, 'utf8')).toBe('two');
        expect(result?.reappliedFiles).toEqual([fileA]);
        expect((await journal(writer)).startsWith(before)).toBe(true);
      } finally {
        await writer.close();
      }
    },
  );

  it.each(['one', 'edited by hand'])(
    'redoes a conversation-only rewind without checking or changing workspace content: %s',
    async (workspace) => {
      const writer = await new DefaultSessionStore({ dir: sessionsDir }).create({
        id: 'redo-history',
        model: 'm',
        provider: 'p',
      });
      try {
        await prompt(writer, 0, null, 'one');
        await prompt(writer, 1, 'one', 'two');
        await prompt(writer, 2, 'two', 'three');
        const before = await journal(writer);
        const original = await new DefaultSessionStore({ dir: sessionsDir }).load(writer.id);
        expect(original.messages).toHaveLength(3);
        await applyRewindToConversation({
          session: writer,
          state: state(),
          sessionsDir,
          promptIndex: 1,
          revertedFiles: [],
        });
        expect(await fs.readFile(fileA, 'utf8')).toBe('three');
        expect(await journal(writer)).not.toContain('prompt 2');
        await fs.writeFile(fileA, workspace);
        await writer.close();
        const { writer: resumed } = await new DefaultSessionStore({ dir: sessionsDir }).resume(
          writer.id,
        );
        try {
          expect(await resumed.peekRedo?.()).toMatchObject({ historyOnly: true });
          const live = state();
          const restore = () =>
            redoLastRewind({ session: resumed, state: live, sessionsDir, projectRoot: root });
          const result = await restore();
          expect(await fs.readFile(fileA)).toEqual(Buffer.from(workspace));
          expect(result?.conflicts).toEqual([]);
          expect(result?.reappliedFiles).toEqual([]);
          expect(result?.checkpoints).toContainEqual(
            expect.objectContaining({ promptIndex: 2, fileCount: 1 }),
          );
          const restored = await journal(resumed);
          expect(restored.startsWith(before)).toBe(true);
          const reloaded = await new DefaultSessionStore({ dir: sessionsDir }).load(resumed.id);
          expect(reloaded.messages).toEqual(original.messages);
          expect(await restore()).toBeNull();
          expect(live.replaceMessages).toHaveBeenCalledExactlyOnceWith(original.messages);
          expect(await journal(resumed)).toBe(restored);
        } finally {
          await resumed.close();
        }
      } finally {
        await writer.close();
      }
    },
  );

  it('publishes the restored conversation before a checkpoint queued during reload', async () => {
    const writer = await new DefaultSessionStore({ dir: sessionsDir }).create({
      id: 'redo-publish',
      model: 'm',
      provider: 'p',
    });
    const load = DefaultSessionStore.prototype.load;
    const order: string[] = [];
    let next: Promise<void> | undefined;
    try {
      await prompt(writer, 0, null, 'one');
      await prompt(writer, 1, 'one', 'two');
      await writer.truncateToCheckpoint(1, []);
      const append = writer.append.bind(writer);
      vi.spyOn(writer, 'append').mockImplementation(async (event) => {
        if (event.type === 'checkpoint') order.push('checkpoint');
        return append(event);
      });
      vi.spyOn(DefaultSessionStore.prototype, 'load').mockImplementationOnce(async function (
        this: DefaultSessionStore,
        ...args
      ) {
        next = writer.writeCheckpoint(2, 'next');
        return load.apply(this, args);
      });
      const result = await redo(writer, () => order.push('published'));
      await next;
      expect(result?.restoredEvents).toBeGreaterThan(0);
      expect(order).toEqual(['published', 'checkpoint']);
      expect(await journal(writer)).toContain('next');
    } finally {
      vi.restoreAllMocks();
      await writer.close();
    }
  });

  it('allows only one concurrent restore of the same preview', async () => {
    const writer = await new DefaultSessionStore({ dir: sessionsDir }).create({
      id: 'redo-concurrent',
      model: 'm',
      provider: 'p',
    });
    try {
      await prompt(writer, 0, null, 'one');
      await prompt(writer, 1, 'one', 'two');
      await writer.truncateToCheckpoint(1, []);
      await writer.truncateToCheckpoint(0, []);
      const preview = await writer.peekRedo?.();
      if (!preview || !writer.restoreRedo) throw new Error('Expected file-backed redo');
      const results = await Promise.allSettled([
        writer.restoreRedo(preview.entryId),
        writer.restoreRedo(preview.entryId),
      ]);
      expect(results).toEqual([
        { status: 'fulfilled', value: expect.any(Number) },
        { status: 'fulfilled', value: null },
      ]);
      expect((await writer.peekRedo?.())?.toPromptIndex).toBe(1);
      expect((await redo(writer))?.toPromptIndex).toBe(1);
    } finally {
      await writer.close();
    }
  });

  it('refuses a replacement redo at the same index without popping either entry', async () => {
    const writer = await new DefaultSessionStore({ dir: sessionsDir }).create({
      id: 'redo-replaced',
      model: 'm',
      provider: 'p',
    });
    try {
      await prompt(writer, 0, null, 'one');
      await prompt(writer, 1, 'one', 'two');
      const original = await journal(writer);
      await writer.truncateToCheckpoint(1, []);
      const first = await journal(writer);
      const restore = writer.restoreRedo?.bind(writer);
      if (!restore) throw new Error('Expected file-backed redo');
      let second = '';
      vi.spyOn(writer, 'restoreRedo').mockImplementationOnce(async (...args) => {
        await writer.truncateToCheckpoint(1, []);
        second = await journal(writer);
        return restore(...args);
      });
      const replaced = vi.fn();
      expect(await redo(writer, replaced)).toBeNull();
      expect(replaced).not.toHaveBeenCalled();
      expect(await journal(writer)).toBe(second);
      expect(await redo(writer)).not.toBeNull();
      expect((await journal(writer)).startsWith(first)).toBe(true);
      expect(await redo(writer)).not.toBeNull();
      expect((await journal(writer)).startsWith(original)).toBe(true);
      expect(await redo(writer)).toBeNull();
    } finally {
      await writer.close();
    }
  });

  it.each(['history', 'combined'])('does not report a stale %s redo as restored', async (mode) => {
    const writer = await new DefaultSessionStore({ dir: sessionsDir }).create({
      id: 'redo-invalidated',
      model: 'm',
      provider: 'p',
    });
    try {
      await prompt(writer, 0, null, 'one');
      await prompt(writer, 1, 'one', 'two');
      if (mode === 'history') await writer.truncateToCheckpoint(1, []);
      else await rewind(writer, 1);

      // A new checkpoint invalidates the stash between the peek and journal restore.
      const restore = writer.restoreRedo?.bind(writer);
      if (!restore) throw new Error('Expected a file-backed writer');
      vi.spyOn(writer, 'restoreRedo').mockImplementationOnce(async () => {
        await writer.writeCheckpoint(2, 'new turn');
        return restore();
      });
      const live = state();
      const onMessagesReplaced = vi.fn();
      const pending = redoLastRewind({
        session: writer,
        state: live,
        sessionsDir,
        projectRoot: root,
        onMessagesReplaced,
      });
      if (mode === 'history') await expect(pending).resolves.toBeNull();
      else await expect(pending).rejects.toThrow('1 file(s) already reapplied');
      expect(live.replaceMessages).not.toHaveBeenCalled();
      expect(onMessagesReplaced).not.toHaveBeenCalled();
      expect(await journal(writer)).toContain('new turn');
      expect(await fs.readFile(fileA, 'utf8')).toBe('two');
    } finally {
      await writer.close();
    }
  });

  it('refuses without changing anything when a file was edited after the rewind', async () => {
    const writer = await new DefaultSessionStore({ dir: sessionsDir }).create({
      id: 'redo-b',
      model: 'm',
      provider: 'p',
    });
    await prompt(writer, 0, null, 'one');
    await prompt(writer, 1, 'one', 'two');
    await rewind(writer, 1);
    await fs.writeFile(fileA, 'edited by hand');
    const journalAfterRewind = await journal(writer);

    const result = await redo(writer);
    expect(result?.conflicts.join()).toMatch(/changed since the rewind/);
    expect(result?.restoredEvents).toBe(0);
    expect(await fs.readFile(fileA, 'utf8')).toBe('edited by hand');
    expect(await journal(writer)).toBe(journalAfterRewind);
    await writer.close();
  });

  it('refuses when the kept part of the journal changed after the rewind', async () => {
    const writer = await new DefaultSessionStore({ dir: sessionsDir }).create({
      id: 'redo-f',
      model: 'm',
      provider: 'p',
    });
    await prompt(writer, 0, null, 'one');
    await prompt(writer, 1, 'one', 'two');
    await rewind(writer, 1);
    // Something rewrote history the rewind kept (another tool, a bad merge).
    const file = journalPath(writer);
    const content = await fs.readFile(file, 'utf8');
    await fs.writeFile(file, content.replace('prompt 0', 'prompt X'));

    expect(await redo(writer)).toBeNull();
    expect(await fs.readFile(fileA, 'utf8')).toBe('one');
    await writer.close();
  });

  it('a new prompt ends the redo history', async () => {
    const writer = await new DefaultSessionStore({ dir: sessionsDir }).create({
      id: 'redo-c',
      model: 'm',
      provider: 'p',
    });
    await prompt(writer, 0, null, 'one');
    await prompt(writer, 1, 'one', 'two');
    await rewind(writer, 1);
    await prompt(writer, 1, 'one', 'three');
    expect(await redo(writer)).toBeNull();
    await writer.close();
  });

  it('two rewinds are redone newest first, back to the original', async () => {
    const writer = await new DefaultSessionStore({ dir: sessionsDir }).create({
      id: 'redo-d',
      model: 'm',
      provider: 'p',
    });
    await prompt(writer, 0, null, 'one');
    await prompt(writer, 1, 'one', 'two');
    await prompt(writer, 2, 'two', 'three');
    const before = await journal(writer);

    await rewind(writer, 2);
    await rewind(writer, 1);
    expect(await fs.readFile(fileA, 'utf8')).toBe('one');

    expect((await redo(writer))?.toPromptIndex).toBe(1);
    expect(await fs.readFile(fileA, 'utf8')).toBe('two');
    expect((await redo(writer))?.toPromptIndex).toBe(2);
    expect(await fs.readFile(fileA, 'utf8')).toBe('three');
    expect((await journal(writer)).startsWith(before)).toBe(true);
    await writer.close();
  });

  it('keeps a rewound subagent transcript for the redo instead of deleting it', async () => {
    const emit = vi.fn();
    const writer = await new DefaultSessionStore({ dir: sessionsDir, events: { emit } }).create({
      id: 'redo-e',
      model: 'm',
      provider: 'p',
    });
    await prompt(writer, 0, null, 'one');
    const transcript = path.join(sessionsDir, 'subagents', 'child.jsonl');
    await fs.mkdir(path.dirname(transcript), { recursive: true });
    await fs.writeFile(transcript, '{"type":"session_start"}\n');
    await writer.append({ type: 'user_input', ts: ts(), content: 'prompt 1' });
    await writer.writeCheckpoint(1, 'prompt 1');
    await writer.append({
      type: 'agent_session_linked',
      ts: ts(),
      agentId: 'child',
      agentSessionId: 'child',
      transcriptPath: transcript,
    } as never);
    await writer.flush();

    await rewind(writer, 1);
    await expect(fs.access(transcript)).rejects.toThrow();
    // Stashed, not deleted: no deletion event claims it.
    expect(emit.mock.calls.map((c) => c[0])).not.toContain('session.rewind_subagents_deleted');
    await redo(writer);
    expect(await fs.readFile(transcript, 'utf8')).toContain('session_start');
    await writer.close();
  });
});
