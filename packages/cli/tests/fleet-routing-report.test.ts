/**
 * /fleet routing — the repeatedly-considered report. Roles the dispatcher
 * weighed 3+ times and never chose are a shortlist for investigation (often
 * shared vocabulary with the winners); the report must name them with an
 * actionable, honestly-framed tuning hint.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { recordDispatch, recordDispatchOutcome } from '@wrongstack/agent-catalog';
import { afterEach, describe, expect, it } from 'vitest';
import { buildFleetCommand } from '../src/slash-commands/fleet.js';
import type { SlashCommandContext } from '../src/slash-commands/index.js';

const roots: string[] = [];

function newRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'ws-fleet-routing-'));
  roots.push(root);
  return root;
}

afterEach(() => {
  while (roots.length > 0) {
    const root = roots.pop();
    if (root) rmSync(root, { recursive: true, force: true });
  }
});

function fleetCtx(projectRoot: string): SlashCommandContext {
  return {
    projectRoot,
    renderer: { write: () => {}, writeWarning: () => {}, writeInfo: () => {} },
  } as never as SlashCommandContext;
}

describe('/fleet routing repeatedly-considered report', () => {
  it('names roles with 3+ runner-up finishes and zero spawns, with a tuning hint', async () => {
    const root = newRoot();
    const at = '2026-12-01T10:00:00.000Z';
    for (let i = 0; i < 3; i++) {
      recordDispatch(
        {
          at,
          role: 'executor',
          source: 'description',
          method: 'heuristic',
          alternatives: ['dependency', 'database', 'release'],
        },
        root,
      );
    }
    // A single runner-up finish is a near miss, not a losing tie.
    recordDispatch(
      { at, role: 'executor', source: 'description', method: 'heuristic', alternatives: ['backend'] },
      root,
    );

    const cmd = buildFleetCommand(fleetCtx(root));
    const res = await cmd.run('routing', { session: { id: 's1' } } as never);
    const message = res?.message ?? '';
    expect(message).toContain('Repeatedly considered, never chosen');

    const losing = message.slice(message.indexOf('Repeatedly considered'));
    expect(losing).toContain('dependency');
    expect(losing).toContain('database');
    expect(losing).toContain('release');
    expect(losing).not.toContain('backend');
    expect(losing).toContain('config.json');
    expect(losing).toContain('differentiatesFrom');
    // The log records appearances, not score gaps — overlap is a hypothesis.
    expect(losing).toContain('Possible cause');
  });

  it('omits the repeatedly-considered section when no role repeatedly lost', async () => {
    const root = newRoot();
    recordDispatch(
      {
        at: '2026-12-01T10:00:00.000Z',
        role: 'executor',
        source: 'description',
        method: 'heuristic',
        alternatives: ['backend'],
      },
      root,
    );
    const cmd = buildFleetCommand(fleetCtx(root));
    const res = await cmd.run('routing', { session: { id: 's1' } } as never);
    const message = res?.message ?? '';
    expect(message).toContain('Considered but never chosen');
    expect(message).not.toContain('Repeatedly considered');
  });

  it('proposes promotion for ad-hoc names that deliver repeatedly, built-ins excluded', async () => {
    const root = newRoot();
    const at = '2026-12-01T10:00:00.000Z';
    for (let i = 0; i < 3; i++) {
      const subagentId = `scout-${i}`;
      recordDispatch({ at, role: 'my-topic-scout', source: 'explicit-role', subagentId }, root);
      recordDispatchOutcome(
        { at, subagentId, taskId: `t${i}`, role: 'my-topic-scout', status: 'success' },
        root,
      );
    }
    // A built-in with the same record must NOT be proposed: it is already
    // durable, and FLEET_ROSTER membership is the exclusion criterion.
    for (let i = 0; i < 3; i++) {
      const subagentId = `exec-${i}`;
      recordDispatch({ at, role: 'executor', source: 'explicit-role', subagentId }, root);
      recordDispatchOutcome(
        { at, subagentId, taskId: `t${i}`, role: 'executor', status: 'success' },
        root,
      );
    }

    const cmd = buildFleetCommand(fleetCtx(root));
    const res = await cmd.run('routing', { session: { id: 's1' } } as never);
    const message = res?.message ?? '';
    expect(message).toContain('Ad-hoc specialists worth promoting');
    const promotion = message.slice(message.indexOf('Ad-hoc specialists'));
    expect(promotion).toContain('my-topic-scout');
    expect(promotion).toContain('3/3');
    expect(promotion).toContain('create_specialist');
    expect(promotion).not.toContain('executor');
  });

  it('omits the promotion section without repeated graded ad-hoc successes', async () => {
    const root = newRoot();
    recordDispatch(
      {
        at: '2026-12-01T10:00:00.000Z',
        role: 'my-topic-scout',
        source: 'explicit-role',
        subagentId: 'scout-1',
      },
      root,
    );
    recordDispatchOutcome(
      { at: '2026-12-01T10:01:00.000Z', subagentId: 'scout-1', taskId: 't1', role: 'my-topic-scout', status: 'success' },
      root,
    );
    const cmd = buildFleetCommand(fleetCtx(root));
    const res = await cmd.run('routing', { session: { id: 's1' } } as never);
    const message = res?.message ?? '';
    expect(message).not.toContain('Ad-hoc specialists');
  });
});
