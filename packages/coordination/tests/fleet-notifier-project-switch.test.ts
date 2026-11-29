import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FleetNotifier } from '../src/fleet-notifier.js';

const OLD_PROJECT = path.resolve('/tmp/fleet-notifier-old');
const NEW_PROJECT = path.resolve('/tmp/fleet-notifier-new');
let tmp = '';

function instance(port: number) {
  return {
    pid: process.pid,
    httpPort: port,
    host: '127.0.0.1',
    projectRoot: OLD_PROJECT,
    authToken: 'test-token',
  };
}

beforeEach(async () => {
  vi.useFakeTimers();
  tmp = await mkdtemp(path.join(os.tmpdir(), 'fleet-notifier-switch-'));
  await writeFile(
    path.join(tmp, 'webui-instances.json'),
    `${JSON.stringify({ instances: [instance(4201), instance(4202)] })}\n`,
    'utf8',
  );
});

afterEach(async () => {
  vi.useRealTimers();
  await rm(tmp, { recursive: true, force: true });
});

describe('FleetNotifier project re-scoping', () => {
  it('posts both cached targets when the project stays live', async () => {
    const posts: string[] = [];
    const notifier = new FleetNotifier({
      baseDir: tmp,
      projectRoot: OLD_PROJECT,
      selfPid: 0,
      post: async (url) => {
        posts.push(url);
      },
    });

    expect(await notifier.endpoints()).toHaveLength(2);
    notifier.notify();
    await vi.advanceTimersByTimeAsync(50);

    expect(posts).toHaveLength(2);
    notifier.dispose();
  });

  it('does not post stale targets after a switch during fan-out', async () => {
    let notifier!: FleetNotifier;
    let switched = false;
    const stalePosts: string[] = [];
    notifier = new FleetNotifier({
      baseDir: tmp,
      projectRoot: OLD_PROJECT,
      selfPid: 0,
      post: async (url) => {
        if (!switched) {
          switched = true;
          notifier.setProjectRoot(NEW_PROJECT);
          return;
        }
        stalePosts.push(url);
      },
    });

    expect(await notifier.endpoints()).toHaveLength(2);
    notifier.notify();
    await vi.advanceTimersByTimeAsync(50);

    expect(switched).toBe(true);
    expect(stalePosts).toHaveLength(0);
    notifier.dispose();
  });
});
