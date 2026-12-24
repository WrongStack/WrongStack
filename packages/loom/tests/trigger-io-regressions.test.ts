import { promises as fsp, mkdtempSync, rmSync } from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeFileAtomic } from '../src/fs-util.js';
import { ProjectWatcher } from '../src/triggers/watch.js';
import { WebhookServer } from '../src/triggers/webhook.js';

const windows = process.platform === 'win32';

/** A sender that announces a body and never finishes it. */
async function halfRequest(server: WebhookServer): Promise<net.Socket> {
  server.setRoutes([{ key: 'k', path: '/h', secret: 's', github: false, events: [] }]);
  const port = await server.listen(0);
  const socket = net.connect(port, '127.0.0.1');
  socket.on('error', () => undefined);
  await new Promise<void>((resolve) => socket.once('connect', () => resolve()));
  // 100-continue proves the server is inside the request before the test goes on.
  const reading = new Promise<void>((resolve) => socket.once('data', () => resolve()));
  socket.write(
    'POST /h HTTP/1.1\r\nHost: x\r\nExpect: 100-continue\r\nContent-Length: 1000\r\n\r\n',
  );
  await reading;
  socket.write('{"half":');
  return socket;
}

describe('loom trigger input and output', () => {
  const cleanups: (() => unknown)[] = [];
  afterEach(async () => {
    vi.restoreAllMocks();
    for (const cleanup of cleanups.splice(0)) await cleanup();
  });

  it('survives a webhook sender that hangs up inside the body (F3322)', async () => {
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown) => rejections.push(reason);
    process.on('unhandledRejection', onRejection);
    cleanups.push(() => process.off('unhandledRejection', onRejection));
    const server = new WebhookServer(async () => ({ status: 202, body: {} }));
    const handle = vi.spyOn(server as unknown as { handle(): Promise<void> }, 'handle');
    const socket = await halfRequest(server);
    socket.destroy();
    await expect(handle.mock.results[0]?.value).resolves.toBeUndefined();
    await server.close();
    expect(rejections).toEqual([]);
  });

  it('stops although a sender never finishes its request (F3324)', async () => {
    const server = new WebhookServer(async () => ({ status: 202, body: {} }));
    const socket = await halfRequest(server);
    cleanups.push(() => socket.destroy());
    const late = new Promise((resolve) => setTimeout(() => resolve('still open'), 6_000));
    expect(await Promise.race([server.close().then(() => 'closed'), late])).toBe('closed');
  }, 15_000);

  it.runIf(windows)('waits for a reader that briefly blocks the replace (F3323)', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'loom-io-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'run.json');
    await writeFileAtomic(file, 'old');
    const reader = await fsp.open(file, 'r');
    const closed = new Promise<void>((resolve) =>
      setTimeout(() => void reader.close().then(resolve), 150),
    );
    await expect(writeFileAtomic(file, 'new')).resolves.toBeUndefined();
    await closed;
    expect(await fsp.readFile(file, 'utf8')).toBe('new');
    expect(await fsp.readdir(dir)).toEqual(['run.json']);
  });

  it('ignores tool directories inside workspace packages (F3325)', () => {
    const watcher = new ProjectWatcher(mkdtempSync(path.join(os.tmpdir(), 'loom-watch-')));
    cleanups.push(() => watcher.close());
    watcher.setTriggers(new Map([['t', ['**/*.ts']]]));
    watcher.record('packages\\a\\node_modules\\dep\\index.d.ts');
    expect(watcher.changedAt.has('t')).toBe(false);
    watcher.record('packages/a/src/my_node_modules/index.ts');
    expect(watcher.changedAt.has('t')).toBe(true);
  });
});
