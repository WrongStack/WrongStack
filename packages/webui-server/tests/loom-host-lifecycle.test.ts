import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loomHostFor } from '../src/server/loom-host.js';

let root: string;
let savedHome: string | undefined;
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'loom-host-life-'));
  savedHome = process.env['WRONGSTACK_HOME'];
  process.env['WRONGSTACK_HOME'] = path.join(root, 'home');
});
afterEach(() => {
  if (savedHome === undefined) delete process.env['WRONGSTACK_HOME'];
  else process.env['WRONGSTACK_HOME'] = savedHome;
  rmSync(root, { recursive: true, force: true });
});

function writeRun(project: string, stateDir: string, runId: string, status: string, at: string) {
  const dir = path.join(stateDir, 'runs', runId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, 'run.json'),
    JSON.stringify({
      runId,
      pipelineId: 'p',
      pipelineRef: null,
      revision: '0',
      pipelineText: '',
      tier: 'user',
      projectRoot: project,
      inputs: {},
      trigger: { kind: 'manual' },
      status,
      createdAt: at,
      updatedAt: at,
    }),
  );
}

describe('LoomHost after a project switch (F3041)', () => {
  it('a tick already in flight does not broadcast the old project state', async () => {
    const projectA = path.join(root, 'a');
    const projectB = path.join(root, 'b');
    mkdirSync(projectA, { recursive: true });
    mkdirSync(projectB, { recursive: true });
    const pushed: { type: string; payload: unknown }[] = [];
    const broadcast = (m: { type: string; payload: unknown }) => {
      pushed.push(m);
    };
    const hostA = loomHostFor(projectA, broadcast as never);
    const tick = () => (hostA as unknown as { tick(): Promise<void> }).tick();
    const runId = 'lr_20261206120000_aaaaaa';
    writeRun(projectA, hostA.stateDir(), runId, 'running', '2026-12-06T12:00:01.000Z');
    await tick();
    writeRun(projectA, hostA.stateDir(), runId, 'failed', '2026-12-06T12:00:02.000Z');
    const inFlight = tick();
    expect(loomHostFor(projectB, broadcast as never)).not.toBe(hostA);
    await inFlight;
    expect(pushed.filter((m) => m.type === 'loom.state')).toHaveLength(0);
  });
});

/**
 * The journal is append-only through every loom verb (retry/skip/resume only
 * append; `repairTail` cuts back to a line boundary the tailer never passed).
 * These tests cover the defensive case anyway: a journal that shrinks or is
 * rewritten outside the verbs must not leave the tail stuck past its end.
 */
describe('LoomHost live tail when the journal shrinks', () => {
  const runId = 'lr_20261206120000_bbbbbb';
  const eventLine = (seq: number) =>
    `${JSON.stringify({ seq, at: '2026-12-06T12:00:00.000Z', type: 'run.retried', node: 'n', by: 't' })}\n`;

  function setup() {
    const project = path.join(root, 'proj');
    mkdirSync(project, { recursive: true });
    const pushed: { type: string; payload: unknown }[] = [];
    const host = loomHostFor(project, ((m: { type: string; payload: unknown }) => {
      pushed.push(m);
    }) as never);
    const tick = () => (host as unknown as { tick(): Promise<void> }).tick();
    const journal = path.join(host.stateDir(), 'runs', runId, 'events.jsonl');
    const seqs = () =>
      pushed
        .filter((m) => m.type === 'loom.run.event')
        .map((m) => (m.payload as { event: { seq: number } }).event.seq);
    const write = (status: string, at: string) =>
      writeRun(project, host.stateDir(), runId, status, at);
    return { host, tick, journal, seqs, write };
  }

  it('re-reads from the start when a live run journal is rewritten shorter', async () => {
    const { tick, journal, seqs, write } = setup();
    write('running', '2026-12-06T12:00:01.000Z');
    writeFileSync(journal, eventLine(1) + eventLine(2) + eventLine(3));
    await tick(); // primes: a run already in progress starts at its end
    expect(seqs()).toEqual([]);

    appendFileSync(journal, eventLine(4));
    await tick();
    expect(seqs()).toEqual([4]);

    // Rewritten outside the verbs, now shorter than the tail's offset.
    writeFileSync(journal, eventLine(10));
    await tick();
    expect(seqs()).toEqual([4, 10]);

    appendFileSync(journal, eventLine(11));
    await tick();
    expect(seqs()).toEqual([4, 10, 11]);
  });

  it('re-reads from the start when a settled journal shrank before the run reopened', async () => {
    const { tick, journal, seqs, write } = setup();
    write('running', '2026-12-06T12:00:01.000Z');
    writeFileSync(journal, eventLine(1) + eventLine(2) + eventLine(3));
    await tick();
    write('failed', '2026-12-06T12:00:02.000Z');
    await tick(); // settles: the journal end is remembered for a retry/resume
    expect(seqs()).toEqual([]);

    writeFileSync(journal, eventLine(20)); // shorter than the remembered end
    write('running', '2026-12-06T12:00:03.000Z'); // reopened
    await tick();
    expect(seqs()).toEqual([20]);
  });

  it('still continues from where a settled run ended when the journal only grew', async () => {
    const { tick, journal, seqs, write } = setup();
    write('running', '2026-12-06T12:00:01.000Z');
    writeFileSync(journal, eventLine(1) + eventLine(2) + eventLine(3));
    await tick();
    write('failed', '2026-12-06T12:00:02.000Z');
    await tick();

    appendFileSync(journal, eventLine(4)); // what retry does: one appended event
    write('running', '2026-12-06T12:00:03.000Z');
    await tick();
    expect(seqs()).toEqual([4]); // no replay of lines 1-3
  });
});
