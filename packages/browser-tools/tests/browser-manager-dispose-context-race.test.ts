/**
 * Regression tests for BrowserSessionManager.openSession() racing dispose() (F3086):
 * when dispose() completes while browser.newContext(), context.newPage(), or
 * context.route() is suspended, open() must close the created BrowserContext,
 * leave no session registered, and reject with a disposed error.
 */
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BrowserSessionManager } from '../src/manager.js';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('BrowserSessionManager dispose() during context/page setup (F3086)', () => {
  const artifactRoot = path.join(os.tmpdir(), `ws-f3086-vitest-${process.pid}`);

  it.each(['newContext', 'newPage', 'route'] as const)(
    'closes the BrowserContext and leaves no live session when dispose() fires during %s',
    async (stage) => {
      let contextCloses = 0;
      const entered = deferred();
      const release = deferred();

      const fakeBrowser = {
        isConnected: () => true,
        on: () => {},
        close: async () => {},
        newContext: async () => {
          if (stage === 'newContext') {
            entered.resolve();
            await release.promise;
          }
          return {
            browser: () => fakeBrowser,
            close: async () => {
              contextCloses += 1;
            },
            on: () => undefined,
            route: async () => {
              if (stage === 'route') {
                entered.resolve();
                await release.promise;
              }
            },
            tracing: { start: async () => {}, stop: async () => {} },
            newPage: async () => {
              if (stage === 'newPage') {
                entered.resolve();
                await release.promise;
              }
              return {
                on: () => {},
                url: () => 'about:blank',
                title: async () => '',
                goto: async () => {},
              };
            },
          };
        },
      } as never;

      const manager = new BrowserSessionManager({ artifactRoot }, async () => fakeBrowser);
      const openError = manager.open('owner-1', {}, new AbortController().signal).then(
        () => null,
        (error: unknown) => error,
      );

      await entered.promise;
      await manager.dispose();
      release.resolve();

      const error = await openError;
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toMatch(/disposed/);
      expect(contextCloses).toBeGreaterThanOrEqual(1);
      expect(await manager.liveSessions()).toEqual([]);
      expect(manager.isIdle()).toBe(true);
    },
  );
});
