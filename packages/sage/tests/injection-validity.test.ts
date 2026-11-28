import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import { expect, it } from 'vitest';
import { createSageTurnMiddleware } from '../src/middleware/turn-memory.js';
import { checkInjectionValidity } from '../src/retrieval/validity-checks.js';
import type { Sage } from '../src/types.js';

it('checks current sources before turn injection, emits the reviewed revision, and rechecks edits', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sage-inject-validity-'));
  const memory: Sage = {
    id: 'm',
    revision: 2,
    text: 'Lifecycle tests use retry quota three.',
    kind: 'fact',
    scope: 'project',
    status: 'active',
    importance: 1,
    confidence: 1,
    freshness: 1,
    tags: ['lifecycle'],
    anchors: [],
    sources: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    validity: {
      statement: 'Only for the default lifecycle policy.',
      checks: [{ type: 'source_contains', path: 'retry.ts', text: 'quota = 3' }],
    },
  };
  try {
    await writeFile(join(root, 'retry.ts'), 'export const quota = 3;');
    const events = new EventBus();
    const traces: unknown[] = [];
    events.on('memory.injector_run', (event) => traces.push(event));
    const middleware = createSageTurnMiddleware({
      memory: { searchSage: async () => [memory] },
      events,
      projectRoot: root,
      getSessionId: () => 'leader',
    });
    const request = {
      model: 'test',
      messages: [{ role: 'user', content: 'Change lifecycle tests retry quota' }],
      system: [],
    };
    const result = await middleware.handler(request as never, async (next) => next);
    expect(result.system?.[0]?.text).toContain('satisfied');
    expect(traces[0]).toMatchObject({
      sessionId: 'leader',
      trigger: 'turn_context',
      injected: [
        {
          id: 'm',
          revision: 2,
          validityReview: { observedRevision: 2, checks: [{ status: 'satisfied' }] },
        },
      ],
    });
    await writeFile(join(root, 'retry.ts'), 'export const quota = 5;');
    expect((await checkInjectionValidity([memory], root)).get('m')?.checks[0]?.status).toBe(
      'not_satisfied',
    );
    expect((await checkInjectionValidity([memory])).get('m')?.checks[0]?.status).toBe('unknown');
    expect(memory.revision).toBe(2);

    const { refreshMemoryEvidence } = await import('../src/middleware/evidence-refresh.js');
    const staleTurnResult = await middleware.handler(
      {
        model: 'test',
        messages: [{ role: 'user', content: 'Change lifecycle tests retry quota' }],
        system: [],
      } as never,
      async (next) => next,
    );
    expect(staleTurnResult.system).toEqual([]);

    const refreshed = await refreshMemoryEvidence(
      '- [fact:project id=m rev=2] Lifecycle tests use retry quota three.',
      async (id) => (id === 'm' ? memory : null),
      'leader',
      root,
    );
    expect(refreshed).toBe('');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('keeps the injection deadline bounded while an explicit review waits out a stalled process', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sage-inject-deadline-'));
  const memory: Sage = {
    id: 'm',
    revision: 1,
    text: 'Lifecycle gate is enabled.',
    kind: 'fact',
    scope: 'project',
    status: 'active',
    importance: 1,
    confidence: 1,
    freshness: 1,
    tags: ['lifecycle'],
    anchors: [],
    sources: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    validity: {
      statement: 'Only while the gate is enabled.',
      checks: [{ type: 'source_contains', path: 'gate.ts', text: 'enabled = true' }],
    },
  };
  try {
    await writeFile(join(root, 'gate.ts'), 'enabled = true');
    expect((await checkInjectionValidity([memory], root)).get('m')?.checks[0]?.status).toBe(
      'satisfied',
    );
    // A turn must never wait on source I/O: the injection default keeps the 250ms
    // deadline, which expires (reporting `unknown`) whenever the only JS thread
    // stalls past it. An explicit review passes its own deadline and stays truthful.
    let pending = 2;
    const track = <T>(promise: Promise<T>) =>
      promise.then((value) => {
        pending--;
        return value;
      });
    const bounded = track(checkInjectionValidity([memory], root));
    const review = track(
      checkInjectionValidity([memory], root, { deadlineMs: Number.POSITIVE_INFINITY }),
    );
    for (let slice = 0; pending > 0 && slice < 40; slice++) {
      await new Promise((resolve) => setImmediate(resolve));
      const end = performance.now() + (slice === 0 ? 320 : 60);
      while (performance.now() < end) {
        /* stall the only JS thread while the source read is in flight */
      }
    }
    expect((await bounded).get('m')?.checks[0]?.status).toBe('unknown');
    expect((await review).get('m')?.checks[0]?.status).toBe('satisfied');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
