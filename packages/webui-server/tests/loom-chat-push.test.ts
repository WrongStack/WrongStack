import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoomChatPusher } from '../src/server/loom-chat-push.js';

/**
 * The chat push: a conversation learns its runs' new state from one coalesced
 * frame per burst, while an approval or ending goes out at once. Frames are
 * addressed by session and never broadcast.
 */

const state = (sessionId: string, marker: string) => ({
  sessionId,
  runs: [{ runId: 'lr_1', ref: 'user:gated', status: 'running' as const, message: marker }],
});

function setup(owners: Record<string, string[]>, delayMs = 500) {
  const sent: { sessionId: string; marker: string }[] = [];
  const reads: string[] = [];
  const pusher = new LoomChatPusher({
    owners: async (runId) => owners[runId] ?? [],
    state: async (sessionId) => {
      reads.push(sessionId);
      return state(sessionId, `read-${reads.length}`);
    },
    send: (sessionId, message) =>
      sent.push({ sessionId, marker: message.payload.runs[0]?.message ?? '' }),
    delayMs,
  });
  return { pusher, sent, reads };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('LoomChatPusher', () => {
  it('coalesces a burst of journal lines into one frame per conversation', async () => {
    const { pusher, sent, reads } = setup({ lr_1: ['s1'] });
    await pusher.runChanged('lr_1');
    await pusher.runChanged('lr_1');
    await pusher.runChanged('lr_1');
    expect(sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(500);
    expect(reads).toEqual(['s1']);
    expect(sent).toEqual([{ sessionId: 's1', marker: 'read-1' }]);
  });

  it('sends an approval or ending at once, without waiting for the window', async () => {
    const { pusher, sent } = setup({ lr_1: ['s1'] });
    await pusher.runChanged('lr_1', true);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(1);
  });

  it('reaches only the conversations that started the run', async () => {
    const { pusher, sent } = setup({ lr_1: ['s1', 's2'], lr_2: [] });
    await pusher.runChanged('lr_1');
    await pusher.runChanged('lr_2');
    await vi.advanceTimersByTimeAsync(500);
    expect(sent.map((frame) => frame.sessionId).sort()).toEqual(['s1', 's2']);
  });

  it('pushes again when a change lands while a read is in flight', async () => {
    let release: (() => void) | undefined;
    const sent: string[] = [];
    const pusher = new LoomChatPusher({
      owners: async () => ['s1'],
      state: () =>
        new Promise((resolve) => {
          release = () => resolve(state('s1', 'done'));
        }),
      send: (sessionId) => sent.push(sessionId),
      delayMs: 500,
    });
    await pusher.runChanged('lr_1');
    await vi.advanceTimersByTimeAsync(500); // the flush starts and blocks on the read
    expect(sent).toEqual([]);
    await pusher.runChanged('lr_1'); // arrives during the read
    release?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual(['s1']);
    await vi.advanceTimersByTimeAsync(500); // the second push for the missed change
    release?.(); // it reads again, so the second send needs its own answer
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual(['s1', 's1']);
  });

  it('drops queued pushes when stopped', async () => {
    const { pusher, sent } = setup({ lr_1: ['s1'] });
    await pusher.runChanged('lr_1');
    pusher.stop();
    await vi.advanceTimersByTimeAsync(500);
    expect(sent).toEqual([]);
  });
});
