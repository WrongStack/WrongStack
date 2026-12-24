import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { locateCli } from '../src/server/loom-cli.js';
import { loomHostFor } from '../src/server/loom-host.js';
import { handleLoomRoute, type LoomRouteContext } from '../src/server/loom-routes.js';

/**
 * The `loom.*` family end to end: the server reads the journal and starts
 * real `wstack loom` processes (the built CLI) that drive the run.
 */

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../cli/dist/index.js');

let root: string;
let project: string;
const saved = { ...process.env };
const frames: { type: string; payload: Record<string, unknown> }[] = [];
const pushed: { type: string; payload: Record<string, unknown> }[] = [];
let allow = true;

const ws = {
  readyState: WebSocket.OPEN,
  bufferedAmount: 0,
  send: (data: string) => frames.push(JSON.parse(data)),
} as unknown as WebSocket;

const ctx = (): LoomRouteContext => ({
  getProjectRoot: () => project,
  broadcast: (m) => pushed.push(m as never),
  trustBoundary: {
    evaluate: async () =>
      allow ? { kind: 'allow', reason: 'test' } : { kind: 'deny', reason: 'not here' },
  } as never,
});

async function request(type: string, payload: Record<string, unknown> = {}) {
  frames.length = 0;
  expect(await handleLoomRoute(ws, { type, payload } as never, ctx())).toBe(true);
  return frames.at(-1) as { type: string; payload: Record<string, unknown> };
}

async function until<T>(read: () => Promise<T | undefined>, ms = 45_000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 200));
  }
}

const runStatus = async (runId: string) => {
  const state = await request('loom.state.get');
  const runs = state.payload['runs'] as { runId: string; status: string }[];
  return runs.find((r) => r.runId === runId)?.status;
};

beforeAll(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'loom-webui-'));
  project = path.join(root, 'project');
  mkdirSync(project, { recursive: true });
  process.env['WRONGSTACK_HOME'] = path.join(root, 'home');
  process.env['WRONGSTACK_LOOM_WSTACK'] = CLI;
  const pipelines = path.join(root, 'home', 'loom', 'pipelines');
  mkdirSync(pipelines, { recursive: true });
  writeFileSync(
    path.join(pipelines, 'gated.loom.yaml'),
    `loom: 1
id: gated
nodes:
  first: { type: check, run: "echo first" }
  ask: { type: approval, message: "Ship it?", options: [go, stop, ship it] }
edges:
  - first -> ask
  - { from: ask, to: end.success, when: "ask.output.choice == 'ship it'" }
  - { from: ask, to: end.failure, when: else }
`,
  );
});

afterAll(() => {
  process.env = { ...saved };
  rmSync(root, { recursive: true, force: true });
});

describe('loom.* routes', () => {
  it('locates only an explicit CLI, never a bare wstack', () => {
    expect(locateCli(root, {}, '/somewhere/vitest.mjs')).toBeNull();
    expect(locateCli(root, {}, '/repo/packages/cli/dist/index.js')?.prefix).toEqual([
      '/repo/packages/cli/dist/index.js',
    ]);
  });

  it('serves the library and a pipeline graph', async () => {
    const state = await request('loom.state.get');
    expect(state.type).toBe('loom.state');
    expect(state.payload['available']).toBe(true);
    const refs = (state.payload['library'] as { ref: string }[]).map((l) => l.ref);
    expect(refs).toContain('user:gated');
    const pipeline = await request('loom.pipeline.get', { ref: 'gated' });
    expect(pipeline.type).toBe('loom.pipeline');
    const graph = pipeline.payload['graph'] as { nodes: { id: string }[] };
    expect(graph.nodes.map((n) => n.id)).toEqual(['first', 'ask']);
  });

  it('starts, streams, approves and refuses a bad retry through wstack loom', async () => {
    const started = await request('loom.run.start', { ref: 'gated', inputs: {} });
    expect(started.type).toBe('loom.run.action');
    expect(started.payload['ok']).toBe(true);
    const runId = started.payload['runId'] as string;

    await until(async () => ((await runStatus(runId)) === 'waiting' ? true : undefined));
    const state = await request('loom.state.get');
    const approvals = state.payload['approvals'] as {
      runId: string;
      options: string[];
      seq: number;
    }[];
    const approval = approvals.find((a) => a.runId === runId);
    expect(approval?.options).toEqual(['go', 'stop', 'ship it']);
    const snapshot = await request('loom.run.get', { runId });
    const types = (snapshot.payload['events'] as { type: string }[]).map((e) => e.type);
    expect(types).toContain('approval.requested');

    const events = snapshot.payload['events'] as { type: string; seq: number }[];
    const approvalSeq = events.find((e) => e.type === 'approval.requested')?.seq;
    if (!approvalSeq) throw new Error('Missing approval request');
    expect(approval?.seq).toBe(approvalSeq);
    for (const invalid of [undefined, 0, 1.5, '1']) {
      expect(
        (await request('loom.run.approve', { runId, choice: 'go', approvalSeq: invalid })).type,
      ).toBe('loom.error');
    }
    await request('loom.run.approve', { runId, choice: 'go', approvalSeq: approvalSeq + 1 });
    await until(async () =>
      pushed.find(
        (m) =>
          m.type === 'loom.error' &&
          m.payload['runId'] === runId &&
          String(m.payload['message']).includes('stale'),
      ),
    );
    expect(await runStatus(runId)).toBe('waiting');
    pushed.length = 0;
    const approved = await request('loom.run.approve', { runId, choice: 'ship it', approvalSeq });
    expect(approved.payload['ok']).toBe(true);
    await until(async () => ((await runStatus(runId)) === 'success' ? true : undefined));

    // The tail pushed the run's journal lines and its status changes.
    await until(async () =>
      pushed.some(
        (m) =>
          m.type === 'loom.run.event' &&
          m.payload['runId'] === runId &&
          (m.payload['event'] as { type: string }).type === 'run.finished',
      )
        ? true
        : undefined,
    );
    expect(pushed.some((m) => m.type === 'loom.state')).toBe(true);

    const host = loomHostFor(project, ctx().broadcast);
    await until(async () => !host.activeDrivers().includes(runId) || undefined);
    expect(existsSync(path.join(host.driversDir(), 'inputs', runId + '.json'))).toBe(false);

    // A finished run cannot be retried: the CLI refuses, the server reports it.
    await request('loom.run.retry', { runId });
    await until(async () =>
      pushed.find((m) => m.type === 'loom.error' && m.payload['runId'] === runId)
        ? true
        : undefined,
    );
    const error = pushed.find((m) => m.type === 'loom.error' && m.payload['runId'] === runId);
    expect(String(error?.payload['message'])).toMatch(/only failed or cancelled/);
  }, 120_000);

  it('echoes the UI correlation token on direct replies and errors', async () => {
    const state = await request('loom.state.get', { token: 'ui-1' });
    expect(state.type).toBe('loom.state');
    expect(state.payload['token']).toBe('ui-1');

    const bad = await request('loom.run.approve', { runId: 'nope', choice: 'go', token: 'ui-2' });
    expect(bad.type).toBe('loom.error');
    expect(bad.payload['token']).toBe('ui-2');

    // Without a token the reply keeps its old shape.
    expect((await request('loom.state.get')).payload['token']).toBeUndefined();
  });

  it('validates requests and honours the trust boundary', async () => {
    expect((await request('loom.run.start', { ref: '--yolo' })).type).toBe('loom.error');
    expect((await request('loom.run.approve', { runId: 'nope', choice: 'go' })).type).toBe(
      'loom.error',
    );
    expect((await request('loom.run.start', { ref: 'gated', allow: ['fs.write; rm'] })).type).toBe(
      'loom.error',
    );
    allow = false;
    const denied = await request('loom.run.start', { ref: 'gated' });
    expect(denied.payload['ok']).toBe(false);
    expect(String(denied.payload['message'])).toMatch(/Denied/);
    allow = true;
    const host = loomHostFor(project, ctx().broadcast);
    expect(
      existsSync(path.join(host.driversDir(), 'inputs', denied.payload['runId'] + '.json')),
    ).toBe(false);
  });
});
