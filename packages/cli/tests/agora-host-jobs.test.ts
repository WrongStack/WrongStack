import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import * as path from 'node:path';
import type { Tool } from '@wrongstack/contracts/types';
import { expect, it, vi } from 'vitest';
import { coordinateAgoraJob, isSharedGitWrite } from '../src/agora/host-jobs.js';

it('limits concurrent approved workloads without posting per job and closes the perf window on failure', async () => {
  const root = path.resolve('.temp_files');
  await mkdir(root, { recursive: true });
  const lockDir = await mkdtemp(path.join(root, 'agora-jobs-'));
  const target = '/home/fixture/.cache/agora/cargo';
  const signal = AbortSignal.timeout(8_000);
  const hold = Promise.withResolvers<void>();
  const started = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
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
  const wrapped = coordinateAgoraJob(tool, target, {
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
    hold.resolve();
    await Promise.all(running);
    await expect(wrapped.execute(perf, ctx, { signal })).rejects.toThrow('benchmark failed');
  } finally {
    hold.resolve();
    await Promise.allSettled(running);
    await rm(lockDir, { recursive: true, force: true });
  }
});

it('allows an approved workload on Windows without the Linux-only prefix checks', async () => {
  const root = path.resolve('.temp_files');
  await mkdir(root, { recursive: true });
  const lockDir = await mkdtemp(path.join(root, 'agora-jobs-win-'));
  const execute = vi.fn(async () => 'ok');
  const tool: Tool = {
    name: 'bash',
    description: 'fixture',
    permission: 'confirm',
    mutating: true,
    inputSchema: { type: 'object' },
    execute,
  };
  const wrapped = coordinateAgoraJob(tool, 'C:\\cache\\agora\\cargo', {
    platform: 'win32',
    lockDir,
  });
  const ctx = { cwd: lockDir } as Parameters<Tool['execute']>[1];
  const signal = AbortSignal.timeout(8_000);
  try {
    await expect(wrapped.execute({ command: 'cargo test --quiet' }, ctx, { signal })).resolves.toBe(
      'ok',
    );
    expect(execute).toHaveBeenCalledTimes(1);
    await expect(
      wrapped.execute({ command: 'git push origin main' }, ctx, { signal }),
    ).rejects.toThrow('Use agora_work');
    expect(execute).toHaveBeenCalledTimes(1);
  } finally {
    await rm(lockDir, { recursive: true, force: true });
  }
});

it('refuses shared git writes behind global options, wrappers and inline aliases', () => {
  const writes = [
    'git push origin main',
    'git --no-pager -C . commit -m x',
    'git --git-dir=.git --work-tree=. push',
    'git --git-dir .git push',
    'git -c core.pager=cat -c user.name=x reset --hard',
    'git -c alias.p=push p',
    'FOO=1 /usr/bin/git.exe stash',
    'echo ok && git rebase main',
    'cd sub; "git" checkout -- file',
    'git --namespace ns update-ref HEAD abc',
    'git config alias.st push',
    'git branch -D main',
    'git tag v1',
    'git fetch origin',
    'git p',
    'gi"t" push',
    'g\\it push',
    'bash -c "git push"',
    "pwsh -Command 'git -C . commit -m x'",
    'eval "git reset --hard"',
    'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=alias.status GIT_CONFIG_VALUE_0=push git status',
    'echo $(git push)',
    'git diff --output=shared.patch',
    'git diff --output shared.patch',
    'git log --output=leak.patch -3',
    'git -C . show --output=leak.patch HEAD',
  ];
  const reads = [
    'git status',
    'git --no-pager log --oneline',
    'git -C packages diff HEAD~1',
    'git show HEAD:push',
    'gitk --all',
    'git log --grep=push --oneline',
    'git diff --stat -- packages/add.ts',
    'git -c core.pager=cat show HEAD',
    'git --version',
    'git diff --output-indicator-new=% HEAD~1',
    'bash -c "git status"',
  ];
  for (const line of writes) expect(isSharedGitWrite(line), line).toBe(true);
  for (const line of reads) expect(isSharedGitWrite(line), line).toBe(false);
});
it.runIf(process.platform === 'win32')(
  'E3 observes BelowNormal and isolated target inside a real PowerShell job',
  async () => {
    const { pwshTool } = await import('@wrongstack/tools');
    const root = path.resolve('.temp_files');
    await mkdir(root, { recursive: true });
    const lockDir = await mkdtemp(path.join(root, 'agora-job-'));
    try {
      const target = path.join(lockDir, 'own target');
      const wrapped = coordinateAgoraJob(pwshTool, target, { lockDir });
      const ctx = { workingDir: lockDir, projectRoot: lockDir } as Parameters<Tool['execute']>[1];
      const opts = { signal: AbortSignal.timeout(15000) };
      const output = await wrapped.execute(
        {
          command:
            '(Get-Process -Id $PID).PriorityClass.ToString(); $env:CARGO_TARGET_DIR # cargo test',
        },
        ctx,
        opts,
      );
      expect(output).toMatchObject({ output: expect.stringContaining('BelowNormal') });
      expect(output).toMatchObject({ output: expect.stringContaining(target) });
      await expect(
        wrapped.execute({ command: 'cargo test --target-dir shared' }, ctx, opts),
      ).rejects.toThrow('isolated');
    } finally {
      await rm(lockDir, { recursive: true, force: true });
    }
  },
  20000,
);

it('recognizes git behind a Windows path, quoted or not', () => {
  const git = String.raw`"C:\Program Files\Git\cmd\git.exe"`;
  for (const line of [
    `& ${git} push origin main`,
    `${git} commit -m x`,
    `cmd /c ${git} -C repo reset --hard`,
    String.raw`C:\Git\cmd\git.exe rm -f a.ts`,
  ])
    expect(isSharedGitWrite(line), line).toBe(true);
  for (const line of [
    `& ${git} status`,
    String.raw`C:\Git\cmd\git.exe log -1`,
    String.raw`node C:\tools\widget rm`,
  ])
    expect(isSharedGitWrite(line), line).toBe(false);
});
