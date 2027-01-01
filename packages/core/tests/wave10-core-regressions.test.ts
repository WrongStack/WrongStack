import { describe, expect, it } from 'vitest';
import { canonicalize, stableStringify } from '../src/core/agent-loop-detector.js';
import { buildFleetPulseBlock } from '../src/core/fleet-pulse.js';
import { instructionSection } from '../src/core/system-prompt-blocks.js';
import { BrainCircuitBreaker } from '../src/execution/brain-circuit.js';
import { compactionSummaryKey } from '../src/execution/compaction-summary-cache.js';
import { ModelRouter } from '../src/models/model-router.js';
import { DefaultHealthRegistry } from '../src/observability/health.js';
import { InMemoryMetricsSink } from '../src/observability/metrics.js';

describe('Wave 10 core regressions (F1125-F1129, F1131-F1133)', () => {
  it('F1125 & F1126: canonicalize/stableStringify and compactionSummaryKey preserve own __proto__', () => {
    const s1 = stableStringify(JSON.parse('{"__proto__":{"a":1},"x":1}'));
    const s2 = stableStringify(JSON.parse('{"__proto__":{"a":2},"x":1}'));
    expect(s1).not.toBe(s2);
    const c = canonicalize(JSON.parse('{"__proto__":{"p":1}}')) as Record<string, unknown>;
    expect(Object.hasOwn(c, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(c)).toBe(Object.prototype);

    const mk = (json: string) =>
      [
        {
          role: 'assistant',
          content: [{ type: 'tool_use', id: '1', name: 't', input: JSON.parse(json) }],
        },
      ] as never;
    expect(compactionSummaryKey('m', 'p', mk('{"__proto__":{"a":1}}'))).not.toBe(
      compactionSummaryKey('m', 'p', mk('{"__proto__":{"a":2}}')),
    );
  });

  it('F1127 & F1128: ModelRouter and instructionSection guard Object.prototype lookups', () => {
    const router = new ModelRouter({
      matrix: { '*': { provider: 'openai', model: 'gpt-5' } },
      config: {
        provider: 'openai',
        model: 'gpt-4o',
        providers: { openai: { type: 'openai', apiKey: 'k', models: ['gpt-4o'] } },
      },
    } as never);
    const pick = router.pickForTask('toString', 'hello');
    expect(pick.fromMatrix).toBe(true);
    expect(pick.model).toBe('gpt-5');

    expect(instructionSection({ sections: { s: 'Hello {{ toString }}' } } as never, 's', {})).toBe(
      'Hello {{ toString }}',
    );
  });

  it('F1129: InMemoryMetricsSink ignores NaN histogram values and preserves __proto__ labels', () => {
    const sink = new InMemoryMetricsSink();
    sink.histogram('lat', Number.NaN);
    sink.histogram('lat', 10);
    sink.histogram('lat', 20);
    sink.counter('req', 1, JSON.parse('{"__proto__":"v","a":"1"}'));
    const snap = sink.snapshot();
    expect(snap.series.find((s) => s.name === 'lat')?.values.min).toBe(10);
    expect(
      Object.hasOwn(snap.series.find((s) => s.name === 'req')?.labels ?? {}, '__proto__'),
    ).toBe(true);
  });

  it('F1131, F1132, F1133: BrainCircuitBreaker NaN cooldown, fleet-pulse maxChars=0, health 0.5ms timeout', async () => {
    let t = 0;
    const cb = new BrainCircuitBreaker({
      failureThreshold: 2,
      cooldownMs: Number.NaN,
      now: () => t,
    });
    cb.recordFailure();
    cb.recordFailure();
    t = 1e9;
    expect(cb.state()).toBe('half_open');

    const block = buildFleetPulseBlock(
      [{ agentId: 'p1', name: 'worker', online: true, status: 'running', toolCalls: 0 } as never],
      { selfId: 'me', maxChars: 0 },
    );
    expect(block).toBeNull();

    const reg = new DefaultHealthRegistry({ timeoutMs: 0.5 });
    reg.register({
      name: 'ok',
      check: () => new Promise((r) => setTimeout(() => r({ status: 'healthy' }), 5)),
    });
    expect((await reg.run()).status).toBe('healthy');
  });
});
