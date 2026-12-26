import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import * as net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectIndexServerMetadataPath } from '../src/project-server-endpoint.js';

async function waitForMetadata(metaPath: string, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      return JSON.parse(readFileSync(metaPath, 'utf8')) as {
        endpoint: string;
        authToken: string;
        pid: number;
      };
    } catch {
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  throw new Error('Timed out waiting for project-server metadata');
}

describe('Codebase project-server Round 3 audit regression (F3430)', () => {
  it('does not poison indexActivity.lastError when an index request is cancelled (F3430)', async () => {
    const root = await mkdtemp(join(tmpdir(), 'codebase-f3430-'));
    const indexDir = join(root, '.wrongstack', 'index');
    await mkdir(indexDir, { recursive: true });
    for (let i = 0; i < 40; i++) {
      await writeFile(
        join(root, `file${i}.ts`),
        `export function f${i}(x: number) { return x + ${i}; }\n`,
      );
    }

    const serverEntry = join(process.cwd(), 'packages', 'codebase', 'dist', 'project-server.js');
    const child = spawn(
      process.execPath,
      [serverEntry, '--project-root', root, '--index-dir', indexDir],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );

    try {
      const meta = await waitForMetadata(projectIndexServerMetadataPath(root, indexDir));
      const finalState = await new Promise<{ indexing: boolean; lastError: string | null }>(
        (resolve, reject) => {
          const sock = net.createConnection(meta.endpoint);
          let buf = '';
          let sent = false;
          let cancelled = false;
          let stateCount = 0;
          const timer = setTimeout(() => {
            sock.destroy();
            reject(new Error('Timed out waiting for post-cancel index-state'));
          }, 10_000);
          sock.on('error', reject);
          sock.on('data', (chunk) => {
            buf += chunk.toString('utf8');
            for (let idx = buf.indexOf('\n'); idx >= 0; idx = buf.indexOf('\n')) {
              const line = buf.slice(0, idx);
              buf = buf.slice(idx + 1);
              if (!line) continue;
              const msg = JSON.parse(line) as {
                type: string;
                state?: { indexing: boolean; lastError: string | null };
              };
              if (msg.type === 'hello' && !sent) {
                sent = true;
                sock.write(
                  `${JSON.stringify({
                    type: 'request',
                    id: 1,
                    op: 'index',
                    args: { projectRoot: root, indexDir, force: true },
                    authToken: meta.authToken,
                  })}\n`,
                );
              } else if (msg.type === 'index-state') {
                // Cancel only a run that has begun: one cancelled before it starts changes
                // no state, so nothing would be broadcast to wait for.
                if (msg.state?.indexing && !cancelled) {
                  cancelled = true;
                  sock.write(
                    `${JSON.stringify({ type: 'cancel', id: 1, authToken: meta.authToken })}\n`,
                  );
                }
                stateCount++;
                if (stateCount >= 2 && !msg.state?.indexing) {
                  clearTimeout(timer);
                  sock.write(
                    `${JSON.stringify({ type: 'shutdown', id: 2, authToken: meta.authToken })}\n`,
                  );
                  sock.destroy();
                  resolve({
                    indexing: Boolean(msg.state?.indexing),
                    lastError: msg.state?.lastError ?? null,
                  });
                  return;
                }
              }
            }
          });
        },
      );

      expect(finalState.indexing).toBe(false);
      expect(finalState.lastError).toBeNull();
    } finally {
      try {
        child.kill();
      } catch {}
      await new Promise((r) => child.once('exit', r));
      await rm(root, { recursive: true, force: true }).catch(() => undefined);
    }
  }, 20_000);
});
