import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

const boot = vi.hoisted(() => ({
  order: [] as string[],
  adopted: [] as unknown[],
  host: [] as unknown[][],
}));
vi.mock('@wrongstack/core/utils', () => ({
  buildChildEnv: () => ({ HOME: '/home/ada', SHELL: '/bin/zsh' }),
  hardenWin32ExecutableSearch: () => {},
  wstackGlobalRoot: () => '/home/ada/.wrongstack',
}));
vi.mock('../engine/login-path', () => ({
  systemLoginPathHost: (...args: unknown[]) => {
    boot.host.push(args);
    return { fake: 'host' };
  },
  adoptLoginPath: (host: unknown) => {
    boot.order.push('adoptLoginPath');
    boot.adopted.push(host);
  },
}));
vi.mock('@wrongstack/webui-server', () => ({
  startWebUI: async () => {
    boot.order.push('startWebUI');
    return { httpPort: 14201 };
  },
}));
vi.mock('../engine/stop-request', () => ({ stopGracefully: vi.fn(), watchStopRequest: vi.fn() }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('macOS/Linux: the engine takes the login shell PATH before the backend (and MCP) starts', async () => {
  vi.stubGlobal(
    'process',
    Object.assign(Object.create(process), {
      platform: 'linux',
      argv: ['bun', 'engine', '--port', '14201'],
    }),
  );
  vi.stubEnv('WEBUI_TOKEN', 'login-path-fixture');
  vi.stubEnv('WRONGSTACK_DESKTOP_EMPTY_DIST', 'fixture');
  for (const name of [
    'WRONGSTACK_DESKTOP_HOST_PID',
    'WRONGSTACK_DESKTOP_SPARE_CLAIM',
    'WRONGSTACK_DESKTOP_STOP_FILE',
    'WRONGSTACK_DESKTOP_RESTORE_READY',
  ])
    vi.stubEnv(name, undefined);
  await import('../engine/main');
  expect(boot.order).toEqual(['adoptLoginPath', 'startWebUI']);
  expect(boot.host).toEqual([
    [
      join('/home/ada/.wrongstack', 'cache', 'desktop-login-path.json'),
      { HOME: '/home/ada', SHELL: '/bin/zsh' },
    ],
  ]);
  expect(boot.adopted).toEqual([{ fake: 'host' }]);
});
