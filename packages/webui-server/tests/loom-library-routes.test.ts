import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { handleLoomRoute, type LoomRouteContext } from '../src/server/loom-routes.js';

/**
 * The library frames of `loom.*`: reads in the server, writes through the
 * built `wstack loom`, each pinned to the version that was shown.
 */

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../cli/dist/index.js');

let root: string;
let project: string;
const saved = { ...process.env };
const frames: { type: string; payload: Record<string, unknown> }[] = [];

const ws = {
  readyState: WebSocket.OPEN,
  bufferedAmount: 0,
  send: (data: string) => frames.push(JSON.parse(data)),
} as unknown as WebSocket;

const ctx = (): LoomRouteContext => ({
  getProjectRoot: () => project,
  broadcast: () => undefined,
  trustBoundary: { evaluate: async () => ({ kind: 'allow', reason: 'test' }) } as never,
  listModels: async () => [{ id: 'acme', models: ['m1', 'm2'] }],
});

async function request(type: string, payload: Record<string, unknown> = {}) {
  frames.length = 0;
  expect(await handleLoomRoute(ws, { type, payload } as never, ctx())).toBe(true);
  return frames.at(-1) as { type: string; payload: Record<string, unknown> };
}

const PIPE = (cmd: string) =>
  `loom: 1\nid: made\nnodes:\n  say: { type: check, run: "echo ${cmd}" }\nedges:\n  - say -> end.success\n`;

beforeAll(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'loom-lib-webui-'));
  project = path.join(root, 'project');
  mkdirSync(project, { recursive: true });
  process.env['WRONGSTACK_HOME'] = path.join(root, 'home');
  process.env['WRONGSTACK_LOOM_WSTACK'] = CLI;
});

afterAll(() => {
  process.env = { ...saved };
  rmSync(root, { recursive: true, force: true });
});

describe('loom library frames', () => {
  it('validates text without saving it', async () => {
    const good = await request('loom.validate', {
      kind: 'pipeline',
      text: PIPE('ok'),
      token: 't1',
    });
    expect(good.type).toBe('loom.validation');
    expect(good.payload).toMatchObject({ token: 't1', parsed: true, issues: [] });
    const bad = await request('loom.validate', { kind: 'pipeline', text: 'nodes: [' });
    expect(bad.payload['parsed']).toBe(false);
    const broken = await request('loom.validate', {
      kind: 'pipeline',
      text: 'loom: 1\nid: x\nnodes:\n  a: { type: check }\n',
    });
    expect(
      (broken.payload['issues'] as { path: string }[]).some((i) => i.path === 'nodes.a.run'),
    ).toBe(true);
  });

  it('saves new, refuses a stale base, saves over the opened version, and deletes', async () => {
    const created = await request('loom.item.save', {
      kind: 'pipeline',
      tier: 'user',
      id: 'made',
      text: PIPE('one'),
      base: 'new',
    });
    expect(created.type).toBe('loom.result');
    expect(created.payload).toMatchObject({ action: 'save', ok: true, ref: 'user:made' });
    expect(created.payload['message']).toMatch(/^Saved user:made \([0-9a-f]{16}\)$/);
    const hash = created.payload['hash'] as string;

    const again = await request('loom.item.save', {
      kind: 'pipeline',
      tier: 'user',
      id: 'made',
      text: PIPE('two'),
      base: 'new',
    });
    expect(again.payload['ok']).toBe(false);
    expect(again.payload['message']).toMatch(/changed since it was opened/);

    const second = await request('loom.item.save', {
      kind: 'pipeline',
      tier: 'user',
      id: 'made',
      text: PIPE('two'),
      base: hash,
    });
    expect(second.payload['ok']).toBe(true);

    const item = await request('loom.item.get', { kind: 'pipeline', ref: 'made' });
    expect(item.payload).toMatchObject({ ref: 'user:made', editable: true });
    expect(item.payload['text']).toContain('echo two');
    const history = await request('loom.item.history', {
      kind: 'pipeline',
      tier: 'user',
      id: 'made',
    });
    expect((history.payload['revisions'] as unknown[]).length).toBe(2);

    const stale = await request('loom.item.delete', {
      kind: 'pipeline',
      tier: 'user',
      id: 'made',
      expect: hash,
    });
    expect(stale.payload['ok']).toBe(false);
    const removed = await request('loom.item.delete', {
      kind: 'pipeline',
      tier: 'user',
      id: 'made',
      expect: item.payload['hash'],
    });
    expect(removed.payload['ok']).toBe(true);
    expect(existsSync(path.join(root, 'home', 'loom', 'pipelines', 'made.loom.yaml'))).toBe(false);
  }, 60_000);

  it('refuses writes that are not pinned, and anything posing as a flag', async () => {
    const unpinned = await request('loom.item.save', {
      kind: 'pipeline',
      tier: 'user',
      id: 'x',
      text: PIPE('x'),
    });
    expect(unpinned.type).toBe('loom.error');
    const flag = await request('loom.item.delete', {
      kind: 'pipeline',
      tier: 'user',
      id: '--yes',
      expect: '0123456789abcdef',
    });
    expect(flag.type).toBe('loom.error');
    expect((await request('loom.trust.approve', { ref: 'x' })).type).toBe('loom.error');
  });

  it('exports, previews and imports a bundle; reviews and trusts the project pipeline', async () => {
    await request('loom.item.save', {
      kind: 'pipeline',
      tier: 'user',
      id: 'made',
      text: PIPE('bundled-step'),
      base: 'new',
    });
    const bundle = await request('loom.bundle.export', { ref: 'user:made' });
    expect(bundle.type).toBe('loom.bundle');
    const json = bundle.payload['json'] as string;
    const plan = await request('loom.bundle.preview', { json, tier: 'project' });
    expect(plan.type).toBe('loom.bundle.plan');
    expect(plan.payload['capabilities']).toContain(
      'made.say: runs shell command: echo bundled-step',
    );
    expect((plan.payload['items'] as { state: string }[])[0]?.state).toBe('new');
    const imported = await request('loom.bundle.import', {
      json,
      tier: 'project',
      expect: bundle.payload['hash'],
    });
    expect(imported.payload).toMatchObject({ action: 'import', ok: true });
    expect(imported.payload['message']).toMatch(
      /^Imported 1 item\(s\)\. Project items run only after/,
    );

    const review = await request('loom.trust.review', { ref: 'project:made' });
    expect(review.type).toBe('loom.trust');
    expect(review.payload['trusted']).toBe(false);
    const trusted = await request('loom.trust.approve', {
      ref: 'project:made',
      expect: review.payload['hash'],
    });
    expect(trusted.payload['ok']).toBe(true);
    const after = await request('loom.trust.review', { ref: 'project:made' });
    expect(after.payload['trusted']).toBe(true);
  }, 60_000);

  it('lists triggers, arms one, and reports the next cron fire', async () => {
    await request('loom.item.save', {
      kind: 'pipeline',
      tier: 'user',
      id: 'nightly',
      text: 'loom: 1\nid: nightly\ntriggers:\n  - cron: { expression: "0 3 * * *" }\nnodes:\n  say: { type: check, run: "echo n" }\nedges:\n  - say -> end.success\n',
      base: 'new',
    });
    const before = await request('loom.triggers.get');
    expect(before.type).toBe('loom.triggers');
    const entry = (
      before.payload['pipelines'] as { ref: string; triggers: { armed: boolean }[] }[]
    ).find((p) => p.ref === 'user:nightly');
    expect(entry?.triggers[0]?.armed).toBe(false);
    frames.length = 0;
    await handleLoomRoute(
      ws,
      { type: 'loom.trigger.arm', payload: { ref: 'user:nightly' } } as never,
      ctx(),
    );
    expect(frames.find((f) => f.type === 'loom.result')?.payload['ok']).toBe(true);
    const triggers = frames.find((f) => f.type === 'loom.triggers')?.payload;
    const armed = (
      (triggers?.['pipelines'] ?? []) as {
        ref: string;
        triggers: { armed: boolean; next?: string }[];
      }[]
    ).find((p) => p.ref === 'user:nightly');
    expect(armed?.triggers[0]?.armed).toBe(true);
    expect(armed?.triggers[0]?.next).toMatch(/T03:00:00/);
    expect(triggers?.['serve']).toMatchObject({ running: false });
  }, 60_000);

  it('serves the catalog with the saved models', async () => {
    const catalog = await request('loom.catalog.get');
    expect(catalog.type).toBe('loom.catalog');
    expect(catalog.payload['providers']).toEqual([{ id: 'acme', models: ['m1', 'm2'] }]);
    expect((catalog.payload['tools'] as string[]).length).toBeGreaterThan(5);
  }, 60_000);
});

describe('listModelsFrom', () => {
  it('groups the provider service candidates, and is empty without a service', async () => {
    const { listModelsFrom } = await import('../src/server/loom-route-context.js');
    const handlers = {
      collectFallbackCandidates: async () => [
        { provider: 'a', model: 'm1' },
        { provider: 'b', model: 'x' },
        { provider: 'a', model: 'm2' },
        { provider: 'a', model: 'm1' },
      ],
    };
    expect(await listModelsFrom(handlers)()).toEqual([
      { id: 'a', models: ['m1', 'm2'] },
      { id: 'b', models: ['x'] },
    ]);
    expect(await listModelsFrom(undefined)()).toEqual([]);
    expect(await listModelsFrom({})()).toEqual([]);
  });
});
