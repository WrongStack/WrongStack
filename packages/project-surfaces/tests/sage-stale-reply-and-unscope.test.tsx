/**
 * @vitest-environment jsdom
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type SurfaceClient, type SurfaceHost, SurfaceHostProvider } from '../src/host.js';
import { AudienceMemoryPanel } from '../src/sage/audience/AudienceMemoryPanel.js';
import { createSageSocket } from '../src/sage/socket.js';
import type { MemoryForFileResponse, SageEntry } from '../src/sage/types.js';
import { useMemoryForFile } from '../src/sage/useMemoryForFile.js';

interface Frame {
  type: string;
  payload: Record<string, unknown>;
}

let root: Root;
let container: HTMLDivElement;
/** What reaches the server: the JSON of every request, never the object itself. */
let sent: Frame[];
let listeners: Map<string, Set<(message: Frame) => void>>;
let host: SurfaceHost;

const emit = (type: string, payload: Record<string, unknown>) =>
  act(async () => {
    for (const listener of [...(listeners.get(type) ?? [])]) listener({ type, payload });
  });
const show = (children: ReactNode) =>
  act(async () => root.render(<SurfaceHostProvider host={host}>{children}</SurfaceHostProvider>));

beforeEach(() => {
  sent = [];
  listeners = new Map();
  const send = (message: object) => void sent.push(JSON.parse(JSON.stringify(message)) as Frame);
  const client = {
    on(type: string, listener: (message: Frame) => void) {
      const set = listeners.get(type) ?? new Set();
      listeners.set(type, set.add(listener));
      return () => void set.delete(listener);
    },
    findMemoriesForFile: (payload: object) => send({ type: 'memory.sage.forFile', payload }),
  } as unknown as SurfaceClient;
  const socket = createSageSocket(client, send);
  host = { getClient: () => client, useSageSocket: () => socket } as unknown as SurfaceHost;
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('file memories', () => {
  let latest: ReturnType<typeof useMemoryForFile>;
  function Probe({ showDeleted }: { showDeleted: boolean }) {
    latest = useMemoryForFile({ filePath: 'src/a.ts', showDeleted });
    return null;
  }
  const response = (totalCount: number): MemoryForFileResponse => ({
    filePath: 'src/a.ts',
    primaryMatches: [],
    symbolMatches: [],
    relatedMatches: [],
    totalCount,
    activeCount: 0,
    supersededCount: 0,
    reviewPendingCount: 0,
  });

  it('waits for the answer to the newest question about the same file', async () => {
    await show(<Probe showDeleted={false} />);
    await show(<Probe showDeleted />);
    const [first, second] = sent.map((frame) => frame.payload['requestId']);
    expect(sent.map((frame) => frame.payload['showDeleted'])).toEqual([false, true]);

    // The server answers both, in order, and echoes the id of each request.
    await emit('memory.sage.forFile', { response: response(1), requestId: first });
    expect(latest).toMatchObject({ loading: true, data: null });
    await emit('memory.sage.forFile', { response: response(2), requestId: second });
    expect(latest).toMatchObject({ loading: false, data: { totalCount: 2 } });
  });

  it('does not show the error of an older question', async () => {
    await show(<Probe showDeleted={false} />);
    await show(<Probe showDeleted />);
    await emit('memory.sage.forFile', {
      error: 'store busy',
      requestId: sent[0]?.payload['requestId'],
    });
    expect(latest).toMatchObject({ loading: true, error: null });
  });

  it('still takes an answer that names no request', async () => {
    await show(<Probe showDeleted={false} />);
    await emit('memory.sage.forFile', { response: response(3) });
    expect(latest).toMatchObject({ loading: false, data: { totalCount: 3 } });
  });
});

it('sends the removal of an audience scope to the server', async () => {
  const memory: SageEntry = {
    id: 'mem_reviewer',
    revision: 1,
    scope: 'project',
    kind: 'workflow',
    status: 'active',
    text: 'Check the public API first.',
    importance: 0.8,
    confidence: 0.9,
    freshness: 1,
    tags: [],
    anchors: [],
    audience: { roles: ['reviewer'] },
    createdAt: '2026-07-16T08:00:00.000Z',
    updatedAt: '2026-07-16T08:00:00.000Z',
  };
  await show(<AudienceMemoryPanel />);
  await emit('memory.sage.list', { memories: [memory] });
  const button = container.querySelector('.lucide-shield-off')?.closest('button');
  await act(async () => button?.click());

  // `undefined` does not survive JSON: the server refused the update as empty.
  expect(sent.at(-1)).toEqual({
    type: 'memory.sage.update',
    payload: { id: 'mem_reviewer', audience: {} },
  });
});
