import { describe, expect, it } from 'vitest';
import { applyLoomEvent, emptyLoomRunView } from '../src/loom.js';
import {
  CLIENT_LOOM_LIBRARY_MESSAGE_TYPES,
  parseLoomBundle,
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

describe('loom library parsers reject every malformed part', () => {
  it('parses items', () => {
    const item = { kind: 'prompt', ref: 'user:a', tier: 'user', id: 'a', text: '' };
    expect(parseLoomItem('x')).toBeNull();
    expect(parseLoomItem({ ...item, kind: 'other' })).toBeNull();
    expect(parseLoomItem({ ...item, ref: undefined })).toBeNull();
    expect(parseLoomItem({ ...item, id: 1 })).toBeNull();
    expect(parseLoomItem({ ...item, tier: 'bundle' })).toBeNull();
    expect(parseLoomItem(item)).toEqual({
      token: undefined,
      kind: 'prompt',
      ref: 'user:a',
      tier: 'user',
      id: 'a',
      text: '',
      hash: '',
      editable: false,
    });
    expect(parseLoomItem({ ...item, tier: 'project', editable: true })).toMatchObject({
      tier: 'project',
      editable: true,
    });
  });

  it('parses history', () => {
    expect(parseLoomHistory(null)).toBeNull();
    expect(parseLoomHistory({ kind: 'x', tier: 'user', id: 'a' })).toBeNull();
    expect(parseLoomHistory({ kind: 'profile', tier: 'user' })).toBeNull();
    expect(
      parseLoomHistory({
        token: 't',
        kind: 'profile',
        tier: 'project',
        id: 'a',
        revisions: ['x', { hash: 'h' }, { hash: 'h2', text: 'x' }],
      }),
    ).toEqual({
      token: 't',
      kind: 'profile',
      tier: 'project',
      id: 'a',
      revisions: [{ hash: 'h2', savedAt: '', text: 'x' }],
    });
    expect(
      parseLoomHistory({ kind: 'prompt', tier: 'user', id: 'a', revisions: 'x' })?.revisions,
    ).toEqual([]);
  });

  it('parses validation', () => {
    expect(parseLoomValidation(1)).toBeNull();
    expect(
      parseLoomValidation({
        token: 't',
        parsed: false,
        issues: ['x', { message: 'm' }, { severity: 'error', path: 'p', message: 'e' }],
      }),
    ).toEqual({
      token: 't',
      parsed: false,
      issues: [
        { severity: 'error', path: '', message: 'm' },
        { severity: 'error', path: 'p', message: 'e' },
      ],
    });
    expect(parseLoomValidation({ issues: 'x' })).toEqual({
      token: undefined,
      parsed: true,
      issues: [],
    });
  });

  it('parses catalogs', () => {
    expect(parseLoomCatalog([])).toBeNull();
    expect(
      parseLoomCatalog({
        token: 't',
        tools: 'x',
        skills: ['s', 2],
        providers: ['x', { id: 1 }, { id: 'p', models: 'm' }],
        warning: 'partial',
      }),
    ).toEqual({
      token: 't',
      tools: [],
      skills: ['s'],
      providers: [{ id: 'p', models: [] }],
      warning: 'partial',
    });
    expect(parseLoomCatalog({ providers: 'x' })?.providers).toEqual([]);
  });

  it('parses results', () => {
    expect(parseLoomResult(null)).toBeNull();
    expect(parseLoomResult({ ok: true })).toBeNull();
    expect(parseLoomResult({ token: 't', action: 'serve.stop', message: 'stopped' })).toEqual({
      token: 't',
      action: 'serve.stop',
      ok: false,
      message: 'stopped',
      ref: undefined,
      hash: undefined,
    });
    expect(parseLoomResult({ action: 'delete' })?.message).toBe('');
  });

  it('parses bundles', () => {
    expect(parseLoomBundle('x')).toBeNull();
    expect(parseLoomBundle({ json: '{}' })).toBeNull();
    expect(parseLoomBundle({ ref: 'user:a' })).toBeNull();
    expect(parseLoomBundle({ ref: 'user:a', json: '' })).toEqual({
      token: undefined,
      ref: 'user:a',
      json: '',
      hash: '',
    });
    expect(parseLoomBundle({ token: 't', ref: 'user:a', json: '{}', hash: 'h' })).toEqual({
      token: 't',
      ref: 'user:a',
      json: '{}',
      hash: 'h',
    });
  });

  it('parses bundle plans', () => {
    expect(parseLoomBundlePlan(null)).toBeNull();
    expect(parseLoomBundlePlan({ tier: 'bundled', root: 'r' })).toBeNull();
    expect(parseLoomBundlePlan({ tier: 'user' })).toBeNull();
    expect(
      parseLoomBundlePlan({
        token: 't',
        tier: 'user',
        root: 'r',
        items: [
          'x',
          { kind: 'x', id: 'a', state: 'new', text: '' },
          { kind: 'prompt', state: 'new', text: '' },
          { kind: 'prompt', id: 'a', state: 'new' },
          { kind: 'prompt', id: 'b', state: 'replaces', text: 'n', current: 'o' },
          { kind: 'profile', id: 'c', state: 'unchanged', text: 'n' },
        ],
        capabilities: 'x',
      }),
    ).toEqual({
      token: 't',
      tier: 'user',
      root: 'r',
      hash: '',
      items: [
        { kind: 'prompt', id: 'b', state: 'replaces', text: 'n', current: 'o' },
        { kind: 'profile', id: 'c', state: 'unchanged', text: 'n', current: undefined },
      ],
      capabilities: [],
    });
    expect(parseLoomBundlePlan({ tier: 'project', root: 'r', items: 'x' })?.items).toEqual([]);
  });

  it('parses trust reviews', () => {
    expect(parseLoomTrust(1)).toBeNull();
    expect(parseLoomTrust({ hash: 'h' })).toBeNull();
    expect(parseLoomTrust({ ref: 'project:a' })).toBeNull();
    expect(
      parseLoomTrust({
        token: 't',
        ref: 'project:a',
        hash: 'h',
        capabilities: ['shell'],
        dynamic: ['x', 1],
        items: [
          'x',
          { kind: 'x', ref: 'r' },
          { kind: 'prompt' },
          { kind: 'prompt', ref: 'p', hash: 'ph' },
        ],
        trusted: true,
      }),
    ).toEqual({
      token: 't',
      ref: 'project:a',
      hash: 'h',
      capabilities: ['shell'],
      dynamic: ['x'],
      items: [{ kind: 'prompt', ref: 'p', hash: 'ph' }],
      trusted: true,
    });
    expect(parseLoomTrust({ ref: 'project:a', hash: 'h', items: 'x' })?.items).toEqual([]);
  });

  it('parses triggers', () => {
    expect(parseLoomTriggers('x')).toBeNull();
    expect(
      parseLoomTriggers({
        token: 't',
        serve: { running: 'yes', pid: '4', since: 's' },
        pipelines: [
          'x',
          { ref: 1 },
          { ref: 'user:a', triggers: 'x' },
          {
            ref: 'user:b',
            triggers: [
              'x',
              { index: 0 },
              { index: 1, kind: 'cron', summary: '0 * * * *', stale: true },
            ],
          },
        ],
      }),
    ).toEqual({
      token: 't',
      serve: { running: false, pid: undefined, since: 's' },
      pipelines: [
        { ref: 'user:a', triggers: [] },
        {
          ref: 'user:b',
          triggers: [
            {
              index: 1,
              kind: 'cron',
              summary: '0 * * * *',
              armed: false,
              stale: true,
              next: undefined,
            },
          ],
        },
      ],
    });
    expect(parseLoomTriggers({ serve: 'x', pipelines: 'x' })).toEqual({
      token: undefined,
      serve: { running: false, pid: undefined, since: undefined },
      pipelines: [],
    });
  });
});
