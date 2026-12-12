import { describe, expect, it } from 'vitest';
import { createRequirementIntakeMcpToolHost } from '../src/adapter.js';

describe('requirement_intake_submit queue cancellation and mutual exclusion (F3163)', () => {
  it('cancels a queued submission immediately on AbortSignal while keeping later queued calls serialized behind the active one', async () => {
    let releaseFirst!: () => void;
    let inFlight = 0;
    let maxConcurrency = 0;
    const started: string[] = [];

    const service = {
      async createIntake(input: { originalRequest: string }) {
        inFlight += 1;
        maxConcurrency = Math.max(maxConcurrency, inFlight);
        started.push(input.originalRequest);
        if (input.originalRequest === 'first') {
          await new Promise<void>((resolve) => {
            releaseFirst = resolve;
          });
        }
        inFlight -= 1;
        return {
          record: {
            id: `int_${started.length}`,
            projectId: 'proj_alpha',
            originalRequest: input.originalRequest,
            status: 'draft',
            version: 1,
            questions: [],
            answers: [],
          },
          created: true,
          idempotent: false,
        };
      },
      async submitIntake(id: string) {
        return {
          record: {
            id,
            projectId: 'proj_alpha',
            status: 'submitted',
            version: 2,
            questions: [],
            answers: [],
          },
          idempotent: false,
        };
      },
    };

    const host = createRequirementIntakeMcpToolHost('/tmp/proj', {
      writable: true,
      dependencies: {
        service: service as never,
        resolveProjectId: async () => 'proj_alpha',
      },
    });

    const first = host.callTool('requirement_intake_submit', { request: 'first' });
    for (let i = 0; i < 10 && !releaseFirst; i++) await Promise.resolve();

    const ctrl2 = new AbortController();
    const second = host.callTool(
      'requirement_intake_submit',
      { request: 'second' },
      { signal: ctrl2.signal },
    );
    for (let i = 0; i < 10; i++) await Promise.resolve();

    const third = host.callTool('requirement_intake_submit', { request: 'third' });
    for (let i = 0; i < 10; i++) await Promise.resolve();

    ctrl2.abort(new Error('cancelled while queued'));

    const secondOutcome = await Promise.race([
      second.then((res) => ({ settled: true as const, res })),
      new Promise<{ settled: false }>((resolve) =>
        setTimeout(() => resolve({ settled: false }), 60),
      ),
    ]);

    expect(secondOutcome.settled).toBe(true);
    if (secondOutcome.settled) {
      expect(secondOutcome.res.isError).toBe(true);
    }
    expect(started).toEqual(['first']);

    releaseFirst();
    await first;
    const thirdRes = await third;
    expect(thirdRes.isError).toBe(false);
    expect(maxConcurrency).toBe(1);
    expect(started).toEqual(['first', 'third']);
  });
});
