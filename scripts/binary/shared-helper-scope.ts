import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const shared = new Set(['sage', 'mailbox', 'kanban', 'chronicle', 'codebase-index']);

// Only the embedded daemon entry calls this, before loading the service. Ask
// the user manager to own this process, never a PID supplied by a caller.
export function requestSharedHelperScope(
  name: string,
  env = process.env,
  platform = process.platform,
  cgroup = () => readFileSync('/proc/self/cgroup', 'utf8'),
  run: (
    file: string,
    args: string[],
    options: import('node:child_process').SpawnSyncOptions,
  ) => { status: number | null } = spawnSync,
): 'disabled' | 'requested' | 'unavailable' {
  const enabled = env['WRONGSTACK_AGORA_HELPER_SCOPE'] === 'systemd-user';
  delete env['WRONGSTACK_AGORA_HELPER_SCOPE'];
  if (!enabled || platform !== 'linux' || !shared.has(name)) return 'disabled';
  try {
    if (!/^0::[^\n]*\/agora-agent-[a-zA-Z0-9_-]+\.scope$/m.test(cgroup())) return 'disabled';
    const result = run(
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
        env: {
          XDG_RUNTIME_DIR: env['XDG_RUNTIME_DIR'],
          DBUS_SESSION_BUS_ADDRESS: env['DBUS_SESSION_BUS_ADDRESS'],
        },
      },
    );
    // The D-Bus reply acknowledges a queued job, not completed placement.
    return result.status === 0 ? 'requested' : 'unavailable';
  } catch {
    // Missing procfs or a user manager must not prevent the normal IPC election.
    return 'unavailable';
  }
}
