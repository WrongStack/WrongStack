import { EventBus } from '@wrongstack/contracts/kernel';
import { createDefaultPipelines } from '@wrongstack/core/agent';
import { expect, it, vi } from 'vitest';
import { setupSage } from '../src/host-wiring.js';
import { SAGE_RETRIEVAL_CAPABILITY } from '../src/memory-port.js';
import { readToolMemoryEvidence } from '../src/middleware/tool-call-memory-trace.js';

const row = {
  id: 'memory_lifecycle',
  revision: 1,
  kind: 'convention',
  status: 'active',
  scope: 'project',
  text: 'Always run lifecycle tests.',
  importance: 0.99,
  confidence: 0.98,
  freshness: 1,
  tags: [],
  anchors: [{ type: 'file', path: 'src/lifecycle.ts' }],
  sources: [],
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function host(turnContext: boolean) {
  const pipelines = createDefaultPipelines();
  const events = new EventBus();
  const retrieval = {
    searchSage: vi.fn(async () => [row]),
    retrieveForPath: async () => [row],
    findRelatedSage: async () => [],
    recordInjection: vi.fn(async () => {}),
    recordUse: vi.fn(async () => {}),
  };
  const debug = vi.fn();
  const dispose = setupSage({
    pipelines,
    events,
    getSessionId: () => 's1',
    config: {
      features: { memory: true },
      Sage: { inject: { turnContext }, hygiene: { autoAfterSession: false } },
    } as never,
    logger: { debug } as never,
    memoryStore: {
      getCapability: (cap: unknown) => (cap === SAGE_RETRIEVAL_CAPABILITY ? retrieval : undefined),
    } as never,
  });
  const request = (content: string) =>
    pipelines.request.run({ model: 'test', messages: [{ role: 'user', content }] } as never);
  const response = () =>
    pipelines.response.run({
      model: 'test',
      stopReason: 'end_turn',
      content: [{ type: 'text', text: row.text }],
    } as never);
  return { pipelines, events, request, response, dispose, debug, ...retrieval };
}

it('credits a terminal reply without a next request and never rearms a retained memory', async () => {
  const h = host(true);
  try {
    await h.request(row.text);
    expect(h.recordInjection).toHaveBeenCalledWith([row.id], 'turn_context', 's1');
    await h.response();
    expect(h.recordUse).toHaveBeenCalledWith([row.id], 'assistant_reference', 's1');
    await h.request(row.text);
    await h.response();
    expect(h.recordInjection).toHaveBeenCalledTimes(1);
    expect(h.recordUse).toHaveBeenCalledTimes(1);
  } finally {
    await h.dispose();
  }
});

it('counts only staged tool evidence that reaches the request and retries failed telemetry', async () => {
  const h = host(false);
  try {
    const ctx = {
      session: { id: 's1' },
      projectRoot: process.cwd(),
      cwd: process.cwd(),
      signal: new AbortController().signal,
    };
    await h.pipelines.toolCall.run({
      ctx,
      toolUse: { type: 'tool_use', id: 't', name: 'read', input: { path: 'src/lifecycle.ts' } },
      result: { type: 'tool_result', tool_use_id: 't', content: 'source' },
    } as never);
    const text = readToolMemoryEvidence(ctx as never);
    expect(text).toContain(row.text);
    await h.request('No evidence yet');
    await h.response();
    expect(h.recordInjection).not.toHaveBeenCalled();
    expect(h.recordUse).not.toHaveBeenCalled();
    h.recordInjection.mockRejectedValueOnce(new Error('offline'));
    await h.request(text);
    await h.request(text);
    await h.request(text);
    expect(h.debug).toHaveBeenCalledWith(expect.stringContaining('injection counter failed'));
    expect(h.recordInjection).toHaveBeenCalledTimes(2);
    expect(h.recordInjection).toHaveBeenLastCalledWith([row.id], expect.any(String), 's1');
    await h.response();
    expect(h.recordUse).toHaveBeenCalledTimes(1);
  } finally {
    await h.dispose();
  }
});

it('reports real turn scores and rejection counts even when nothing is rendered', async () => {
  const h = host(true);
  try {
    const trace = vi.fn();
    h.events.on('memory.injector_run', trace);
    await h.request(row.text);
    expect(trace.mock.calls[0]?.[0].injected[0].score).toBeGreaterThan(0);
    await h.request('unrelated oranges');
    expect(trace.mock.calls[1]?.[0]).toMatchObject({
      outcome: 'empty',
      rejected: { belowScore: 1 },
    });
  } finally {
    await h.dispose();
  }
});
