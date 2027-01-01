/**
 * @vitest-environment jsdom
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { useSendWithAck } from '../src/sage/useSendWithAck.js';
import { useAcpRuntime } from '../src/ui/use-acp-runtime.js';

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(async () => {
  if (root) {
    await act(async () => {
      root!.unmount();
    });
    root = null;
  }
  container?.remove();
  container = null;
});

describe('project-surfaces hook lifecycle regressions', () => {
  it('clears modeBusy and drops stale mode responses across concurrent load() and overlapping loadModes()', async () => {
    let api!: ReturnType<typeof useAcpRuntime>;
    const loadResolvers: Array<(v: { options: never[]; values: Record<string, string> }) => void> =
      [];
    const modeResolvers: Array<
      (v: {
        modes: Array<{ id: string; label: string; currentValue: string; options: never[] }>;
      }) => void
    > = [];

    function Harness() {
      api = useAcpRuntime({
        agentId: 'a1',
        request: () => new Promise((r) => loadResolvers.push(r as never)),
        modeRequest: () => new Promise((r) => modeResolvers.push(r as never)),
        onChange: () => {},
      });
      return null;
    }

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(<Harness />);
    });

    await act(async () => {
      void api.loadModes();
      void api.load({}, false);
    });
    await act(async () => {
      loadResolvers.shift()!({ options: [], values: {} });
    });
    await act(async () => {
      modeResolvers.shift()!({
        modes: [{ id: 'm1', label: 'M1', currentValue: 'v1', options: [] }],
      });
    });
    expect(api.modeBusy).toBe(false);
    expect(api.modeSelectors?.[0]?.id).toBe('m1');

    await act(async () => {
      void api.loadModes({ optionId: 'mode', value: 'A' });
      void api.loadModes({ optionId: 'mode', value: 'B' });
    });
    const resolveA = modeResolvers.shift()!;
    const resolveB = modeResolvers.shift()!;
    await act(async () => {
      resolveB({ modes: [{ id: 'mB', label: 'B', currentValue: 'B', options: [] }] });
    });
    await act(async () => {
      resolveA({ modes: [{ id: 'mA', label: 'A', currentValue: 'A', options: [] }] });
    });
    expect(api.modeSelectors?.[0]?.id).toBe('mB');
    expect(api.modeBusy).toBe(false);
  });

  it('cleans up listener and rejects when send() throws synchronously in useSendWithAck', async () => {
    let activeListeners = 0;
    let sendWithAck!: ReturnType<typeof useSendWithAck>;
    const handlers = new Set<(msg: { payload: Record<string, unknown> }) => void>();
    const client = {
      on: (_type: string, fn: (msg: { payload: Record<string, unknown> }) => void) => {
        activeListeners += 1;
        handlers.add(fn);
        return () => {
          if (handlers.delete(fn)) activeListeners -= 1;
        };
      },
    };

    function Harness() {
      const mountedRef = useRef(true);
      const mutationCleanupRef = useRef<(() => void) | null>(null);
      const mutationGenerationRef = useRef(0);
      sendWithAck = useSendWithAck({
        client: client as never,
        mountedRef,
        mutationCleanupRef,
        mutationGenerationRef,
        setMutationError: () => {},
      });
      return null;
    }

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(<Harness />);
    });

    await expect(
      sendWithAck(
        'memory.sage.recover',
        () => {
          throw new Error('socket closed');
        },
        () => {},
      ),
    ).rejects.toThrow('socket closed');
    expect(activeListeners).toBe(0);
  });
});
