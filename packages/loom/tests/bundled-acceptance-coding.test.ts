import { afterEach, describe, expect, it } from 'vitest';
import type { AgentRequest } from '../src/ports.js';
import { cleanupHarnesses, counter, harness, signal } from './bundled-harness.js';
import { done, exit } from './helpers.js';

/** Acceptance runs of the bundled coding templates on fake ports (see bundled-harness). */

afterEach(cleanupHarnesses);

const PASS = { verdict: 'pass', issues: [], summary: 'Looks right.' };

/** implement-review as a child: implement, then a passing review. */
function implementReview(request: AgentRequest) {
  if (request.node === 'implement') return done(`changed (${request.runId})`);
  if (request.node === 'review') return done('ok', PASS);
  return undefined;
}

describe('bug-hunt-round', () => {
  const BUG = {
    found: true,
    title: 'parseRow drops the last field',
    contract: 'docs/csv.md: every field is returned',
    location: 'src/csv.ts:42',
    trigger: 'a,b,c',
  };
  const inputs = { scope: 'src/csv', proofCommand: 'vitest run proof' };

  it('ends successfully, with nothing changed, when no provable bug is found', async () => {
    const h = harness(
      () => done('none', { found: false }),
      () => exit(0),
    );
    const out = await h.engine.start({ pipeline: { ref: 'bug-hunt-round' }, inputs }, signal());
    expect(out.status).toBe('success');
    expect(out.state.output).toMatchObject({ found: false });
    expect(h.agent.requests.map((r) => r.node)).toEqual(['discover']);
    expect(h.commands()).toEqual([]);
    const discover = h.agent.requests[0] as AgentRequest;
    expect(discover.tools).toContain('codebase-calls');
    expect(discover.systemAppend).toContain('Skill body of bug-hunter');
    expect(discover.outputSchema).toBeTruthy();
    h.expectRendered();
  });

  it('proves red, fixes, proves green, runs the checks; the fix loop carries the failure', async () => {
    const proofRuns = counter();
    let checkRuns = 0;
    const h = harness(
      (r) =>
        r.node === 'discover'
          ? done('found', BUG)
          : done(`${r.node} ${r.attempt} ${h.agent.requests.length}`),
      (r) => {
        if (r.command === 'vitest run proof') {
          // red, then green
          return proofRuns(r.command) === 1 ? exit(1, 'expected 3 fields, got 2') : exit(0);
        }
        checkRuns += 1;
        return checkRuns === 1 ? exit(1, 'lint: unused variable') : exit(0);
      },
    );
    const out = await h.engine.start(
      { pipeline: { ref: 'bug-hunt-round' }, inputs: { ...inputs, checks: 'bun run lint' } },
      signal(),
    );
    expect(out.status).toBe('success');
    expect(h.agent.requests.map((r) => r.node)).toEqual(['discover', 'reproduce', 'fix', 'fix']);
    expect(h.commands()).toEqual([
      'vitest run proof',
      'vitest run proof',
      'bun run lint',
      'vitest run proof',
      'bun run lint',
    ]);
    const [reproduce] = h.prompts('reproduce');
    expect(reproduce).toContain('tests/loom-proof.test.ts');
    expect(reproduce).toContain('parseRow drops the last field');
    const [first, second] = h.prompts('fix');
    expect(first).not.toContain('Feedback from the previous round');
    expect(second).toContain('The project checks failed');
    expect(second).toContain('lint: unused variable');
    expect(h.agent.byNode('reproduce')[0]?.tools).toContain('codebase-targeted-test');
    expect(out.state.output).toMatchObject({ found: true, proofFile: 'tests/loom-proof.test.ts' });
    h.expectRendered();
  });

  it('fails when the proof keeps passing on the unfixed code', async () => {
    let n = 0;
    const h = harness(
      (r) => (r.node === 'discover' ? done('found', BUG) : done(`proof ${++n}`)),
      () => exit(0, `passed ${++n}`),
    );
    const out = await h.engine.start({ pipeline: { ref: 'bug-hunt-round' }, inputs }, signal());
    expect(out.status).toBe('failure');
    expect(h.agent.byNode('fix')).toHaveLength(0);
    const reproduce = h.prompts('reproduce');
    expect(reproduce.length).toBeGreaterThanOrEqual(2);
    expect(reproduce[1]).toContain('passed on the unfixed code');
  });
});

describe('make-it-pass', () => {
  it('runs no model when the command already passes', async () => {
    const h = harness(
      () => done('x'),
      () => exit(0),
    );
    const out = await h.engine.start(
      { pipeline: { ref: 'make-it-pass' }, inputs: { command: 'bun run lint' } },
      signal(),
    );
    expect(out.status).toBe('success');
    expect(h.agent.requests).toHaveLength(0);
  });

  it('feeds the failing output to the fixer until the command passes', async () => {
    const runs = counter();
    const h = harness(
      (r) => done(`fixed ${r.attempt} ${h.agent.requests.length}`),
      (r) => {
        const n = runs(r.command);
        return n < 3 ? exit(1, `error TS2345 round ${n}`) : exit(0);
      },
    );
    const out = await h.engine.start(
      {
        pipeline: { ref: 'make-it-pass' },
        inputs: { command: 'bun run typecheck', rules: 'never edit tests' },
      },
      signal(),
    );
    expect(out.status).toBe('success');
    expect(h.commands()).toEqual(['bun run typecheck', 'bun run typecheck', 'bun run typecheck']);
    const fixes = h.prompts('fix');
    expect(fixes).toHaveLength(2);
    expect(fixes[0]).toContain('error TS2345');
    expect(fixes[0]).toContain('Rules for this run: never edit tests');
    h.expectRendered();
  });

  it('stops at the loop bound', async () => {
    let n = 0;
    const h = harness(
      () => done(`try ${++n}`),
      () => exit(1, `still failing ${++n}`),
    );
    const out = await h.engine.start(
      { pipeline: { ref: 'make-it-pass' }, inputs: { command: 'x', maxFix: 2 } },
      signal(),
    );
    expect(out.status).toBe('failure');
    expect(h.agent.byNode('fix').length).toBeLessThanOrEqual(3);
  });
});

describe('safe-refactor', () => {
  it('does not start on a red baseline', async () => {
    const h = harness(
      () => done('x'),
      () => exit(1, '3 tests failed'),
    );
    const out = await h.engine.start(
      {
        pipeline: { ref: 'safe-refactor' },
        inputs: { goal: 'split parser', checks: 'bun run test' },
      },
      signal(),
    );
    expect(out.status).toBe('failure');
    expect(h.agent.requests).toHaveLength(0);
    expect(h.notes[0]).toContain('3 tests failed');
  });

  it('runs implement-review with a behaviour-preserving task', async () => {
    const h = harness(
      (r) => implementReview(r) ?? done('x'),
      () => exit(0),
    );
    const out = await h.engine.start(
      {
        pipeline: { ref: 'safe-refactor' },
        inputs: { goal: 'split parser', checks: 'bun run test' },
      },
      signal(),
    );
    expect(out.status).toBe('success');
    expect(h.prompts('implement')[0]).toContain('Refactor: split parser');
    expect(h.prompts('implement')[0]).toContain('must not change');
    expect(h.commands()).toEqual(['bun run test', 'bun run test']);
    h.expectRendered();
  });
});

describe('test-gap', () => {
  it('ends without writing when nothing is missing', async () => {
    const h = harness(
      () => done('none', { gaps: [] }),
      () => exit(0),
    );
    const out = await h.engine.start(
      { pipeline: { ref: 'test-gap' }, inputs: { scope: 'src/a.ts', checks: 'bun run test' } },
      signal(),
    );
    expect(out.status).toBe('success');
    expect(h.agent.requests.map((r) => r.node)).toEqual(['find']);
  });

  it('hands the gaps to the test writer through implement-review', async () => {
    const gaps = [{ behaviour: 'rejects an empty header', where: 'src/a.ts parse()', cases: [''] }];
    const h = harness(
      (r) => (r.node === 'find' ? done('gaps', { gaps }) : (implementReview(r) ?? done('x'))),
      () => exit(0),
    );
    const out = await h.engine.start(
      { pipeline: { ref: 'test-gap' }, inputs: { scope: 'src/a.ts', checks: 'bun run test' } },
      signal(),
    );
    expect(out.status).toBe('success');
    const implement = h.agent.byNode('implement')[0] as AgentRequest;
    expect(implement.prompt).toContain('rejects an empty header');
    expect(implement.tools).toContain('codebase-targeted-test');
    expect(implement.systemAppend).toContain('test-writer step');
    h.expectRendered();
  });
});

describe('plan-and-build', () => {
  const plan = {
    summary: 'Two steps.',
    steps: [
      { title: 'Add the model', task: 'Create src/model.ts with a User type.' },
      { title: 'Use it', task: 'Use User in src/api.ts.' },
    ],
  };

  it('builds each approved step in order, then runs the checks once more', async () => {
    const h = harness(
      (r) => (r.node === 'plan' ? done('plan', plan) : (implementReview(r) ?? done('x'))),
      () => exit(0),
    );
    const first = await h.engine.start(
      { pipeline: { ref: 'plan-and-build' }, inputs: { goal: 'users', checks: 'bun run test' } },
      signal(),
    );
    expect(first.status).toBe('waiting');
    const [pending] = await h.engine.pendingApprovals();
    expect(pending?.request.options).toEqual(['build', 'stop']);
    expect(pending?.request.message).toContain('Add the model');
    const root = await h.engine.resolveApproval(first.runId, 'build', 'me');
    const out = await h.engine.drive(root, signal());
    expect(out.status).toBe('success');
    const steps = h.prompts('implement');
    expect(steps).toHaveLength(2);
    expect(steps[0]).toContain('Step 1 of a larger plan: Add the model');
    expect(steps[1]).toContain('Step 2 of a larger plan: Use it');
    expect(h.commands()).toEqual(['bun run test', 'bun run test', 'bun run test']);
    h.expectRendered();
  });

  it('builds nothing when the plan is stopped', async () => {
    const h = harness(
      () => done('plan', plan),
      () => exit(0),
    );
    const first = await h.engine.start(
      { pipeline: { ref: 'plan-and-build' }, inputs: { goal: 'users', checks: 'x' } },
      signal(),
    );
    const out = await h.engine.drive(
      await h.engine.resolveApproval(first.runId, 'stop', 'me'),
      signal(),
    );
    expect(out.status).toBe('failure');
    expect(h.agent.byNode('implement')).toHaveLength(0);
  });
});

describe('dependency-upgrade', () => {
  it('loops on a failed install, then passes checks and review', async () => {
    const runs = counter();
    const h = harness(
      (r) => (r.node === 'review' ? done('ok', PASS) : done(`upgraded ${h.agent.requests.length}`)),
      (r) =>
        r.command === 'bun install' && runs(r.command) === 1
          ? exit(1, 'peer conflict zod@4')
          : exit(0),
    );
    const out = await h.engine.start(
      {
        pipeline: { ref: 'dependency-upgrade' },
        inputs: { package: 'zod', checks: 'bun run test' },
      },
      signal(),
    );
    expect(out.status).toBe('success');
    const upgrades = h.prompts('upgrade');
    expect(upgrades).toHaveLength(2);
    expect(upgrades[0]).toContain('Upgrade zod to latest');
    expect(upgrades[1]).toContain('The install failed');
    expect(upgrades[1]).toContain('peer conflict zod@4');
    expect(h.commands()).toEqual(['bun install', 'bun install', 'bun run test']);
    h.expectRendered();
  });
});
