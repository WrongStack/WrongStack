import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearClientAcpRuntimeCache,
  peekClientAcpRuntimeSummary,
  prefetchAcpRuntimes,
  requestAcpRuntime,
} from '@/lib/acp-runtime';

type Handler = (msg: { type: string; payload: Record<string, unknown> }) => void;

const listeners = new Map<string, Set<Handler>>();
const sent: Array<{ type: string; payload: Record<string, unknown> }> = [];

vi.mock('@/lib/ws-client', () => ({
  getWSClient: () => ({
    status: { state: 'open' },
    on: (type: string, fn: Handler) => {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
      return () => set?.delete(fn);
    },
    send: (msg: { type: string; payload: Record<string, unknown> }) => {
      sent.push(msg);
      return true;
    },
  }),
}));

function emit(type: string, payload: Record<string, unknown>) {
  for (const fn of [...(listeners.get(type) ?? [])]) {
    fn({ type, payload });
  }
}

describe('client ACP runtime cache & prefetch', () => {
  beforeEach(() => {
    clearClientAcpRuntimeCache();
    listeners.clear();
    sent.length = 0;
  });

  it('deduplicates in-flight requests and serves subsequent reads from cache until bypassed', async () => {
    const p1 = requestAcpRuntime('claude-code', {}, true);
    const p2 = requestAcpRuntime('claude-code', {}, true);
    expect(sent).toHaveLength(1);
    const reqId = sent[0]!.payload['requestId'];

    emit('acp.config_options', {
      ok: true,
      requestId: reqId,
      options: [
        { id: 'model', name: 'Model', type: 'select', currentValue: 'sonnet', options: [] },
      ],
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.options).toHaveLength(1);
    expect(r2.options).toHaveLength(1);

    // Subsequent call hits cache with zero WS frames.
    const r3 = await requestAcpRuntime('claude-code', {}, true);
    expect(r3.options).toHaveLength(1);
    expect(sent).toHaveLength(1);

    // bypassCache sends a fresh frame with bypassCache: true.
    const p4 = requestAcpRuntime('claude-code', {}, true, true);
    expect(sent).toHaveLength(2);
    expect(sent[1]!.payload['bypassCache']).toBe(true);
    emit('acp.config_options', {
      ok: true,
      requestId: sent[1]!.payload['requestId'],
      options: [],
    });
    const r4 = await p4;
    expect(r4.options).toEqual([]);
  });

  it('prefetches unique ACP agents with cacheOnly: true (stripping acp/ prefix)', async () => {
    prefetchAcpRuntimes([
      'acp/claude-code',
      'claude-code',
      'codex-cli',
      'gemini-cli',
      'kiro',
      'cursor',
      'cline',
    ]);
    expect(sent).toHaveLength(6);
    expect(sent.every((m) => m.payload['cacheOnly'] === true)).toBe(true);
    expect(sent.map((m) => m.payload['agentId'])).toEqual([
      'claude-code',
      'codex-cli',
      'gemini-cli',
      'kiro',
      'cursor',
      'cline',
    ]);

    // Resolve claude-code prefetch and verify subsequent requestAcpRuntime is 0ms cache hit.
    emit('acp.config_options', {
      ok: true,
      requestId: sent[0]!.payload['requestId'],
      options: [{ id: 'model', name: 'Model', type: 'select', currentValue: 'opus', options: [] }],
    });
    const cached = await requestAcpRuntime('claude-code', {}, true);
    expect(cached.options[0]?.currentValue).toBe('opus');
    expect(sent).toHaveLength(6);
    expect(peekClientAcpRuntimeSummary('acp/claude-code')).toBe('opus');
    expect(peekClientAcpRuntimeSummary('uncached-agent')).toBeUndefined();
  });
});
