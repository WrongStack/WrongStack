import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import * as path from 'node:path';
import type { Tool } from '@wrongstack/contracts/types';
import { expect, it, vi } from 'vitest';
import { coordinateAgoraJob } from '../src/agora/host-jobs.js';

it('announces an approved workload, limits concurrent jobs, and closes the perf window on failure', async () => {
  const root = path.resolve('.temp_files');
  await mkdir(root, { recursive: true });
  const lockDir = await mkdtemp(path.join(root, 'agora-jobs-'));
  const target = '/home/fixture/.cache/agora/cargo';
  const signal = AbortSignal.timeout(8_000);
  const hold = Promise.withResolvers<void>();
  const started = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const announce = vi.fn(async (_message: string) => {});
  const execute = vi.fn(async () => {
    const index = execute.mock.calls.length - 1;
    if (index < 2) {
      started[index]?.resolve();
      await hold.promise;
    } else throw new Error('benchmark failed');
  });
  const tool: Tool = {
    name: 'bash',
    description: 'fixture',
    permission: 'confirm',
    mutating: true,
    inputSchema: { type: 'object' },
    execute,
  };
  const wrapped = coordinateAgoraJob(tool, target, announce, () => {}, {
    platform: 'linux',
    lockDir,
  });
  const ctx = { cwd: lockDir } as Parameters<Tool['execute']>[1];
  const cargo = { command: `CARGO_TARGET_DIR="${target}" nice -n 19 ionice -c3 cargo test -j4` };
  const perf = { command: 'nice -n 19 ionice -c3 hyperfine test-command' };
  const running: Promise<unknown>[] = [];
  try {
    await expect(wrapped.execute({ command: 'cargo test' }, ctx, { signal })).rejects.toThrow(
      'nice',
    );
    running.push(wrapped.execute(cargo, ctx, { signal }));
    await Promise.race([started[0]?.promise, running[0]]);
    running.push(wrapped.execute(cargo, ctx, { signal }));
    await Promise.race([started[1]?.promise, running[1]]);
    expect(execute).toHaveBeenCalledTimes(2);
    await expect(wrapped.execute(cargo, ctx, { signal })).rejects.toThrow();
    await expect(wrapped.execute(perf, ctx, { signal })).rejects.toThrow();
    expect(announce).toHaveBeenCalledTimes(2);
    expect(announce.mock.calls.every(([message]) => message.startsWith('Starting cargo'))).toBe(
      true,
    );
    hold.resolve();
    await Promise.all(running);
    await expect(wrapped.execute(perf, ctx, { signal })).rejects.toThrow('benchmark failed');
    expect(announce.mock.calls.at(-2)?.[0]).toMatch(/^Starting benchmark/);
    expect(announce.mock.calls.at(-1)?.[0]).toMatch(/^Done: benchmark/);
  } finally {
    hold.resolve();
    await Promise.allSettled(running);
    await rm(lockDir, { recursive: true, force: true });
  }
});
