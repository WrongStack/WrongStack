/**
 * The goal and the constraints of a request have to reach the worker of every
 * task and its reviewer, also when the planner left them out of the task text.
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import type { Specification } from '@wrongstack/contracts/types';
import { DefaultTaskStore, TaskTracker } from '@wrongstack/core/tasking';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SddInterviewDriver } from '../src/sdd-interview-driver.js';
import { SddParallelRun } from '../src/sdd-parallel-run.js';
import { SpecStore } from '../src/spec-store.js';
import { TaskGraphStore } from '../src/task-graph-store.js';
import { makeAcceptanceCriteriaVerifier } from '../src/verify-task.js';
import { describeWorkContext } from '../src/work-context.js';

let dir = '';
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sdd-context-'));
});
afterEach(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 5 }));

const REQUEST =
  'Export rows as CSV.\n\nAlready collected (requirement reqi_7):\n- Constraint: no new dependency';

/** What the wizard stores for this request, read back from disk. */
async function storedSpec(): Promise<Specification | null> {
  const specStore = new SpecStore({ baseDir: path.join(dir, 'specs') });
  const driver = new SddInterviewDriver({
    specStore,
    graphStore: new TaskGraphStore({ baseDir: path.join(dir, 'graphs') }),
  });
  driver.start('CSV export', REQUEST);
  const spec = {
    title: 'CSV export',
    overview: 'Finance needs the rows every month.',
    sections: [],
    requirements: [
      {
        id: 'REQ-1',
        type: 'functional',
        priority: 'high',
        description: 'w',
        acceptanceCriteria: [],
      },
    ],
  };
  await driver.ingestAgentOutput(`\`\`\`json\n${JSON.stringify(spec)}\n\`\`\``);
  const [entry] = await specStore.list();
  return specStore.load(entry?.id ?? '');
}

async function run(context: string | undefined, judge: string) {
  const tracker = new TaskTracker({ store: new DefaultTaskStore() });
  const graph = await tracker.createGraph('spec', 'CSV export');
  const node = tracker.addNode({
    title: 'Add the reader',
    description: 'Do it\n\n**Acceptance Criteria:**\n- reader exists',
    type: 'feature',
    priority: 'high',
    status: 'pending',
  });
  const seen = { worker: '', judge: '' };
  await new SddParallelRun({
    tracker,
    graph,
    agent: { ctx: {} } as never,
    projectRoot: dir,
    sessionId: 'tab-1',
    maxRetries: 0,
    maxFailedRetrySweeps: 0,
    context,
    subagentFactory: (async () => ({
      agent: {
        run: async (input: unknown) => {
          seen.worker = typeof input === 'string' ? input : JSON.stringify(input);
          return { status: 'done', finalText: 'done', iterations: 1 };
        },
      },
      events: new EventBus(),
    })) as never,
    verifyTask: makeAcceptanceCriteriaVerifier({
      run: async (prompt) => {
        seen.judge = prompt;
        return judge;
      },
    }),
  }).run();
  return { ...seen, node: tracker.getNode(node.id) };
}

describe('context of the whole work', () => {
  it('leads from the request to the worker and the reviewer', async () => {
    const context = describeWorkContext(await storedSpec());
    const { worker, judge, node } = await run(context, 'VERDICT: PASS');
    for (const text of [worker, judge])
      for (const fact of ['no new dependency', 'reqi_7', 'Finance needs the rows'])
        expect(text).toContain(fact);
    expect(node?.status).toBe('completed');
  });

  it('is left out when there is no specification', async () => {
    expect(describeWorkContext(null)).toBeUndefined();
    const { worker, judge } = await run(undefined, 'VERDICT: PASS');
    expect(worker + judge).not.toContain('CONTEXT');
  });

  it('says how much it left out of a long request', () => {
    const spec = { title: 'T', overview: 'o', metadata: { request: 'x'.repeat(2_600) } };
    expect(describeWorkContext(spec as never)).toContain('(cut: 100 more characters)');
  });

  it('asks a person about a constraint the reviewer reports as broken', async () => {
    const broken = 'BROKEN CONSTRAINT: no new dependency, but papaparse was added';
    const reported = await run('Constraint: no new dependency', `${broken}\nVERDICT: PASS`);
    expect(reported.node?.status).toBe('review');
    expect(String(reported.node?.metadata?.['reviewReason'])).toContain('papaparse was added');
    // The repeated format, or "none", reports nothing.
    // Nor does a reviewer that repeats a line of the context.
    for (const said of [
      'BROKEN CONSTRAINT: <the constraint, and what breaks it>',
      'BROKEN CONSTRAINT: none',
      '- Constraint: no new dependency — kept',
      'CONSTRAINT: no new dependency (satisfied)',
    ])
      expect((await run('Constraint: x', `${said}\nVERDICT: PASS`)).node?.status).toBe('completed');
  });
});
