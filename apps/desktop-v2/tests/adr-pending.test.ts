/**
 * @vitest-environment jsdom
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADR_PENDING_POLL_MS, AdrPending, adrPendingCount } from '../src/AdrPending';
import type { EngineCommand } from '../src/engine-operations';

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});

function engine(pending: () => number | Error) {
  const calls: string[] = [];
  const command = vi.fn(async (_type: string, payload: Record<string, unknown>) => {
    calls.push(String(payload['args']));
    const value = pending();
    if (value instanceof Error) return { error: value.message };
    return { message: JSON.stringify({ projectId: 'p', pending: value, total: 3, version: 'v' }) };
  }) as unknown as EngineCommand;
  return { command, calls };
}

async function flush() {
  for (let i = 0; i < 4; i++) await act(async () => {});
}

describe('ADR pending badge', () => {
  it('reads only a whole, non-negative pending count', () => {
    expect(adrPendingCount('{"pending":2}')).toBe(2);
    expect(adrPendingCount('{"pending":0}')).toBe(0);
    expect(adrPendingCount('{"pending":-1}')).toBeNull();
    expect(adrPendingCount('{"pending":"2"}')).toBeNull();
    expect(adrPendingCount('not json')).toBeNull();
  });

  it('shows waiting proposals, hides at zero or on an engine error, and asks again each minute', async () => {
    let value: number | Error = 2;
    const { command, calls } = engine(() => value);
    await act(async () => root.render(createElement(AdrPending, { command })));
    await flush();
    expect(calls).toEqual(['summary-json']);
    expect(host.querySelector('[role="status"]')?.textContent).toContain('2');

    value = 0;
    await act(async () => vi.advanceTimersByTime(ADR_PENDING_POLL_MS));
    await flush();
    expect(calls).toHaveLength(2);
    expect(host.querySelector('[role="status"]')).toBeNull();

    value = new Error('engine stopped');
    await act(async () => window.dispatchEvent(new Event('focus')));
    await flush();
    expect(calls).toHaveLength(3);
    expect(host.querySelector('[role="status"]')).toBeNull();
  });
});
