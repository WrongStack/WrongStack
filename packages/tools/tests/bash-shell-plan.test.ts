import { afterEach, describe, expect, it } from 'vitest';
import { diagnoseBashism, pickShell, shellArgs } from '../src/_shell-pick.js';
import {
  applyShellPlanEnv,
  buildShellSpawnArgs,
  resolveBashShellPlan,
  SHELL_COMMAND_ENV_VAR,
} from '../src/bash-shell-plan.js';

describe('Windows Git Bash env command transport', () => {
  const originalShell = process.env['WRONGSTACK_SHELL'];

  afterEach(() => {
    if (originalShell === undefined) delete process.env['WRONGSTACK_SHELL'];
    else process.env['WRONGSTACK_SHELL'] = originalShell;
  });

  it('selects bash when WRONGSTACK_SHELL is bash, bash.exe, or git-bash on Windows', () => {
    expect(pickShell('win32', 'echo hi', { get: () => 'bash' })).toBe('bash');
    expect(pickShell('win32', 'echo hi', { get: () => 'bash.exe' })).toBe('bash');
    expect(pickShell('win32', 'echo hi', { get: () => 'git-bash' })).toBe('bash');
    expect(shellArgs('bash')).toEqual(['-c']);
    expect(diagnoseBashism('rm -rf /tmp/foo 2>/dev/null', 'bash')).toBeUndefined();
  });

  it('uses commandTransport: env for Windows Git Bash and keeps argv free of raw command text', () => {
    process.env['WRONGSTACK_SHELL'] = 'git-bash';
    const cmd = 'echo "quoted \\"value\\" /foo/bar" && printf ok';
    const { plan, winShellKind } = resolveBashShellPlan(cmd, { isWin: true, hermetic: false });

    expect(winShellKind).toBe('bash');
    expect(plan.commandTransport).toBe('env');
    expect(plan.argv).toEqual(['-c', `eval "$${SHELL_COMMAND_ENV_VAR}"`]);
    expect(plan.env).toEqual({ [SHELL_COMMAND_ENV_VAR]: cmd });

    const spawnArgs = buildShellSpawnArgs(plan);
    expect(spawnArgs).toEqual(['-c', `eval "$${SHELL_COMMAND_ENV_VAR}"`]);
    expect(spawnArgs.join(' ')).not.toContain('quoted');

    const env: NodeJS.ProcessEnv = { PATH: '/usr/bin' };
    applyShellPlanEnv(env, plan);
    expect(env[SHELL_COMMAND_ENV_VAR]).toBe(cmd);
    expect(env['PATH']).toBe('/usr/bin');
  });

  it('adds --noprofile --norc when hermetic is true for Windows Git Bash', () => {
    process.env['WRONGSTACK_SHELL'] = 'bash';
    const { plan } = resolveBashShellPlan('echo hi', { isWin: true, hermetic: true });
    expect(plan.commandTransport).toBe('env');
    expect(plan.argv).toEqual(['--noprofile', '--norc', '-c', `eval "$${SHELL_COMMAND_ENV_VAR}"`]);
  });

  it('keeps arg transport for cmd.exe and POSIX shells', () => {
    process.env['WRONGSTACK_SHELL'] = 'cmd';
    const winCmd = resolveBashShellPlan('echo hi', { isWin: true, hermetic: false });
    expect(winCmd.plan.commandTransport).toBe('arg');
    expect(buildShellSpawnArgs(winCmd.plan)).toEqual(['/s', '/c', '"echo hi"']);

    delete process.env['WRONGSTACK_SHELL'];
    const posix = resolveBashShellPlan('echo hi', { isWin: false, hermetic: false });
    expect(posix.plan.commandTransport).toBeUndefined();
    expect(buildShellSpawnArgs(posix.plan)).toEqual(['-c', 'echo hi']);
  });
});
