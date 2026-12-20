import { describe, expect, it, vi } from 'vitest';
import { requestSharedHelperScope } from '../../../scripts/binary/shared-helper-scope.js';

const optedIn = () => ({ WRONGSTACK_AGORA_HELPER_SCOPE: 'systemd-user' });
const agent = () =>
  '0::/user.slice/user-1000.slice/user@1000.service/app.slice/agora-agent-3-123-456-6.scope\n';

describe('standalone shared helper ownership', () => {
  it.each(['sage', 'mailbox', 'kanban', 'chronicle', 'codebase-index'])(
    'requests a user scope for %s alone',
    (name) => {
      const run = vi.fn(() => ({ status: 0 }));
      const env = { ...optedIn(), XDG_RUNTIME_DIR: '/run/user/1000', OTHER: 'not forwarded' };
      expect(requestSharedHelperScope(name, env, 'linux', agent, run)).toBe('requested');
      expect(env.WRONGSTACK_AGORA_HELPER_SCOPE).toBeUndefined();
      expect(run).toHaveBeenCalledExactlyOnceWith(
        '/usr/bin/busctl',
        [
          '--user',
          '--allow-interactive-authorization=no',
          '--timeout=500ms',
          'call',
          'org.freedesktop.systemd1',
          '/org/freedesktop/systemd1',
          'org.freedesktop.systemd1.Manager',
          'StartTransientUnit',
          'ssa(sv)a(sa(sv))',
          `wrongstack-${name}-${process.pid}.scope`,
          'fail',
          '1',
          'PIDs',
          'au',
          '1',
          String(process.pid),
          '0',
        ],
        {
          stdio: 'ignore',
          timeout: 750,
          env: { XDG_RUNTIME_DIR: '/run/user/1000', DBUS_SESSION_BUS_ADDRESS: undefined },
        },
      );
    },
  );

  it('does not request scope changes outside opted-in Linux agent helpers', () => {
    const run = vi.fn(() => ({ status: 0 }));
    for (const os of ['win32', 'darwin'] as const) {
      expect(requestSharedHelperScope('sage', optedIn(), os, agent, run)).toBe('disabled');
    }
    for (const name of ['session-catalog', 'governance', 'other']) {
      expect(requestSharedHelperScope(name, optedIn(), 'linux', agent, run)).toBe('disabled');
    }
    expect(requestSharedHelperScope('sage', {}, 'linux', agent, run)).toBe('disabled');
    expect(requestSharedHelperScope('sage', optedIn(), 'linux', () => '0::/other.scope', run)).toBe(
      'disabled',
    );
    expect(run).not.toHaveBeenCalled();
  });

  it('keeps daemon startup available when procfs or systemd is unavailable', () => {
    const absent = (): never => {
      throw new Error('ENOENT');
    };
    expect(requestSharedHelperScope('sage', optedIn(), 'linux', absent, absent)).toBe(
      'unavailable',
    );
    for (const status of [null, 1]) {
      expect(requestSharedHelperScope('sage', optedIn(), 'linux', agent, () => ({ status }))).toBe(
        'unavailable',
      );
    }
  });
});
