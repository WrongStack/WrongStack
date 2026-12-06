import { beforeEach, describe, expect, it } from 'vitest';
import { type SurfaceHost, setDefaultSurfaceHost } from '../src/host';
import { lineDiff } from '../src/loom/loom-diff';
import {
  applyLoomFrame,
  LOOM_FRAME_TYPES,
  requestLoom,
  resetLoomStore,
  useLoomStore,
} from '../src/loom/loom-store';

const sent: { type: string; payload: Record<string, unknown> }[] = [];

beforeEach(() => {
  sent.length = 0;
  resetLoomStore();
  setDefaultSurfaceHost({
    getClient: () => ({
      send: (message: { type: string; payload: Record<string, unknown> }) => {
        sent.push(message);
      },
    }),
  } as unknown as SurfaceHost);
});

describe('loom library store', () => {
  it('matches answers to the request that asked, by token', () => {
    const token = requestLoom('loom.item.get', { kind: 'pipeline', ref: 'user:a' });
    expect(sent[0]).toEqual({
      type: 'loom.item.get',
      payload: { kind: 'pipeline', ref: 'user:a', token },
    });
    applyLoomFrame({
      type: 'loom.item',
      payload: {
        token,
        kind: 'pipeline',
        ref: 'user:a',
        tier: 'user',
        id: 'a',
        text: 'loom: 1',
        hash: 'h',
        editable: true,
      },
    });
    expect(useLoomStore.getState().replies[token]).toMatchObject({
      type: 'loom.item',
      payload: { ref: 'user:a', text: 'loom: 1' },
    });
    // A malformed answer is dropped, not stored.
    applyLoomFrame({ type: 'loom.item', payload: { token: 'x', kind: 'nope' } });
    expect(useLoomStore.getState().replies['x']).toBeUndefined();
  });

  it('keeps a token-carrying error with its request, not as a notice', () => {
    const token = requestLoom('loom.item.save', {});
    applyLoomFrame({ type: 'loom.error', payload: { token, message: 'save needs kind' } });
    expect(useLoomStore.getState().replies[token]).toEqual({
      type: 'loom.error',
      payload: { message: 'save needs kind' },
    });
    expect(useLoomStore.getState().notices).toEqual([]);
    applyLoomFrame({ type: 'loom.error', payload: { message: 'no token' } });
    expect(useLoomStore.getState().notices.map((n) => n.text)).toEqual(['no token']);
  });

  it('holds the latest catalog and triggers, and subscribes to every library frame', () => {
    applyLoomFrame({
      type: 'loom.catalog',
      payload: { tools: ['read'], skills: [], providers: [{ id: 'p', models: ['m'] }] },
    });
    applyLoomFrame({
      type: 'loom.triggers',
      payload: { serve: { running: false }, pipelines: [] },
    });
    expect(useLoomStore.getState().catalog?.tools).toEqual(['read']);
    expect(useLoomStore.getState().triggers?.serve.running).toBe(false);
    for (const type of [
      'loom.item',
      'loom.history',
      'loom.validation',
      'loom.result',
      'loom.trust',
    ]) {
      expect(LOOM_FRAME_TYPES).toContain(type);
    }
  });

  it('keeps only the newest replies', () => {
    for (let i = 0; i < 80; i += 1) {
      applyLoomFrame({
        type: 'loom.result',
        payload: { token: `t${i}`, action: 'save', ok: true, message: '' },
      });
    }
    const keys = Object.keys(useLoomStore.getState().replies);
    expect(keys).toHaveLength(64);
    expect(keys.at(-1)).toBe('t79');
    expect(keys).not.toContain('t0');
  });
});

describe('lineDiff', () => {
  it('marks added and removed lines around unchanged ones', () => {
    expect(lineDiff('a\nb\nc', 'a\nB\nc\nd')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'add', text: 'B' },
      { kind: 'remove', text: 'b' },
      { kind: 'same', text: 'c' },
      { kind: 'add', text: 'd' },
    ]);
    expect(lineDiff('x\r\ny', 'x\ny').every((l) => l.kind === 'same')).toBe(true);
  });
});
