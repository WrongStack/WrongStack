// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { EventBus } from '@wrongstack/contracts/kernel';
import { useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useProviderEventBridge } from '../src/hooks/use-provider-event-bridge.js';

/** `/tool <name> result simple` → `tools.resultRenderMode` → registry → card. */
describe('per-tool result mode in the terminal', () => {
  it('marks the card of a tool set to simple', () => {
    const events = new EventBus();
    const dispatch = vi.fn();
    const agent = {
      ctx: { session: { id: 's' }, todos: [] },
      tools: { getResultRenderMode: (name: string) => (name === 'bash' ? 'simple' : 'extend') },
    };
    const { unmount } = renderHook(() =>
      useProviderEventBridge({
        events,
        agent: agent as never,
        dispatch,
        streamingTextRef: useRef(''),
        streamSegmentsRef: useRef([]),
        pendingDeltaRef: useRef(''),
        flushTimerRef: useRef(null),
        sessionGenerationRef: useRef(1),
        activeRunGenerationRef: useRef(1),
        assistantCommittedThisRunRef: useRef(false),
        setMemoryContextMonitor: vi.fn(),
      }),
    );
    for (const name of ['bash', 'grep']) {
      act(() =>
        events.emit('tool.executed', { id: name, name, ok: true, durationMs: 1, output: 'x' }),
      );
    }
    const cards = dispatch.mock.calls
      .map(([action]) => action)
      .filter((action) => action.type === 'addEntry')
      .map((action) => [action.entry.name, action.entry.resultRenderMode]);
    expect(cards).toEqual([
      ['bash', 'simple'],
      ['grep', 'extend'],
    ]);
    unmount();
  });
});
