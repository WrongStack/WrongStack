/**
 * @vitest-environment jsdom
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type DeferredReply = ReturnType<typeof deferred<Record<string, unknown>>>;
const calls: Array<{ projectId: string; method: string; gate: DeferredReply }> = [];

vi.mock('../src/journal-tail', () => ({
  projectRequest: (projectId: string, method: string) => {
    const gate = deferred<Record<string, unknown>>();
    calls.push({ projectId, method, gate });
    return gate.promise;
  },
  journalTail: () => ({
    listen: () => () => {},
  }),
}));

vi.mock('../src/desktop-i18n', () => ({
  useDesktopText: () => ({
    t: (_key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? _key,
  }),
}));

import { KanbanCompanionSettings } from '../src/KanbanCompanionSettings';

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeEach(() => {
  calls.length = 0;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  if (root) {
    await act(async () => {
      root!.unmount();
    });
  }
  container?.remove();
  root = null;
  container = null;
});

describe('F73: KanbanCompanionSettings projectId switch race', () => {
  it('resets busy on projectId switch during an in-flight toggle and ignores stale replies', async () => {
    await act(async () => {
      root!.render(<KanbanCompanionSettings projectId="proj-A" />);
    });
    const getA = calls.find(
      (c) => c.projectId === 'proj-A' && c.method === 'kanban.companion.get',
    )!;
    await act(async () => {
      getA.gate.resolve({ success: true, data: { enabled: false } });
      await getA.gate.promise;
    });
    const checkbox = () => container!.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await act(async () => {
      checkbox().click();
    });
    expect(checkbox().disabled).toBe(true);
    const setA = calls.find(
      (c) => c.projectId === 'proj-A' && c.method === 'kanban.companion.set',
    )!;

    await act(async () => {
      root!.render(<KanbanCompanionSettings projectId="proj-B" />);
    });
    const getB = calls.find(
      (c) => c.projectId === 'proj-B' && c.method === 'kanban.companion.get',
    )!;
    await act(async () => {
      getB.gate.resolve({ success: true, data: { enabled: true } });
      await getB.gate.promise;
    });
    expect(checkbox().disabled).toBe(false);
    expect(checkbox().checked).toBe(true);

    await act(async () => {
      setA.gate.reject(new Error('stale A error'));
      await setA.gate.promise.catch(() => {});
    });
    expect(checkbox().disabled).toBe(false);
    expect(container!.textContent).not.toContain('stale A error');
  });

  it('ignores a stale proj-A toggle reply after rapid proj-A -> proj-B -> proj-A switch', async () => {
    await act(async () => {
      root!.render(<KanbanCompanionSettings projectId="proj-A" />);
    });
    const getA1 = calls[0]!;
    await act(async () => {
      getA1.gate.resolve({ success: true, data: { enabled: false } });
      await getA1.gate.promise;
    });
    const checkbox = () => container!.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await act(async () => {
      checkbox().click();
    });
    const staleSetA = calls.find(
      (c) => c.projectId === 'proj-A' && c.method === 'kanban.companion.set',
    )!;

    await act(async () => {
      root!.render(<KanbanCompanionSettings projectId="proj-B" />);
    });
    await act(async () => {
      root!.render(<KanbanCompanionSettings projectId="proj-A" />);
    });
    const getA2 = calls
      .filter((c) => c.projectId === 'proj-A' && c.method === 'kanban.companion.get')
      .at(-1)!;
    await act(async () => {
      getA2.gate.resolve({ success: true, data: { enabled: false } });
      await getA2.gate.promise;
    });
    expect(checkbox().disabled).toBe(false);
    expect(checkbox().checked).toBe(false);

    await act(async () => {
      staleSetA.gate.resolve({ success: true, data: { enabled: true } });
      await staleSetA.gate.promise;
    });
    expect(checkbox().checked).toBe(false);
  });
});
