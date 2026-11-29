import { afterEach, expect, it, vi } from 'vitest';
import { withFileLock } from '../src/atomic-write.js';

const fs = vi.hoisted(() => ({
  open: vi.fn(),
  stat: vi.fn(),
  access: vi.fn(),
  readFile: vi.fn(),
  unlink: vi.fn(),
  watch: vi.fn(),
}));
vi.mock('node:fs', async (original) => ({
  ...(await original<typeof import('node:fs')>()),
  watch: fs.watch,
}));
vi.mock('node:fs/promises', () => ({
  open: fs.open,
  stat: fs.stat,
  access: fs.access,
  readFile: fs.readFile,
  unlink: fs.unlink,
}));
afterEach(() => vi.useRealTimers());

it.each([9, 10, 11])(
  'honors a 10 ms lock deadline when the release event arrives at %i ms',
  async (releaseAt) => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const watcher = Promise.withResolvers<() => void>();
    const close = vi.fn();
    fs.watch.mockImplementation((_dir, onChange: (event: string, file: string) => void) => {
      watcher.resolve(() => onChange('rename', '.state.json.lock'));
      return { close, on: vi.fn() };
    });
    fs.stat.mockResolvedValue({ mtimeMs: 1_000 });
    fs.access.mockResolvedValue(undefined);
    const handle = {
      writeFile: vi.fn(async (token: string) => {
        fs.readFile.mockResolvedValue(token);
      }),
      close: vi.fn().mockResolvedValue(undefined),
    };
    fs.open
      .mockRejectedValueOnce(Object.assign(new Error('held'), { code: 'EEXIST' }))
      .mockResolvedValue(handle);
    fs.unlink.mockResolvedValue(undefined);
    const callback = vi.fn(async () => 'acquired');
    const result = withFileLock('state.json', callback, { timeoutMs: 10 }).catch(
      (error: unknown) => error,
    );
    const release = await watcher.promise;
    // Dispatch the queued watcher event after a stalled event loop, before the timer callback runs.
    vi.setSystemTime(1_000 + releaseAt);
    release();
    if (releaseAt < 10) {
      expect(await result).toBe('acquired');
      expect(callback).toHaveBeenCalledOnce();
    } else {
      expect(await result, 'expired lock waiter must not enter its callback').toMatchObject({
        message: 'Timed out waiting for file lock: state.json',
      });
      expect(callback).not.toHaveBeenCalled();
    }
    expect(close).toHaveBeenCalledOnce();
  },
);
