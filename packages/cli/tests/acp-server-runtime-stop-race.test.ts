import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  telemetryStarts: 0,
  telemetryStops: 0,
  prepareGate: null as { promise: Promise<void>; resolve: () => void } | null,
}));

vi.mock('../src/acp-server-agent.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/acp-server-agent.js')>();
  return {
    ...actual,
    buildAcpServerAgentFactory: () => {
      const fn = async () => ({}) as never;
      (fn as unknown as { prepareProvider: () => Promise<void> }).prepareProvider = async () => {
        if (state.prepareGate) {
          const g = state.prepareGate;
          state.prepareGate = null;
          await g.promise;
        }
      };
      return fn as never;
    },
  };
});

vi.mock('../src/acp-hq-telemetry.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/acp-hq-telemetry.js')>();
  return {
    ...actual,
    startAcpHqTelemetry: () => {
      state.telemetryStarts++;
      return {
        stop: () => {
          state.telemetryStops++;
        },
        wrapAgentFactory: (raw: unknown) => raw,
        recordSession: () => {},
      } as never;
    },
  };
});

import { createAcpServerRuntime } from '../src/acp-server-runtime.js';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('acp-server-runtime stop vs authGate race regression', () => {
  beforeEach(() => {
    state.telemetryStarts = 0;
    state.telemetryStops = 0;
    state.prepareGate = null;
  });

  it('F61: stop() during reloadConfig or prepareProvider does not leak telemetry or mark runtime ready', async () => {
    const unconfigured = { provider: '', model: '', providers: {} } as never;
    const configured = {
      provider: 'anthropic',
      model: 'claude-sonnet-4-6',
      providers: { anthropic: { apiKey: 'sk-test' } },
    } as never;
    const makeDeps = () =>
      ({
        config: unconfigured,
        projectRoot: '/tmp',
        events: { emit: () => {}, on: () => () => {} },
      }) as never;

    // Case 1: stop() during reloadConfig()
    const reloadGate = deferred<typeof configured>();
    const rt1 = createAcpServerRuntime(makeDeps(), { reloadConfig: () => reloadGate.promise });
    const p1 = rt1.authGate();
    await Promise.resolve();
    rt1.stop();
    reloadGate.resolve(configured);
    const res1 = await p1;
    expect(res1.ok).toBe(false);
    expect(rt1.ready()).toBe(false);
    expect(state.telemetryStarts).toBe(0);
    expect(state.telemetryStops).toBe(0);

    // Case 2: stop() during prepareProvider()
    const prepGate = deferred<void>();
    state.prepareGate = prepGate;
    const rt2 = createAcpServerRuntime(makeDeps(), { reloadConfig: async () => configured });
    const p2 = rt2.authGate();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    rt2.stop();
    prepGate.resolve();
    const res2 = await p2;
    expect(res2.ok).toBe(false);
    expect(rt2.ready()).toBe(false);
    expect(state.telemetryStarts).toBe(state.telemetryStops);
  });
});
