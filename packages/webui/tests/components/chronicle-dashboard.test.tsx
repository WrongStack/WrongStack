import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChronicleDashboard } from '@/components/ChronicleDashboard';
import { emptySummary } from '@/components/chronicle-event-detail';
import { i18n } from '@/i18n';
import type {
  ChronicleEventView,
  ChronicleQueryResult,
  WSClientMessage,
  WSServerMessage,
} from '@/types';

const { getWSClient } = vi.hoisted(() => ({ getWSClient: vi.fn() }));
vi.mock('@/lib/ws-client', () => ({ getWSClient }));

function createTransport(
  capabilities = [
    'chronicle.query',
    'chronicle.facets',
    'chronicle.status',
    'chronicle.metrics',
    'chronicle.graph',
  ],
) {
  const listeners = new Map<string, (message: WSServerMessage) => void>();
  const client = {
    send: vi.fn<(message: WSClientMessage) => void>(),
    supportsCapability: (capability: string) => capabilities.includes(capability),
    on: (type: string, handler: (message: WSServerMessage) => void) => {
      listeners.set(type, handler);
      return () => listeners.delete(type);
    },
  };
  return {
    client,
    listeners,
    reply(message: WSServerMessage) {
      const receive = listeners.get(message.type);
      if (!receive) throw new Error(`No Chronicle listener for ${message.type}`);
      act(() => receive(message));
    },
    lastQuery() {
      return client.send.mock.calls
        .map(([message]) => message)
        .filter((message) => message.type === 'chronicle.query')
        .at(-1)?.payload.query;
    },
  };
}

function event(eventId: string, eventType: string, outcome: string): ChronicleEventView {
  return {
    schemaVersion: 1,
    eventId,
    eventType,
    outcome,
    sequence: 12,
    observedAt: '2026-12-01T10:00:00.000Z',
    persistedAt: '2026-12-01T10:00:00.000Z',
    hash: '0123456789abcdef0123456789abcdef',
    previousHash: '',
    scope: {},
    correlation: {},
  };
}

function queryResult(
  events: ChronicleEventView[],
  extra?: Partial<ChronicleQueryResult>,
): WSServerMessage {
  return {
    type: 'chronicle.query_result',
    payload: {
      events,
      total: events.length,
      scannedEvents: events.length,
      sourceFiles: 1,
      invalidLines: 0,
      summary: emptySummary,
      ...extra,
    },
  };
}

describe('Chronicle dashboard', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
  });

  afterEach(() => {
    cleanup();
    getWSClient.mockReset();
    vi.unstubAllGlobals();
  });

  it('queries recent evidence, metrics and collector status, then renders the pipeline and results', () => {
    const transport = createTransport();
    getWSClient.mockReturnValue(transport.client);
    render(<ChronicleDashboard />);

    expect(screen.getByText('Reading journal')).toBeTruthy();
    expect(transport.lastQuery()).toEqual({ limit: 300, order: 'desc', from: expect.any(String) });
    expect(transport.client.send).toHaveBeenCalledWith({ type: 'chronicle.status' });
    expect(transport.client.send).toHaveBeenCalledWith({
      type: 'chronicle.metrics',
      payload: { view: 'providers' },
    });
    expect(transport.client.send).toHaveBeenCalledWith({
      type: 'chronicle.metrics',
      payload: { view: 'tasks', limit: 200 },
    });
    transport.reply({
      type: 'chronicle.status_result',
      payload: {
        mode: 'server',
        protocolVersion: 1,
        pid: 4242,
        projectRoot: '/project',
        projectDir: '/state/project',
        chronicleDirectory: '/state/project/chronicle',
        endpoint: '/state/project/chronicle.sock',
        startedAt: '2026-07-27T00:00:00.000Z',
        checkedAt: 1,
        uptimeMs: 10_000,
        clients: 3,
        activeRequests: 1,
        journal: { pendingEvents: 0, rejectedEvents: 0, largestBatch: 4 },
        watcher: { active: true, watchedFiles: 12 },
        memory: { rss: 1, heapUsed: 1, heapTotal: 2, external: 0 },
        pipeline: {
          collection: 'session-event-adapters',
          processing: 'project-chronicle-server',
          storage: '/state/project/chronicle',
          serving: 'webui-server',
        },
      },
    });
    transport.reply(
      queryResult([event('tool-event', 'tool.executed', 'success')], {
        summary: { ...emptySummary, logicalRequests: 4, modelAttempts: 7, providers: 2, models: 3 },
        invalidLines: 2,
      }),
    );

    expect(screen.getByText('Chronicle ownership')).toBeTruthy();
    expect(screen.getByText('session-event-adapters')).toBeTruthy();
    expect(screen.getByText('project-chronicle-server')).toBeTruthy();
    expect(screen.getByText('webui-server')).toBeTruthy();
    expect(screen.getByText('state/project/chronicle')).toBeTruthy();
    expect(screen.getByText('Live evidence')).toBeTruthy();
    expect(screen.getByText('7 attempts · 2 providers · 3 models')).toBeTruthy();
    expect(screen.getByText('2 invalid lines')).toBeTruthy();
    expect(screen.getByRole('button', { name: /tool.executed/ })).toBeTruthy();
  });

  it('applies filters, preserves them when using a facet or reconnecting, and clears back to recent history', () => {
    const transport = createTransport();
    getWSClient.mockReturnValue(transport.client);
    const { rerender, unmount } = render(<ChronicleDashboard />);
    const search = screen.getByPlaceholderText('Search event evidence');
    fireEvent.change(search, { target: { value: 'writeFile' } });
    fireEvent.change(screen.getByPlaceholderText('File or directory'), {
      target: { value: 'src/index.ts' },
    });
    expect(transport.lastQuery()).not.toHaveProperty('text');
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(transport.lastQuery()).toMatchObject({ text: 'writeFile', path: 'src/index.ts' });
    transport.reply({
      type: 'chronicle.facets_result',
      payload: {
        values: { providerId: [{ value: 'local-fixture', count: 2 }] },
        diagnostics: { sourceFiles: 1, invalidLines: 0 },
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'local-fixture 2' }));
    const filtered = transport.lastQuery();
    expect(filtered).toMatchObject({
      text: 'writeFile',
      path: 'src/index.ts',
      providerId: 'local-fixture',
    });

    const reconnected = createTransport(['chronicle.query']);
    getWSClient.mockReturnValue(reconnected.client);
    rerender(<ChronicleDashboard />);
    expect(transport.listeners.size).toBe(0);
    expect(reconnected.lastQuery()).toEqual(filtered);
    expect(reconnected.client.send).toHaveBeenCalledWith({
      type: 'chronicle.facet',
      payload: { field: 'providerId', query: filtered, limit: 12 },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(reconnected.lastQuery()).toEqual({
      limit: 300,
      order: 'desc',
      from: expect.any(String),
    });
    expect((search as HTMLInputElement).value).toBe('');
    unmount();
    expect(reconnected.listeners.size).toBe(0);
  });

  it('shows a dashboard error, ignores Session Story replies, and refreshes the current query', () => {
    const transport = createTransport();
    getWSClient.mockReturnValue(transport.client);
    render(<ChronicleDashboard />);
    const query = transport.lastQuery();
    transport.reply(
      queryResult([event('foreign', 'story.only', 'success')], {
        requestId: 'session-story:fixture',
      }),
    );
    transport.reply({
      type: 'chronicle.error',
      payload: { requestId: 'session-story:fixture', message: 'Story unavailable' },
    });
    expect(screen.getByText('Reading journal')).toBeTruthy();
    expect(screen.queryByText('story.only')).toBeNull();
    expect(screen.queryByText('Story unavailable')).toBeNull();
    transport.reply({ type: 'chronicle.error', payload: { message: 'Journal unavailable' } });
    expect(screen.getByText('Journal unavailable')).toBeTruthy();
    fireEvent.click(screen.getByTitle('Refresh evidence'));
    expect(transport.lastQuery()).toEqual(query);
    transport.reply(queryResult([]));
    expect(screen.queryByText('Journal unavailable')).toBeNull();
    expect(screen.getByText('No coding evidence matches these filters.')).toBeTruthy();
  });

  it('displays provider reliability and drills into a tracked task', () => {
    const transport = createTransport();
    getWSClient.mockReturnValue(transport.client);
    render(<ChronicleDashboard />);
    const refreshed = { ingestedEvents: 5, ingestedBytes: 120, sourceFiles: 1, invalidLines: 0 };
    transport.reply({
      type: 'chronicle.metrics_result',
      payload: {
        view: 'providers',
        refreshed,
        data: [
          {
            day: '2026-12-01',
            providerId: 'fixture-provider',
            modelId: 'fixture-model',
            attempts: 5,
            completed: 4,
            failed: 1,
            retries: 1,
            fallbacks: 0,
            inputTokens: 120,
            outputTokens: 30,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            avgDurationMs: 180,
            maxDurationMs: 400,
          },
        ],
      },
    });
    transport.reply({
      type: 'chronicle.metrics_result',
      payload: {
        view: 'tasks',
        refreshed,
        data: [
          {
            taskId: 'task-fixture',
            runId: 'run-fixture',
            boardId: 'board-fixture',
            sessionId: 'session-fixture',
            agentId: 'agent-fixture',
            status: 'failed',
            startedAt: '2026-12-01T10:00:00Z',
            endedAt: '2026-12-01T10:00:01Z',
            durationMs: 1_000,
            retries: 1,
            verificationFailures: 1,
            filesTouched: 2,
          },
        ],
      },
    });
    expect(screen.getByText('fixture-provider/fixture-model')).toBeTruthy();
    expect(screen.getByText('80%')).toBeTruthy();
    const task = screen.getByRole('button', { name: /task-fixture/ });
    expect(task.title).toContain('2 files · 1 retries · 1 verify-fails');
    fireEvent.click(task);
    expect(transport.lastQuery()).toEqual({ limit: 300, order: 'desc', taskId: 'task-fixture' });
  });

  it('filters failures and shows the selected event lineage, then restores focus on Escape', () => {
    const transport = createTransport();
    getWSClient.mockReturnValue(transport.client);
    render(<ChronicleDashboard />);
    const failed = event('failed-event', 'tool.failed', 'failure');
    const related = event('source-event', 'file.changed', 'success');
    transport.reply(queryResult([failed, related]));
    fireEvent.click(screen.getByRole('button', { name: /Failures/ }));
    expect(screen.queryByRole('button', { name: /file.changed/ })).toBeNull();
    const row = screen.getByRole('button', { name: /tool.failed/ });
    row.focus();
    fireEvent.click(row);
    expect(transport.client.send).toHaveBeenCalledWith({
      type: 'chronicle.graph',
      payload: { seed: { eventId: 'failed-event' }, hops: 2, maxNodes: 250 },
    });
    transport.reply({
      type: 'chronicle.graph_result',
      payload: {
        nodes: [failed, related],
        edges: [
          {
            from: 'failed-event',
            to: 'source-event',
            kind: 'related-to',
            confidence: 'correlated',
          },
        ],
        truncated: true,
      },
    });
    const details = within(screen.getByRole('complementary'));
    expect(details.getByText('0123456789abcdef')).toBeTruthy();
    expect(details.getByText('tool.failed → file.changed')).toBeTruthy();
    expect(details.getByText('Lineage truncated at safety limit.')).toBeTruthy();
    details.getByRole('button', { name: 'Close' }).focus();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.queryByRole('heading', { name: 'Evidence & lineage' })).toBeNull();
    expect(document.activeElement).toBe(row);
  });

  it('explains unavailable protocol support before sending a query', () => {
    const transport = createTransport([]);
    getWSClient.mockReturnValue(transport.client);
    render(<ChronicleDashboard />);
    expect(
      screen.getByText('Restart the backend once to activate Chronicle protocol support.'),
    ).toBeTruthy();
    expect(transport.client.send).not.toHaveBeenCalled();
  });
});
