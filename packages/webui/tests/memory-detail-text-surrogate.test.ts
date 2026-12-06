/**
 * The memory-detail UI preview (capMemoryDetailText, applied by pushTrace)
 * must never split a surrogate pair at the clip boundary: a dangling high
 * surrogate renders as U+FFFD in the memory inspector. Same back-off contract
 * as truncateDelegateTask / taskBriefPreview (bug-hunt r5, 2026-12-06).
 */
import { describe, expect, it } from 'vitest';
import {
  type MemoryInjectorTrace,
  type MemoryInjectorTraceMemory,
  useMemoryInjectorTraceStore,
} from '../src/stores/memory-injector-store';

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function memory(text: string): MemoryInjectorTraceMemory {
  return {
    id: 'm1',
    kind: 'fact',
    text,
    score: 0.9,
    relationStrength: 1,
    anchors: [],
    tags: [],
    activationReasons: [],
    importance: 0.7,
    confidence: 0.9,
    freshness: 1,
    persistence: 'long_lived',
  };
}

function traceWith(text: string): MemoryInjectorTrace {
  return {
    runId: 'run-1',
    at: '2026-12-06T00:00:00.000Z',
    outcome: 'injected',
    trigger: 'tool',
    toolName: 'read',
    queryPreview: '',
    paths: [],
    taskSignals: [],
    contextPressure: 0,
    budget: { maxHints: 5, maxChars: 1000 },
    candidates: 1,
    eligible: 1,
    rejected: { duplicate: 0, belowScore: 0, alreadyVisible: 0, cooldown: 0, budget: 0 },
    activated: [],
    injected: [memory(text)],
    injectedChars: text.length,
  };
}

function previewFor(text: string): string {
  const store = useMemoryInjectorTraceStore.for('preview-surrogate-session');
  store.getState().resetContext();
  store.getState().pushTrace(traceWith(text));
  return store.getState().contextMemories['m1']!.text;
}

describe('memory detail preview surrogate boundary', () => {
  it('drops the dangling half when an emoji straddles the 299-char cut', () => {
    const out = previewFor('a'.repeat(298) + '😀' + ' tail');
    expect(LONE_SURROGATE.test(out)).toBe(false);
    expect(out).toBe('a'.repeat(298) + '…');
  });

  it('keeps an emoji whose pair ends exactly at the cut point (no over-trim)', () => {
    const out = previewFor('a'.repeat(297) + '😀' + ' tail');
    expect(LONE_SURROGATE.test(out)).toBe(false);
    expect(out).toBe('a'.repeat(297) + '😀…');
  });

  it('keeps short text unchanged', () => {
    expect(previewFor('short memory 😀')).toBe('short memory 😀');
  });

  it('still clips long ASCII at 299 chars plus the ellipsis', () => {
    expect(previewFor('a'.repeat(400))).toBe('a'.repeat(299) + '…');
  });
});