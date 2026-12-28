import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { readHqAuthFile } from '@wrongstack/hq';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseArgs } from '../src/arg-parser.js';
import { handleHqShortCircuit } from '../src/boot/short-circuit-hq.js';
import type { SubcommandDeps } from '../src/subcommands/contracts.js';
import { hqCmd } from '../src/subcommands/handlers/hq.js';

const startHqServer = vi.hoisted(() => vi.fn());
vi.mock('../src/hq-server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/hq-server.js')>()),
  startHqServer,
}));

let dataDir: string;
beforeEach(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hq-token-flags-'));
  startHqServer.mockReset().mockRejectedValue(new Error('stop here'));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(dataDir, { recursive: true, force: true });
});

/** `wstack hq …` through the real argv parser. */
function hq(...argv: string[]) {
  const { flags, positional } = parseArgs(['hq', ...argv, '--data-dir', dataDir]);
  const write = () => undefined;
  const renderer = { write, writeLine: write, writeError: write, writeWarning: write };
  return {
    flags,
    run: () => hqCmd(positional.slice(1), { renderer, flags } as unknown as SubcommandDeps),
  };
}

it('refuses a --ttl without a value instead of minting a token that never expires', async () => {
  for (const ttl of ['--ttl', '--ttl=']) {
    expect(await hq('token', 'create', 'ci', ttl).run(), ttl).toBe(1);
  }
  expect((await readHqAuthFile(dataDir)).browserTokens ?? []).toHaveLength(0);
  expect(await hq('token', 'create', 'ci', '--ttl', '1h').run()).toBe(0);
  expect((await readHqAuthFile(dataDir)).browserTokens?.[0]?.expiresAt).toBeTruthy();
});

it('refuses to serve with a --hq-token-ttl that has no value', async () => {
  const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  for (const ttl of ['--hq-token-ttl', '--hq-token-ttl=']) {
    const { flags } = hq('serve', '--port', '39171', ttl);
    expect(await handleHqShortCircuit({ ...flags }), ttl).toBe(1);
    expect(String(stderr.mock.lastCall?.[0])).toContain('Invalid --hq-token-ttl');
    const renderer = { write: vi.fn(), writeError: vi.fn(), writeWarning: vi.fn() };
    const deps = { renderer, flags } as unknown as SubcommandDeps;
    expect(await hqCmd(['serve'], deps), ttl).toBe(1);
    expect(renderer.writeError.mock.lastCall?.[0]).toContain('Invalid --hq-token-ttl');
  }
  expect(startHqServer).not.toHaveBeenCalled();
});

it('takes the documented -c as --client for create, list and revoke', async () => {
  expect(await hq('token', 'create', '-c', 'publisher').run()).toBe(0);
  const auth = await readHqAuthFile(dataDir);
  expect(auth.browserTokens ?? []).toHaveLength(0);
  const [token] = auth.clientTokens ?? [];
  expect(token?.label).toBe('publisher');
  expect(await hq('token', 'revoke', '-c', token?.id ?? '').run()).toBe(0);
  expect((await readHqAuthFile(dataDir)).clientTokens ?? []).toHaveLength(0);
});
