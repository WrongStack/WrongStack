// Bug-hunt round 7 (2026-12-06) — wsToVizEvent prose label cuts must end on
// code-point boundaries. Commit 019eff3b22 guarded coordinator-monitor's
// clipText but missed these cuts; the labels render in the office-map HUD
// feed (Hud.tsx) and flow-edge labels (edges.tsx), where a lone surrogate
// shows U+FFFD. Same guard now lives in viz-pipeline's clipLabel.
import { describe, expect, it } from 'vitest';
import { wsToVizEvent } from '../../src/stores/viz-store';

const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe('wsToVizEvent label cuts stay well-formed', () => {
  it('provider.text_delta: emoji straddling the 60-unit cut is dropped whole', () => {
    const ev = wsToVizEvent('provider.text_delta', { text: 'a'.repeat(59) + '😀' + ' tail' });
    expect(ev).not.toBeNull();
    expect(LONE_SURROGATE.test(ev!.label)).toBe(false);
    expect(ev!.label).toBe('a'.repeat(59));
  });

  it('delegate.started: task emoji straddling the 80-unit cut is dropped whole', () => {
    const ev = wsToVizEvent('delegate.started', {
      target: 'worker',
      task: 'b'.repeat(79) + '🚀' + ' more',
    });
    expect(LONE_SURROGATE.test(ev!.label)).toBe(false);
    expect(ev!.label).toBe('b'.repeat(79));
  });

  it.each([
    ['provider.stream_error', { message: 'c'.repeat(79) + '💥' + ' rest' }],
    ['compaction.failed', { message: 'c'.repeat(79) + '💥' + ' rest' }],
    ['tool.progress', { name: 'bash', event: { text: 'd'.repeat(59) + '🔥' + ' rest' } }],
    [
      'delegate.completed',
      { target: 'worker', ok: true, summary: 'e'.repeat(79) + '🎉' + ' rest' },
    ],
  ])('%s: emoji straddling the cut never leaves a lone surrogate', (type, payload) => {
    const ev = wsToVizEvent(type, payload);
    expect(ev).not.toBeNull();
    expect(LONE_SURROGATE.test(ev!.label)).toBe(false);
  });

  it('subagent iteration_summary: partialText emoji straddling the cut', () => {
    const ev = wsToVizEvent('subagent.event', {
      kind: 'iteration_summary',
      subagentId: 'a1',
      partialText: 'f'.repeat(79) + '🧠' + ' rest',
    });
    expect(ev).not.toBeNull();
    expect(LONE_SURROGATE.test(ev!.label)).toBe(false);
  });

  it('CONTROL: complete emoji inside the limit is preserved', () => {
    const ev = wsToVizEvent('provider.text_delta', { text: 'ok 😀 done' });
    expect(ev!.label).toBe('ok 😀 done');
  });

  it('CONTROL: plain ASCII still clips at exactly 60 units', () => {
    const ev = wsToVizEvent('provider.text_delta', { text: 'x'.repeat(100) });
    expect(ev!.label).toBe('x'.repeat(60));
  });

  it('CONTROL: emoji pair ending exactly at the cut is kept whole', () => {
    const ev = wsToVizEvent('provider.text_delta', { text: 'a'.repeat(58) + '😀' + ' tail' });
    expect(ev!.label).toBe('a'.repeat(58) + '😀');
  });
});