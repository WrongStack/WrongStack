import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BrowserSessionManager } from '../src/manager.js';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function makeFakeBrowser() {
  const state = { closeCalls: 0, closed: false };
  const page = {
    on: () => {},
    url: () => 'http://127.0.0.1:8080/',
    title: async () => '',
    goto: async () => {},
  };
  const context = {
    newPage: async () => page,
    close: async () => {},
    on: () => undefined,
    route: async () => {},
    tracing: { start: async () => {}, stop: async () => {} },
    browser: () => browser,
  };
  const browser = {
    isConnected: () => !state.closed,
    on: () => {},
    close: async () => {
      state.closed = true;
      state.closeCalls++;
    },
    newContext: async () => context,
  };
  return { browser, state };
}

describe('BrowserSessionManager.ensureBrowser shared launch lifetime (F3134)', () => {
  it('does not clear pending launch when another caller aborts before awaiting', async () => {
    const gates = [deferred<unknown>(), deferred<unknown>()];
    const fakes = [makeFakeBrowser(), makeFakeBrowser()];
    let launches = 0;

    const mgr = new BrowserSessionManager(
      { artifactRoot: path.join(os.tmpdir(), 'bt-f3134'), allowPrivateHosts: true },
      () => gates[launches++]!.promise as never,
    );

    const p1 = mgr.open('a', { trace: false }, new AbortController().signal);
    await Promise.resolve();

    const c2 = new AbortController();
    const p2 = mgr
      .open('b', { url: 'http://127.0.0.1:8080/', trace: false }, c2.signal)
      .catch((e) => e);
    c2.abort(new Error('b aborted'));
    await p2;

    const p3 = mgr.open('c', { trace: false }, new AbortController().signal);
    await Promise.resolve();

    expect(launches).toBe(1);
    gates[0]!.resolve(fakes[0]!.browser);
    await Promise.all([p1, p3]);
    await mgr.dispose();
    expect(fakes[0]!.state.closeCalls).toBe(1);
  });
});
