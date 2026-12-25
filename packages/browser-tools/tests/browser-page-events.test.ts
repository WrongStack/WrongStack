import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { chromium } from '@playwright/test';
import type { Context } from '@wrongstack/core/agent';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  browserClickTool,
  browserCloseTool,
  browserEvaluateTool,
  browserListTool,
  browserOpenTool,
  browserSnapshotTool,
  liveBrowser,
  shutdownBrowserTools,
} from '../src/tools.js';

const playwrightAvailable = (() => {
  try {
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
})();

const PAGE = `<title>First</title><h1>First page</h1>
<a id="blank" target="_blank" href="/two">two</a>
<button id="win" onclick="window.open('/two')">open</button>
<button id="ask" onclick="document.title = 'answer ' + confirm('Delete it?')">ask</button>
<button id="tell" onclick="alert('Saved')">tell</button>
<button id="throw" onclick="throw new Error('boom')">throw</button>
<button id="plain">plain</button>
<a id="file" href="/file">file</a>
<img src="http://169.254.169.254/x.png">`;

const opts = { signal: new AbortController().signal };
let root: string;
let server: http.Server;
let baseUrl: string;

/** One conversation's context; every conversation's agent is named `leader`. */
function conversation(id: string) {
  const hooks = new Set<() => void | Promise<void>>();
  const ctx = {
    agentId: 'leader',
    projectRoot: root,
    signal: new AbortController().signal,
    session: { id },
    registerAbortHook: (fn: () => void) => {
      hooks.add(fn);
      return () => hooks.delete(fn);
    },
  } as unknown as Context;
  return {
    ctx,
    stop: async () => {
      for (const hook of hooks) await hook();
    },
  };
}

async function open(ctx: Context): Promise<string> {
  const text = await browserOpenTool.execute({ url: baseUrl, trace: false }, ctx, opts);
  return JSON.parse(String(text)).id;
}

beforeAll(async () => {
  server = http.createServer((req, res) => {
    res.setHeader('content-type', 'text/html');
    if (req.url === '/two') {
      // A slow server: the tab is announced long after the click returned.
      setTimeout(() => res.end('<title>Second</title><h1>Second page</h1>'), 600);
      return;
    }
    if (req.url === '/file') {
      res.setHeader('content-disposition', 'attachment; filename="report.txt"');
      return res.end('x');
    }
    return res.end(PAGE);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('fixture server did not bind');
  baseUrl = `http://127.0.0.1:${address.port}/`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-browser-events-'));
  vi.stubEnv('WRONGSTACK_HOME', path.join(root, 'home'));
  vi.stubEnv('WRONGSTACK_BROWSER_PRIVATE_ORIGINS', new URL(baseUrl).origin);
});

afterEach(async () => {
  await shutdownBrowserTools();
  vi.unstubAllEnvs();
  await fs.rm(root, { recursive: true, force: true });
});

describe.skipIf(!playwrightAvailable)('what a page does by itself', () => {
  const click = async (ctx: Context, sessionId: string, selector: string) =>
    String(await browserClickTool.execute({ sessionId, selector }, ctx, opts));
  const snapshot = async (ctx: Context, sessionId: string) =>
    JSON.parse(String(await browserSnapshotTool.execute({ sessionId }, ctx, opts)));

  it.each(['#blank', '#win'])('follows the tab that %s opens, and goes back', async (selector) => {
    const { ctx } = conversation('one');
    const id = await open(ctx);
    expect(await click(ctx, id, selector)).toContain('opened a new tab');
    const second = await snapshot(ctx, id);
    expect(second.session.title).toBe('Second');
    expect(second.aria).toContain('Second page');

    const back = JSON.parse(
      String(await browserCloseTool.execute({ sessionId: id, tab: true }, ctx, opts)),
    );
    expect(back.title).toBe('First');
    expect((await snapshot(ctx, id)).aria).toContain('First page');
    await expect(browserCloseTool.execute({ sessionId: id, tab: true }, ctx, opts)).rejects.toThrow(
      'only tab',
    );
  });

  it('moves a live viewer to the new tab', async () => {
    const { ctx } = conversation('one');
    const id = await open(ctx);
    let frames = 0;
    const stop = await liveBrowser.watch(root, id, () => {
      frames++;
    });
    await vi.waitFor(() => expect(frames).toBeGreaterThan(0), { timeout: 10_000 });
    await click(ctx, id, '#win');
    frames = 0;
    await browserEvaluateTool.execute(
      { sessionId: id, expression: 'document.body.style.background = "red"' },
      ctx,
      opts,
    );
    await vi.waitFor(() => expect(frames).toBeGreaterThan(0), { timeout: 10_000 });
    await stop();
  });

  it('says that a question was answered with Cancel, and how to accept it', async () => {
    const { ctx } = conversation('one');
    const id = await open(ctx);
    const refused = await click(ctx, id, '#ask');
    expect(refused).toContain('confirm("Delete it?") and got Cancel');
    expect((await snapshot(ctx, id)).session.title).toBe('answer false');
    await browserEvaluateTool.execute(
      { sessionId: id, expression: 'window.confirm = () => true' },
      ctx,
      opts,
    );
    expect(await click(ctx, id, '#ask')).toBe('ok');
    expect((await snapshot(ctx, id)).session.title).toBe('answer true');
  });

  it('reports alerts, uncaught errors and downloads, each once', async () => {
    const { ctx } = conversation('one');
    const id = await open(ctx);
    expect(await click(ctx, id, '#tell')).toContain('alert("Saved")');
    expect(await click(ctx, id, '#throw')).toContain('Error: boom');
    const file = await click(ctx, id, '#file');
    const later = await snapshot(ctx, id);
    expect(file + JSON.stringify(later)).toContain('report.txt');
    expect(await click(ctx, id, '#plain')).toBe('ok');
  });

  it('lists a request the network policy refused once, with the reason', async () => {
    const { ctx } = conversation('one');
    const id = await open(ctx);
    const { network } = await snapshot(ctx, id);
    const refused = network.filter((entry: { url: string }) => entry.url.includes('169.254'));
    expect(refused).toHaveLength(1);
    expect(refused[0].error).toContain('blocked');
  });

  it("keeps a browser to its conversation, and open when another one's run stops", async () => {
    const one = conversation('one');
    const two = conversation('two');
    await open(one.ctx);
    const id = await open(two.ctx);
    const seen = JSON.parse(String(await browserListTool.execute({}, one.ctx, opts)));
    expect(seen).toHaveLength(1);
    expect(seen[0].ownerId).toBe('leader');
    await expect(click(one.ctx, id, '#plain')).rejects.toThrow('another agent');
    await one.stop();
    expect(await click(two.ctx, id, '#plain')).toBe('ok');
  });
});
