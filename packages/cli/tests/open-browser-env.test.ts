import { afterEach, describe, expect, it, vi } from 'vitest';

// Stub the spawn: a real one would open a browser on the developer's desktop.
const spawned: Array<{ command: string; args: string[]; fail: () => void }> = [];
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  spawn: vi.fn((command: string, args: string[]) => {
    const entry = { command, args, fail: () => {} };
    spawned.push(entry);
    return {
      on: (event: string, fn: () => void) => {
        if (event === 'error') entry.fail = fn;
      },
      unref: () => {},
    };
  }),
}));

import { openBrowser } from '../src/auth-menu/loopback-server.js';

const url = 'https://example.com/auth?x=1';

afterEach(() => {
  spawned.length = 0;
  vi.unstubAllEnvs();
});

describe('openBrowser and $BROWSER', () => {
  it('hands the URL to $BROWSER as its one argument, with no shell', () => {
    // Agora sets BROWSER to its launcher, which offers the URL in its window.
    vi.stubEnv('BROWSER', ' /opt/agora/bin/agora-browser ');
    openBrowser(url);
    expect(spawned.map((s) => [s.command, ...s.args])).toEqual([
      ['/opt/agora/bin/agora-browser', url],
    ]);
  });

  it('falls back to the platform opener when $BROWSER cannot be spawned', () => {
    vi.stubEnv('BROWSER', 'firefox %s');
    openBrowser(url);
    spawned[0]?.fail();
    expect(spawned).toHaveLength(2);
    expect(spawned[1]?.command).not.toBe('firefox %s');
    expect(spawned[1]?.args).toContain(url);
  });

  it('uses the platform opener when $BROWSER is unset or blank', () => {
    vi.stubEnv('BROWSER', '   ');
    openBrowser(url);
    expect(spawned).toHaveLength(1);
    expect(['cmd', 'open', 'xdg-open']).toContain(spawned[0]?.command);
  });

  it('still refuses an unsafe URL before any launcher sees it', () => {
    vi.stubEnv('BROWSER', '/opt/agora/bin/agora-browser');
    openBrowser('https://example.com/&calc');
    openBrowser('file:///etc/passwd');
    expect(spawned).toHaveLength(0);
  });
});
