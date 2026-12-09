import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HqPublisher, HqSageRecord } from '@wrongstack/hq';
import type { SageHqSyncConnection } from '@wrongstack/sage';
import { afterEach, describe, expect, it, vi } from 'vitest';

const kanbanBridgeSpy = vi.hoisted(() => ({
  subscribed: 0,
  unsubscribed: 0,
}));

vi.mock('@wrongstack/kanban', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@wrongstack/kanban')>();
  return {
    ...actual,
    listBoardIds: vi.fn(async () => []),
    readBoard: vi.fn(async () => null),
    readKanbanMetadata: vi.fn(async () => null),
    writeKanbanMetadata: vi.fn(async () => {}),
    bridgeKanbanSupervisor: vi.fn(() => {
      kanbanBridgeSpy.subscribed++;
      return () => {
        kanbanBridgeSpy.unsubscribed++;
      };
    }),
  };
});

import { createKanbanHqSync } from '../src/hq-host/kanban-hq-sync.js';
import { createSageHqSync } from '../src/hq-host/sage-hq-sync.js';
import { WrongForgeLeaderProvider } from '../src/wrongforge-leader/wrongforge-leader-provider.js';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('runtime HQ sync & WrongForge leader lifecycle regressions', () => {
  const prevForceIpc = process.env['WRONGSTACK_KANBAN_FORCE_IPC'];

  afterEach(() => {
    if (prevForceIpc === undefined) delete process.env['WRONGSTACK_KANBAN_FORCE_IPC'];
    else process.env['WRONGSTACK_KANBAN_FORCE_IPC'] = prevForceIpc;
    kanbanBridgeSpy.subscribed = 0;
    kanbanBridgeSpy.unsubscribed = 0;
  });

  it('F24: does not leak a Kanban daemon subscription when stop() runs before attachPublisher microtask', async () => {
    process.env['WRONGSTACK_KANBAN_FORCE_IPC'] = '1';
    const root = mkdtempSync(join(tmpdir(), 'ws-f24-'));
    const publisher = {
      connected: true,
      project: { projectId: 'proj-f24', name: 'f24', root },
      publishEvent: vi.fn(),
      onConnected: vi.fn(() => () => {}),
    } as unknown as HqPublisher;

    try {
      const sync = createKanbanHqSync(root, 'proj-f24');
      const attachPromise = sync.attachPublisher(publisher);
      sync.stop();
      await attachPromise;

      expect(kanbanBridgeSpy.subscribed).toBe(0);
      expect(kanbanBridgeSpy.unsubscribed).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('F25: drains remote records and onConnected resyncs that arrive while refresh() is in flight', async () => {
    const record: HqSageRecord = {
      id: 'mem-1',
      revision: 1,
      changeId: '0123456789abcdef0123456789abcdef',
      memory: null,
    };

    // Path A: handleRemote during in-flight getHqSyncVersion
    {
      const gate = deferred<string>();
      const applyCalls: unknown[] = [];
      let versionCalls = 0;
      const owner = {
        call: vi.fn(async (method: string, params: unknown) => {
          if (method === 'getHqSyncVersion') return ++versionCalls === 1 ? gate.promise : 'v1';
          if (method === 'listHqSync') return [];
          if (method === 'applyHqSync') {
            applyCalls.push(params);
            return { ok: true };
          }
          return undefined;
        }),
        close: vi.fn(),
      } as unknown as SageHqSyncConnection;

      const publisher = {
        connected: true,
        project: { projectId: 'p1', name: 'p1', root: '/tmp' },
        publishEvent: vi.fn(),
        onConnected: vi.fn(() => () => {}),
      } as unknown as HqPublisher;

      const sync = createSageHqSync('/tmp', publisher, undefined, owner);
      try {
        const remotePromise = sync.handleRemote({ projectId: 'p1', records: [record] });
        gate.resolve('v1');
        await remotePromise;
        expect(applyCalls).toHaveLength(1);
      } finally {
        sync.stop();
      }
    }

    // Path B: onConnected during in-flight getHqSyncVersion
    {
      const gate = deferred<string>();
      let versionCalls = 0;
      let listCalls = 0;
      let onConnectedCb: (() => void) | undefined;
      const owner = {
        call: vi.fn(async (method: string) => {
          if (method === 'getHqSyncVersion') return ++versionCalls === 1 ? gate.promise : 'v2';
          if (method === 'listHqSync') {
            listCalls++;
            return [];
          }
          return undefined;
        }),
        close: vi.fn(),
      } as unknown as SageHqSyncConnection;

      const publisher = {
        connected: true,
        project: { projectId: 'p2', name: 'p2', root: '/tmp' },
        publishEvent: vi.fn(),
        onConnected: vi.fn((cb: () => void) => {
          onConnectedCb = cb;
          return () => {};
        }),
      } as unknown as HqPublisher;

      const sync = createSageHqSync('/tmp', publisher, undefined, owner);
      try {
        onConnectedCb?.();
        gate.resolve('v1');
        for (let i = 0; i < 15; i++) await Promise.resolve();
        expect(versionCalls).toBe(2);
        expect(listCalls).toBe(1);
      } finally {
        sync.stop();
      }
    }
  });

  it('F26: WrongForgeLeaderProvider.closeAll() untracks the provider from globalThis liveLeaders', async () => {
    const hostKey = Symbol.for('wrongstack.acp-leader.host');
    const hostState = (globalThis as Record<symbol, { liveLeaders: Set<unknown> }>)[hostKey]!;

    const wf = new WrongForgeLeaderProvider({
      bootConfig: {} as never,
      buildProvider: () => undefined,
    });
    expect(hostState.liveLeaders.has(wf)).toBe(true);
    await wf.closeAll();
    expect(hostState.liveLeaders.has(wf)).toBe(false);
  });
});
