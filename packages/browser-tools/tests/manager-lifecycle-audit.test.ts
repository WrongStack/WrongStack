import { describe, expect, it } from 'vitest';
import { BrowserSessionManager } from '../src/manager.js';
import { abortable } from '../src/manager-support.js';

describe('browser-tools lifecycle and abortable safety (F77, F80)', () => {
  it('settles abortable cleanly when onAbort throws synchronously or rejects asynchronously', async () => {
    const ac1 = new AbortController();
    const p1 = abortable(
      ac1.signal,
      () => new Promise<string>(() => {}),
      () => {
        throw new Error('sync boom');
      },
    );
    ac1.abort(new Error('abort1'));
    await expect(p1).rejects.toThrow('abort1');

    const ac2 = new AbortController();
    const p2 = abortable(
      ac2.signal,
      () => new Promise<string>(() => {}),
      async () => {
        throw new Error('async boom');
      },
    );
    ac2.abort(new Error('abort2'));
    await expect(p2).rejects.toThrow('abort2');
  });

  it('clears viewers and stops screencast on dispose()', async () => {
    const mgr = new BrowserSessionManager({
      artifactsDir: '/tmp',
      operationTimeoutMs: 5000,
    } as any);
    let frameHandler: ((frame: any) => void) | undefined;
    let stopped = false;
    let detached = false;
    const fakeCdp = {
      on: (ev: string, fn: (frame: any) => void) => {
        if (ev === 'Page.screencastFrame') frameHandler = fn;
      },
      send: async (m: string) => {
        if (m === 'Page.stopScreencast') stopped = true;
      },
      detach: async () => {
        detached = true;
      },
    };
    (mgr as any).sessions.set('s1', {
      id: 's1',
      ownerId: 'o1',
      agentId: 'a1',
      page: { url: () => 'https://example.com', title: async () => 'Example' },
      context: { pages: () => [], newCDPSession: async () => fakeCdp, close: async () => {} },
      console: [],
      network: [],
      viewers: new Set(),
    });
    let framesAfterDispose = 0;
    let disposed = false;
    await mgr.watch('s1', () => {
      if (disposed) framesAfterDispose += 1;
    });
    await mgr.dispose();
    disposed = true;
    frameHandler?.({ sessionId: 1, data: 'x', metadata: { deviceWidth: 1, deviceHeight: 1 } });
    expect(framesAfterDispose).toBe(0);
    expect(stopped).toBe(true);
    expect(detached).toBe(true);
  });
});
