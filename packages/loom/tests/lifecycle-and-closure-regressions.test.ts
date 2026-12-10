import { getEventListeners } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ChildAgentRunner } from '../src/agent/child-runner.js';
import { exportBundle } from '../src/library/bundle.js';
import { LoomLibrary } from '../src/library/library.js';
import { reviewPipeline } from '../src/library/trust.js';
import { LoomScheduler } from '../src/triggers/scheduler.js';

const childFixture = fileURLToPath(new URL('./fixtures/fake-wstack.mjs', import.meta.url));

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('loom lifecycle & library closure regressions', () => {
  it('F30: ChildAgentRunner settles when the child exits before async onSpawn resolves', async () => {
    const workDir = mkdtempSync(join(tmpdir(), 'ws-loom-f30-'));
    try {
      const runner = new ChildAgentRunner(
        { command: process.execPath, prefix: [childFixture] },
        { ...process.env, FAKE_WSTACK_MODE: 'ok' },
      );
      const ac = new AbortController();
      const res = await runner.run({
        runId: 'run-f30',
        node: 'fast-exit',
        attempt: 1,
        cwd: workDir,
        prompt: 'hi',
        systemAppend: '',
        tools: [],
        allow: [],
        files: {
          output: join(workDir, 'fast-exit.jsonl'),
          system: join(workDir, 'fast-exit.system.md'),
          schema: join(workDir, 'fast-exit.schema.json'),
        },
        signal: ac.signal,
        onSpawn: async (pid: number) => {
          const deadline = Date.now() + 3000;
          while (isAlive(pid) && Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 10));
          }
          await new Promise((r) => setTimeout(r, 40));
        },
      } as never);
      expect(res.status).toBe('done');
      expect(getEventListeners(ac.signal, 'abort')).toHaveLength(0);
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });

  it('F3080: ChildAgentRunner forwards each output line once when onSession is slow', async () => {
    const workDir = mkdtempSync(join(tmpdir(), 'ws-loom-f3080-'));
    const gate1 = join(workDir, 'gate1');
    const gate2 = join(workDir, 'gate2');
    try {
      const runner = new ChildAgentRunner(
        { command: process.execPath, prefix: [childFixture] },
        {
          ...process.env,
          FAKE_WSTACK_MODE: 'gated',
          FAKE_WSTACK_GATE1: gate1,
          FAKE_WSTACK_GATE2: gate2,
        },
      );
      const texts: string[] = [];
      let lateForwarded: () => void = () => {};
      const late = new Promise<void>((r) => {
        lateForwarded = r;
      });
      const res = await runner.run({
        runId: 'run-f3080',
        node: 'slow-session',
        attempt: 1,
        cwd: workDir,
        prompt: 'hi',
        systemAppend: '',
        tools: [],
        allowSubagents: false,
        files: {
          output: join(workDir, 'slow-session.jsonl'),
          system: join(workDir, 'slow-session.system.md'),
          schema: join(workDir, 'slow-session.schema.json'),
        },
        signal: new AbortController().signal,
        // The session journal append outlives a poll tick: the late line is
        // written while it is pending, and it returns only after a later poll
        // pass has already forwarded that line.
        onSession: async () => {
          writeFileSync(gate1, '');
          await late;
          setTimeout(() => writeFileSync(gate2, ''), 0);
        },
        onEvent: (event: Record<string, unknown>) => {
          const content = event['content'] as Array<{ text?: string }> | undefined;
          const text = String(event['type']) + (content?.[0]?.text ? `:${content[0].text}` : '');
          texts.push(text);
          if (text === 'assistant:late') lateForwarded();
        },
      } as never);
      expect(res.status).toBe('done');
      expect(texts).toEqual([
        'init',
        'assistant:early',
        'assistant:late',
        'assistant:working',
        'result',
      ]);
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });

  it('F31: LoomScheduler.serve keeps O(1) abort listeners and exits immediately on mid-tick abort', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ws-loom-f31-'));
    try {
      const ac = new AbortController();
      const scheduler = new LoomScheduler({
        engine: {} as never,
        library: { list: async () => [] } as never,
        runs: { list: async () => [] } as never,
        armed: { list: async () => [] } as never,
        projectRoot: root,
        stateRoot: join(root, 'state'),
        ownerId: 'test-f31',
        tickMs: 5,
      });
      let ticks = 0;
      const origTick = (scheduler as unknown as { tick: () => Promise<void> }).tick.bind(scheduler);
      (scheduler as unknown as { tick: () => Promise<void> }).tick = async () => {
        ticks++;
        await origTick();
        if (ticks >= 12) ac.abort();
      };
      await scheduler.serve(ac.signal);
      expect(ticks).toBeGreaterThanOrEqual(12);
      expect(getEventListeners(ac.signal, 'abort')).toHaveLength(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('F32: reviewPipeline and exportBundle include llm node system prompt references', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ws-loom-f32-'));
    try {
      const library = new LoomLibrary({
        projectRoot: join(root, 'project'),
        userRoot: join(root, 'user'),
        revisionsRoot: { user: join(root, 'rev-user'), project: join(root, 'rev-proj') },
      });
      await library.save('prompt', 'project', 'sys', 'Strict system prompt.');
      await library.save(
        'pipeline',
        'project',
        'p1',
        `loom: 1
id: p1
nodes:
  step:
    type: llm
    system: prompts/sys
    prompt: "hello"
`,
      );
      const item = await library.read('pipeline', 'project:p1');
      const review = await reviewPipeline(library, item);
      const bundle = await exportBundle(library, 'project:p1');
      expect(review.items.some((i) => i.kind === 'prompt' && i.ref.id === 'sys')).toBe(true);
      expect(bundle.items.some((i) => i.kind === 'prompt' && i.id === 'sys')).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
