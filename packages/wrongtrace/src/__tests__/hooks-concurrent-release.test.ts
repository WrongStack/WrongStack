import { describe, expect, it, vi } from 'vitest';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const unlocks: Array<ReturnType<typeof deferred<{ ok: boolean }>>> = [];
let lockCalls = 0;
const fakeClient = {
  isAvailable: true,
  lockFile: vi.fn(async () => ({ ok: ++lockCalls === 1 })),
  getFileHealth: vi.fn(async () => ({ lock_owner: 'wrongstack:sess-b' })),
  unlockFile: vi.fn(() => {
    const d = deferred<{ ok: boolean }>();
    unlocks.push(d);
    return d.promise;
  }),
};

vi.mock('../gate.js', () => ({
  getWrongTrace: async () => fakeClient,
  preflightFileEdit: async () => ({ kind: 'allow', risk: null }),
}));

const { createWrongTraceHookPair } = await import('../hooks.js');

describe('WrongTrace postToolUse overlapping releases on one path', () => {
  it('shares the in-flight release set and survives a rejected unlock', async () => {
    const pair = createWrongTraceHookPair(() => 'unused', {}, new Map());
    const path = process.platform === 'win32' ? 'C:proja.ts' : '/proj/a.ts';
    const input = (sessionId: string) => ({
      toolName: 'edit',
      toolInput: { path },
      sessionId,
    });

    // Session A claims the path; session B races (daemon answers ok:false).
    await pair.preToolUse(input('sess-a'));
    await pair.preToolUse(input('sess-b'));

    const postA = pair.postToolUse(input('sess-a'));
    await vi.waitFor(() => expect(unlocks).toHaveLength(1));
    // B's daemon file-health says the lock is B's, so B releases too while A's
    // unlock is still in flight: both share the path's release set.
    const postB = pair.postToolUse(input('sess-b'));
    await vi.waitFor(() => expect(unlocks).toHaveLength(2));

    // A new claim waits on the in-flight releases; a rejected unlock must not
    // break that wait.
    const preC = pair.preToolUse(input('sess-c'));
    unlocks[0]!.reject(new Error('daemon went away'));
    await expect(postA).resolves.toBeUndefined();
    unlocks[1]!.resolve({ ok: true });
    await expect(postB).resolves.toBeUndefined();
    await expect(preC).resolves.toEqual({ action: 'allow' });
    expect(fakeClient.unlockFile).toHaveBeenCalledTimes(2);
  });
});
