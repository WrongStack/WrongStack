import { describe, expect, it } from 'vitest';
import { applyLoomEvent, emptyLoomRunView } from '../src/loom.js';
import {
  CLIENT_LOOM_LIBRARY_MESSAGE_TYPES,
  parseLoomBundlePlan,
  parseLoomCatalog,
  parseLoomHistory,
  parseLoomItem,
  parseLoomResult,
  parseLoomTriggers,
  parseLoomTrust,
  parseLoomValidation,
  SERVER_LOOM_LIBRARY_MESSAGE_TYPES,
} from '../src/loom-library.js';

describe('loom library frames', () => {
  it('keeps client and server frame names apart', () => {
    const client = new Set<string>(CLIENT_LOOM_LIBRARY_MESSAGE_TYPES);
    expect(SERVER_LOOM_LIBRARY_MESSAGE_TYPES.filter((t) => client.has(t))).toEqual([]);
  });

  it('parses items and history, dropping malformed parts', () => {
    expect(parseLoomItem({ kind: 'pipeline', ref: 'user:a', tier: 'user', id: 'a' })).toBeNull();
    expect(
      parseLoomItem({
        kind: 'profile',
        ref: 'bundled:r',
        tier: 'bundled',
        id: 'r',
        text: 'id: r',
        hash: 'h',
        editable: false,
        token: 't',
      }),
    ).toEqual({
      kind: 'profile',
      ref: 'bundled:r',
      tier: 'bundled',
      id: 'r',
      text: 'id: r',
      hash: 'h',
      editable: false,
      token: 't',
    });
    const history = parseLoomHistory({
      kind: 'pipeline',
      tier: 'user',
      id: 'a',
      revisions: [{ hash: 'h1', savedAt: 'x', text: 't' }, { hash: 2 }],
    });
    expect(history?.revisions).toEqual([{ hash: 'h1', savedAt: 'x', text: 't' }]);
    expect(parseLoomHistory({ kind: 'pipeline', tier: 'bundled', id: 'a' })).toBeNull();
  });

  it('parses validation, catalog, results, bundle plans, trust and triggers', () => {
    expect(
      parseLoomValidation({ issues: [{ severity: 'warning', path: 'p', message: 'm' }, {}] }),
    ).toEqual({
      token: undefined,
      parsed: true,
      issues: [{ severity: 'warning', path: 'p', message: 'm' }],
    });
    expect(
      parseLoomCatalog({ tools: ['read', 1], skills: [], providers: [{ id: 'a', models: ['m'] }] }),
    ).toMatchObject({ tools: ['read'], providers: [{ id: 'a', models: ['m'] }] });
    expect(parseLoomResult({ action: 'rm -rf', ok: true })).toBeNull();
    expect(parseLoomResult({ action: 'save', ok: true, ref: 'user:a', hash: 'h' })).toMatchObject({
      action: 'save',
      ok: true,
      ref: 'user:a',
    });
    const plan = parseLoomBundlePlan({
      tier: 'project',
      root: 'a',
      hash: 'h',
      items: [
        { kind: 'pipeline', id: 'a', state: 'new', text: 'x' },
        { kind: 'pipeline', id: 'b', state: 'weird', text: 'x' },
      ],
      capabilities: ['runs'],
    });
    expect(plan?.items.map((i) => i.id)).toEqual(['a']);
    expect(
      parseLoomTrust({
        ref: 'project:a',
        hash: 'h',
        items: [{ kind: 'pipeline', ref: 'project:a' }],
      }),
    ).toMatchObject({
      trusted: false,
      items: [{ kind: 'pipeline', ref: 'project:a', hash: '' }],
    });
    const triggers = parseLoomTriggers({
      serve: { running: true, pid: 4 },
      pipelines: [
        {
          ref: 'user:n',
          triggers: [{ index: 0, kind: 'cron', armed: true, next: 'n' }, { kind: 'x' }],
        },
      ],
    });
    expect(triggers?.serve).toEqual({ running: true, pid: 4, since: undefined });
    expect(triggers?.pipelines[0]?.triggers).toHaveLength(1);
  });

  it('folds a skipped node into the run view', () => {
    const graph = { entry: 'a', nodes: [{ id: 'a', type: 'check' }], edges: [] };
    let view = emptyLoomRunView(graph);
    view = applyLoomEvent(view, {
      seq: 1,
      at: '',
      type: 'node.finished',
      node: 'a',
      result: { ok: false, output: null },
    });
    view = applyLoomEvent(view, {
      seq: 2,
      at: '',
      type: 'run.skipped',
      node: 'a',
      result: { ok: true, output: { v: 1 } },
    });
    expect(view.nodes['a']).toMatchObject({ state: 'skipped', output: { v: 1 } });
    expect(view.status).toBe('running');
  });
});
