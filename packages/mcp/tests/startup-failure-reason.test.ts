import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MCPClient } from '../src/client.js';

let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-start-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

async function startWith(source: string, startupTimeoutMs?: number): Promise<string> {
  const script = path.join(dir, 'server.cjs');
  await fs.writeFile(script, source);
  const client = new MCPClient({
    name: 'demo',
    transport: 'stdio',
    command: process.execPath,
    args: [script],
    ...(startupTimeoutMs ? { startupTimeoutMs } : {}),
  });
  try {
    await client.connect();
    return 'connected';
  } catch (err) {
    return (err as Error).message;
  } finally {
    await client.close();
  }
}

describe('an MCP server that does not start', () => {
  it('is reported with its exit code and what it printed', async () => {
    const message = await startWith(
      `console.error('Error: DEMO_REGION is not set'); process.exit(3);`,
    );
    expect(message).toContain('exited during startup (code=3)');
    expect(message).toContain('DEMO_REGION is not set');
  }, 30_000);

  it('is reported with its last output when it never answers', async () => {
    const message = await startWith(
      `console.error('Downloading browser 12%'); setInterval(() => {}, 1000);`,
      3_000,
    );
    expect(message).toContain('timed out after 3000ms');
    expect(message).toContain('Downloading browser 12%');
  }, 30_000);
});
