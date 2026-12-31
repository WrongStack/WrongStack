import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { SessionWriter } from '@wrongstack/contracts/types/session';
import { DefaultSessionStore } from '@wrongstack/core/storage';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSessionCheckpointHandlers } from '../src/server/session-checkpoint-handlers.js';

let root: string;
let sessions: string;
let writer: SessionWriter;
let created: string;
const replaceMessages = vi.fn();
const sent: Array<{ success?: unknown; message?: unknown }> = [];

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-checkpoint-modes-'));
  sessions = path.join(root, 'sessions');
  await fs.mkdir(sessions);
  sent.length = 0;
  replaceMessages.mockReset();
  writer = await new DefaultSessionStore({ dir: sessions }).create({
    id: '',
    model: 'm',
    provider: 'p',
  });
  created = path.join(root, 'new.ts');
  for (const index of [0, 2]) {
    await writer.append({ type: 'user_input', ts: new Date().toISOString(), content: `p${index}` });
    await writer.writeCheckpoint(index, `p${index}`);
  }
  await fs.writeFile(created, 'x');
  writer.recordFileChange({ path: created, action: 'created', before: null, after: 'x' });
  await writer.flush?.();
});

afterEach(async () => {
  await writer.close();
  await fs.rm(root, { recursive: true, force: true });
});

const journal = () => fs.readFile(path.join(sessions, `${writer.id}.jsonl`), 'utf8');

async function rewind(mode: string, checkpointIndex: number) {
  const handlers = createSessionCheckpointHandlers({
    ctx: {
      getProjectRoot: () => root,
      isRunActive: () => false,
      sessionStartPayload: async () => ({}),
    },
    sendTo: (_ws: unknown, message: { payload: object }) => sent.push(message.payload),
    broadcastToAll: () => undefined,
    result: (_ws: unknown, success: boolean, message: string) => sent.push({ success, message }),
    actingSessionId: () => writer.id,
    ensureCurrentSession: () => true,
    serializeSessionTransition: async (fn: () => Promise<void>) => fn(),
    contextForMessage: () => ({ session: writer, state: { replaceMessages }, meta: {} }),
    sessionsDirectory: () => sessions,
  } as never);
  const expectedJournalRevision = createHash('sha256')
    .update(await journal())
    .digest('hex');
  await handlers.rewindSession(
    {} as never,
    {
      type: 'session.rewind',
      payload: { checkpointIndex, mode, expectedJournalRevision },
    } as never,
  );
  return sent.at(-1);
}

it('restores the conversation too after a files-only restore of the same checkpoint', async () => {
  expect(await rewind('files', 2)).toMatchObject({ success: true });
  await expect(fs.stat(created)).rejects.toThrow();
  expect(await rewind('both', 2)).toMatchObject({ success: true });
  expect(await journal()).not.toContain('file_snapshot');
});

it.each(['files', 'conversation', 'both'])(
  'refuses a %s restore of a checkpoint that does not exist and changes nothing',
  async (mode) => {
    const before = await journal();
    for (const index of [1, 9]) {
      expect(await rewind(mode, index)).toEqual({
        success: false,
        message: `Checkpoint ${index} not found`,
      });
    }
    expect(await journal()).toBe(before);
    expect(await fs.readFile(created, 'utf8')).toBe('x');
    expect(replaceMessages).not.toHaveBeenCalled();
  },
);
