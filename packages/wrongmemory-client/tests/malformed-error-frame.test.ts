import { createHmac } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isWrongMemoryError, WrongMemoryClient } from '../src/index.js';

async function withStub(
  onStep: (step: number, msg: Record<string, unknown>, socket: Socket, token: string) => void,
  fn: (root: string) => Promise<void>,
) {
  const root = mkdtempSync(join(tmpdir(), 'wm-malformed-err-'));
  const runtimeDir = join(root, 'runtime');
  mkdirSync(runtimeDir, { recursive: true });
  const token = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const endpoint =
    process.platform === 'win32'
      ? `\\\\.\\pipe\\wm-malformed-err-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`
      : join(runtimeDir, 'wm.sock');
  writeFileSync(join(runtimeDir, 'token'), token, 'utf8');
  writeFileSync(
    join(runtimeDir, 'endpoint.json'),
    JSON.stringify({
      pid: process.pid,
      endpoint,
      protocolMajor: 1,
      protocolMinor: 0,
      startedAtMs: Date.now(),
    }),
    'utf8',
  );
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    let step = 0;
    let buf = '';
    socket.on('data', (chunk: Buffer) => {
      buf += chunk.toString('utf8');
      let nl = buf.indexOf('\n');
      while (nl !== -1) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        nl = buf.indexOf('\n');
        if (!line.trim()) continue;
        const msg = JSON.parse(line) as Record<string, unknown>;
        onStep(step++, msg, socket, token);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(endpoint, resolve));
  try {
    await fn(root);
  } finally {
    for (const s of sockets) s.destroy();
    await new Promise<void>((r) => server.close(() => r()));
    rmSync(root, { recursive: true, force: true });
  }
}

function sendProof(msg: Record<string, unknown>, socket: Socket, token: string) {
  const proof = createHmac('sha256', token)
    .update(`wrongmemory-server-proof-v1:${String(msg.nonce ?? '')}`)
    .digest('hex');
  socket.write(`${JSON.stringify({ proof })}\n`);
}

describe('WrongMemoryClient malformed error frame handling (F3158)', () => {
  it('throws typed PROTOCOL WrongMemoryError instead of TypeError on malformed auth error frames', async () => {
    await withStub(
      (step, msg, socket, token) => {
        if (step === 0) sendProof(msg, socket, token);
        else if (step === 1) socket.write(`${JSON.stringify({ status: 'error' })}\n`);
      },
      async (root) => {
        let caught: unknown;
        try {
          await WrongMemoryClient.connect({ dataRoot: root, start: false, timeoutMs: 2000 });
        } catch (err) {
          caught = err;
        }
        expect(isWrongMemoryError(caught)).toBe(true);
        if (isWrongMemoryError(caught)) {
          expect(caught.code).toBe('PROTOCOL');
        }
      },
    );
  });

  it('throws PROTOCOL WrongMemoryError and fails the connection on malformed RPC error frames', async () => {
    await withStub(
      (step, msg, socket, token) => {
        if (step === 0) sendProof(msg, socket, token);
        else if (step === 1) {
          socket.write(
            `${JSON.stringify({ status: 'ok', hello: { daemonVersion: '0.1.0', protocolMajor: 1, protocolMinor: 0 } })}\n`,
          );
        } else if (step === 2) {
          socket.write(`${JSON.stringify({ requestId: msg.requestId, error: 'bad' })}\n`);
        }
      },
      async (root) => {
        const client = await WrongMemoryClient.connect({
          dataRoot: root,
          start: false,
          timeoutMs: 2000,
        });
        try {
          let err1: unknown;
          try {
            await client.call('health', {});
          } catch (e) {
            err1 = e;
          }
          expect(isWrongMemoryError(err1)).toBe(true);
          if (isWrongMemoryError(err1)) expect(err1.code).toBe('PROTOCOL');

          // Connection is now failed/poisoned with PROTOCOL error.
          let err2: unknown;
          try {
            await client.call('health', {});
          } catch (e) {
            err2 = e;
          }
          expect(isWrongMemoryError(err2)).toBe(true);
          if (isWrongMemoryError(err2)) expect(err2.code).toBe('PROTOCOL');
        } finally {
          client.close();
        }
      },
    );
  });
});
