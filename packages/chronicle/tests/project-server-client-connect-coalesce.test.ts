/**
 * Regression tests for ChronicleProjectServerClient.ensureConnected():
 * - F81: a spawning `call()` (`ensureConnected(true)`) racing with an in-flight
 *   non-spawning `shutdown()` (`ensureConnected(false)`) must not fail without
 *   attempting to spawn the daemon when offline, must coalesce concurrent
 *   callers onto one spawn, and must not spawn if `close()` was called.
 */
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/project-server-probe.js', () => ({
  probeFileExists: (filePath: string) =>
    filePath.endsWith(`${path.sep}project-server.js`) || fs.existsSync(filePath),
}));

const { ChronicleProjectServerClient } = await import('../src/project-server-client.js');
const { chronicleProjectServerEndpoint, chronicleProjectServerMetadataPath } = await import(
  '../src/project-server-endpoint.js'
);
const { CHRONICLE_PROJECT_SERVER_PROTOCOL_VERSION } = await import(
  '../src/project-server-protocol.js'
);

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

function startFakeServer(root: string, projectDir: string, endpoint: string, authToken: string) {
  const metadataPath = chronicleProjectServerMetadataPath(projectDir);
  fs.mkdirSync(path.dirname(metadataPath), { recursive: true });
  fs.writeFileSync(
    metadataPath,
    JSON.stringify({
      runtimeVersion: '99.0.0',
      protocolVersion: CHRONICLE_PROJECT_SERVER_PROTOCOL_VERSION,
      pid: process.pid,
      projectRoot: root,
      projectDir,
      chronicleDirectory: path.join(projectDir, 'chronicle'),
      endpoint,
      startedAt: new Date().toISOString(),
      authToken,
    }),
  );
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.setEncoding('utf8');
    socket.on('error', () => {});
    socket.write(
      `${JSON.stringify({
        type: 'hello',
        runtimeVersion: '99.0.0',
        protocolVersion: CHRONICLE_PROJECT_SERVER_PROTOCOL_VERSION,
        pid: process.pid,
        projectRoot: root,
        projectDir,
        chronicleDirectory: path.join(projectDir, 'chronicle'),
        endpoint,
        startedAt: new Date().toISOString(),
      })}\n`,
    );
    let buf = '';
    socket.on('data', (chunk: string) => {
      buf += chunk;
      let nl = buf.indexOf('\n');
      while (nl >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (line) {
          const msg = JSON.parse(line) as { id: number; op?: string };
          socket.write(
            `${JSON.stringify({
              type: 'response',
              id: msg.id,
              ok: true,
              result: { ok: true, op: msg.op },
            })}\n`,
          );
        }
        nl = buf.indexOf('\n');
      }
    });
  });
  server.listen(endpoint);
  return {
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
      }),
  };
}

function makeFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chronicle-coalesce-'));
  const projectDir = path.join(root, '.wrongstack');
  fs.mkdirSync(projectDir, { recursive: true });
  const endpoint = chronicleProjectServerEndpoint(projectDir);
  const client = new ChronicleProjectServerClient({
    projectRoot: root,
    globalRoot: root,
    projectId: 'coalesce-test',
    projectDir,
    workspaceId: 'coalesce-ws',
  });
  let spawnCalls = 0;
  let fakeServer: { close(): Promise<void> } | null = null;
  (client as unknown as { spawnDetachedServer: () => void }).spawnDetachedServer = () => {
    spawnCalls += 1;
    if (!fakeServer) fakeServer = startFakeServer(root, projectDir, endpoint, 'coalesce-token');
  };
  cleanups.push(async () => {
    await client.close();
    if (fakeServer) await fakeServer.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { client, getSpawnCalls: () => spawnCalls };
}

describe('ChronicleProjectServerClient ensureConnected coalescing', () => {
  it('spawns and connects when call() races an offline shutdown()', async () => {
    const { client, getSpawnCalls } = makeFixture();
    const shutdownPromise = client.shutdown('test');
    const call1 = client.call('ping', {}, { timeoutMs: 2_000 });
    const call2 = client.call('ping', {}, { timeoutMs: 2_000 });

    const [shutdownRes, r1, r2] = await Promise.all([shutdownPromise, call1, call2]);
    expect(shutdownRes.stopped).toBe(false);
    expect(r1).toBeTruthy();
    expect(r2).toBeTruthy();
    expect(getSpawnCalls()).toBe(1);
  });

  it('does not spawn if close() is called while waiting on a non-spawning probe', async () => {
    const { client, getSpawnCalls } = makeFixture();
    const shutdownPromise = client.shutdown('test');
    const callOutcome = client.call('ping', {}, { timeoutMs: 2_000 }).then(
      () => 'resolved',
      (error: Error) => `rejected:${error.message}`,
    );
    await client.close();

    await expect(shutdownPromise).resolves.toMatchObject({ stopped: false });
    await expect(callOutcome).resolves.toMatch(/^rejected:/);
    expect(getSpawnCalls()).toBe(0);
  });
});
