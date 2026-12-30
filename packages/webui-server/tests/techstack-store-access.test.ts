import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHttpServer } from '../src/index.js';
import { generateProjectSlug } from '../src/server/projects-manifest.js';
import {
  handleTechStackCancel,
  handleTechStackDependencyResearch,
} from '../src/server/techstack-handlers.js';
import { createTechStackRuntime } from '../src/server/techstack-runtime.js';

function response() {
  const result = { status: 0, body: '' };
  const value = {
    writeHead(status: number) {
      result.status = status;
      return this;
    },
    end(body?: string) {
      result.body = body ?? '';
    },
  };
  return { result, value: value as never };
}

describe('cancel of a job that already ended', () => {
  it.each(['completed', 'failed', 'cancelled'])('keeps the status %s', (status) => {
    const { result, value } = response();
    const updateJobStatus = vi.fn();
    const emit = vi.fn();
    const store = { getJob: () => ({ status }), updateJobStatus } as never;
    handleTechStackCancel(value, { projectId: 'p', store, emit, runningJobs: new Map() }, 'j');
    expect(updateJobStatus).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    expect(JSON.parse(result.body)).toEqual({ jobId: 'j', status });
  });

  it('still closes a job a stopped server left behind', () => {
    const updateJobStatus = vi.fn();
    const store = { getJob: () => ({ status: 'enriching' }), updateJobStatus } as never;
    handleTechStackCancel(response().value, { projectId: 'p', store }, 'j');
    expect(updateJobStatus).toHaveBeenCalledWith('j', 'cancelled');
  });
});

it('answers cached research for the row that was asked about', async () => {
  const { result, value } = response();
  const store = {
    getSnapshot: () => ({
      dependencies: [{ id: 'second', ecosystem: 'npm', name: 'pkg', locked: '1.0.0' }],
    }),
    getCachedResearch: () => [{ id: 'research-1', dependencyId: 'first', rationale: 'r' }],
  } as never;
  await handleTechStackDependencyResearch(value, { projectId: 'p', store }, 'second');
  expect(JSON.parse(result.body)).toEqual({
    dependencyId: 'second',
    cached: true,
    findings: [{ id: 'research-1', dependencyId: 'second', rationale: 'r' }],
  });
});

describe('TechStack store that cannot be opened', () => {
  let home: string;
  beforeEach(async () => {
    home = await fs.mkdtemp(path.join(os.tmpdir(), 'webui-techstack-'));
    vi.stubEnv('WRONGSTACK_HOME', home);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    // The server closes the store just after its own `close` event.
    await fs.rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });

  it('is tried again on the next request', async () => {
    const projectDir = path.join(home, 'projects', generateProjectSlug(home));
    await fs.mkdir(projectDir, { recursive: true });
    await fs.writeFile(path.join(projectDir, 'techstack'), 'a file where the folder belongs');
    const server = createHttpServer({
      host: '127.0.0.1',
      distDir: home,
      apiToken: 'test',
      projectRoot: home,
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('bad listen address');
      const status = async () =>
        (
          await fetch(`http://127.0.0.1:${address.port}/api/techstack/snapshot`, {
            headers: { 'x-ws-token': 'test' },
          })
        ).status;
      expect(await status()).toBe(503);
      await fs.rm(path.join(projectDir, 'techstack'));
      expect(await status()).toBe(404);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('rejects get() after close() instead of handing back a closed store', async () => {
    const rt = createTechStackRuntime(home);
    const open = await rt.get();
    const ac = new AbortController();
    open.runningJobs.set('job-1', ac);
    rt.close();
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(ac.signal.aborted).toBe(true);
    await expect(rt.get()).rejects.toThrow(/closed/i);
  });
});
