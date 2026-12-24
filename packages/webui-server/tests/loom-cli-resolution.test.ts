/**
 * F3303: `resolveCli` kept its first answer for the life of the process. The
 * reasons it gives ask the user to install or update the CLI, and a version
 * probe can time out on a busy machine, so a failure must be looked up again.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let root: string;
let cli: string;
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'loom-cli-'));
  cli = path.join(root, 'cli.js');
  vi.stubEnv('WRONGSTACK_LOOM_WSTACK', cli);
  vi.resetModules();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

const reportVersion = () => writeFileSync(cli, "console.log('WrongStack 1.2.3');\n");

describe('resolveCli', () => {
  it('finds a CLI installed after the first lookup failed', async () => {
    const { resolveCli } = await import('../src/server/loom-cli.js');
    const start = Date.now();
    const now = vi.spyOn(Date, 'now').mockReturnValue(start);
    expect(await resolveCli(root)).toHaveProperty('reason');
    reportVersion();
    // The failure is reused briefly, so a listing does not start a process each time.
    now.mockReturnValue(start + 1_000);
    expect(await resolveCli(root)).toHaveProperty('reason');
    now.mockReturnValue(start + 60_000);
    expect(await resolveCli(root)).toEqual({
      cli: { command: process.execPath, prefix: [cli] },
    });
  });

  it('keeps a found CLI and shares one lookup between concurrent callers', async () => {
    reportVersion();
    const { resolveCli } = await import('../src/server/loom-cli.js');
    const first = resolveCli(root);
    expect(resolveCli(root)).toBe(first);
    expect(await first).toHaveProperty('cli');
    const later = Date.now() + 60 * 60_000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    expect(resolveCli(root)).toBe(first);
  });
});
