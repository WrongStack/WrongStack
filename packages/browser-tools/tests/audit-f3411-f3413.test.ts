import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import * as http from 'node:http';
import * as net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { resolveWstackPaths } from '@wrongstack/core/utils';
import { WRONGSTACK_SERVER_HEADER } from '@wrongstack/primitives';
import { describe, expect, it } from 'vitest';
import { BrowserSessionManager } from '../src/manager.js';
import { BrowserNetworkGuardProxy } from '../src/network-guard-proxy.js';
import { browserPrivateOrigins, withTransientPrivateOrigin } from '../src/policy.js';

function rawRequest(proxyPort: number, payload: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port: proxyPort });
    let data = '';
    let settled = false;
    const done = (val: string) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(val);
    };
    socket.on('data', (chunk) => {
      data += chunk.toString('utf8');
      if (data.includes('\r\n\r\n')) done(data);
    });
    socket.on('end', () => done(data));
    socket.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    socket.write(payload);
  });
}

describe('Browser tools audit regressions (F3411, F3412, F3413)', () => {
  it('blocks WrongStack own-interface across loopback hostname aliases and 101 upgrades (F3411)', async () => {
    let postHits = 0;
    const server = http.createServer((req, res) => {
      if (req.method === 'POST') postHits++;
      res.writeHead(200, { [WRONGSTACK_SERVER_HEADER]: 'webui', 'content-type': 'text/plain' });
      res.end('ui');
    });
    server.on('upgrade', (_req, socket) => {
      socket.write(
        `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n${WRONGSTACK_SERVER_HEADER}: webui\r\n\r\n`,
      );
      socket.end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as net.AddressInfo).port;
    const proxy = new BrowserNetworkGuardProxy({
      allowedPrivateOrigins: ['loopback'],
      lookup: async () => [{ address: '127.0.0.1', family: 4 }],
    });
    const proxyPort = Number(new URL(await proxy.start()).port);
    try {
      const upg = await rawRequest(
        proxyPort,
        `GET http://127.0.0.1:${port}/ws HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`,
      );
      expect(upg.startsWith('HTTP/1.1 403')).toBe(true);

      const postAlias = await rawRequest(
        proxyPort,
        `POST http://localhost:${port}/api HTTP/1.1\r\nHost: localhost:${port}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`,
      );
      const connectAlias = await rawRequest(
        proxyPort,
        `CONNECT localhost:${port} HTTP/1.1\r\nHost: localhost:${port}\r\n\r\n`,
      );
      expect(postAlias.startsWith('HTTP/1.1 403')).toBe(true);
      expect(connectAlias.startsWith('HTTP/1.1 403')).toBe(true);
      expect(postHits).toBe(0);
    } finally {
      await proxy.close();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  it('aborts open() during context.newPage without leaking context or session (F3412)', async () => {
    const artifactRoot = await mkdtemp(join(tmpdir(), 'browser-f3412-'));
    let entered!: () => void;
    const enteredP = new Promise<void>((r) => {
      entered = r;
    });
    let releaseGate!: () => void;
    const gate = new Promise<void>((r) => {
      releaseGate = r;
    });
    let contextCloses = 0;

    const fakePage = {
      url: () => 'about:blank',
      title: async () => '',
      on: () => {},
      off: () => {},
      close: async () => {},
    } as unknown as Page;

    const fakeBrowser = {
      isConnected: () => true,
      on: () => {},
      close: async () => {},
      newContext: async () =>
        ({
          browser: () => fakeBrowser,
          pages: () => [fakePage],
          on: () => {},
          route: async () => {},
          tracing: { start: async () => {}, stop: async () => {} },
          newPage: async () => {
            entered();
            await gate;
            return fakePage;
          },
          close: async () => {
            contextCloses++;
          },
        }) as unknown as BrowserContext,
    } as unknown as Browser;

    const manager = new BrowserSessionManager({ artifactRoot }, async () => fakeBrowser);
    const ac = new AbortController();
    try {
      const openP = manager.open('owner-1', { trace: false }, ac.signal);
      await enteredP;
      ac.abort(new Error('cancelled'));
      releaseGate();
      await expect(openP).rejects.toThrow();
      expect(contextCloses).toBeGreaterThanOrEqual(1);
      expect(await manager.list('owner-1')).toEqual([]);
      expect(manager.isIdle()).toBe(true);
    } finally {
      await manager.dispose();
      await rm(artifactRoot, { recursive: true, force: true });
    }
  });

  it('removes transient private origin when overlapping callers exit after policy corruption (F3413)', async () => {
    const root = await mkdtemp(join(tmpdir(), 'browser-f3413-'));
    const origin = 'http://127.0.0.1:45125';
    try {
      const policyFile = join(
        resolveWstackPaths({ projectRoot: root }).projectDir,
        'browser-policy.json',
      );
      await mkdir(dirname(policyFile), { recursive: true });
      await writeFile(policyFile, JSON.stringify({ privateOrigins: [] }));
      const live = browserPrivateOrigins(root);

      let c2In!: () => void;
      const c2InP = new Promise<void>((r) => {
        c2In = r;
      });
      let rel1!: () => void;
      const g1 = new Promise<void>((r) => {
        rel1 = r;
      });
      let rel2!: () => void;
      const g2 = new Promise<void>((r) => {
        rel2 = r;
      });

      const p1 = withTransientPrivateOrigin(root, origin, async () => g1);
      const p2 = withTransientPrivateOrigin(root, origin, async () => {
        c2In();
        await g2;
      });
      await c2InP;
      rel1();
      await p1;
      await writeFile(policyFile, '{corrupt');
      rel2();
      await p2;

      expect(live.includes(origin)).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
