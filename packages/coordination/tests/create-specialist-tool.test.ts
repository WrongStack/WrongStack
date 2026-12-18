import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { createProjectAgentRoster } from '@wrongstack/agent-catalog';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createCreateSpecialistTool,
  dispatchAgent,
  FLEET_ROSTER,
  rosterDispatchCatalog,
} from '../src/index.js';

const roots: string[] = [];

function newRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'ws-create-specialist-'));
  roots.push(root);
  return root;
}

afterEach(() => {
  while (roots.length > 0) {
    const root = roots.pop();
    if (root) rmSync(root, { recursive: true, force: true });
  }
});

const execOpts = { signal: new AbortController().signal };

const input = {
  name: 'Zipkin Trace Specialist',
  purpose:
    'Owns Zipkin distributed trace sampling, span retention and trace-to-log correlation for this project.',
  taskTypes: ['zipkin trace sampling', 'span retention tuning', 'trace to log correlation'],
};

describe('create_specialist', () => {
  it('creates a persistent project specialist with profile and identity', async () => {
    const root = newRoot();
    const tool = createCreateSpecialistTool({ roster: FLEET_ROSTER });
    const out = await tool.execute(input, { projectRoot: root } as never, execOpts);

    expect(out.success).toBe(true);
    expect(out.role).toBe('zipkin-trace-specialist');
    expect(out.baseRole).toBe('generic');
    const dir = path.join(root, '.wrongstack', 'agents', out.role);
    const profile = JSON.parse(readFileSync(path.join(dir, 'profile.json'), 'utf8'));
    expect(profile).toMatchObject({
      role: out.role,
      name: input.name,
      baseRole: 'generic',
      purpose: input.purpose,
      taskTypes: input.taskTypes,
    });
    expect(readFileSync(path.join(dir, 'identity.md'), 'utf8')).toContain(input.purpose);
  });

  it('makes the new specialist reachable by description dispatch', async () => {
    const root = newRoot();
    const tool = createCreateSpecialistTool({ roster: FLEET_ROSTER });
    const out = await tool.execute(input, { projectRoot: root } as never, execOpts);

    // The live roster overlay picks the role up lazily — no Director rebuild.
    const roster = createProjectAgentRoster(FLEET_ROSTER, root);
    expect(roster[out.role]).toBeDefined();
    const catalog = rosterDispatchCatalog(roster);
    expect(catalog[out.role]?.capability.summary).toBe(input.purpose);

    const decision = await dispatchAgent('tune the zipkin trace sampling and span retention', {
      catalog,
    });
    expect(decision.role).toBe(out.role);
  });

  it('refuses to shadow a built-in role even in a fresh project', async () => {
    const root = newRoot();
    const tool = createCreateSpecialistTool({ roster: FLEET_ROSTER });

    // Explicit role collision.
    await expect(
      tool.execute({ ...input, role: 'executor' }, { projectRoot: root } as never, execOpts),
    ).rejects.toThrow(/built-in/);
    // Name that slugifies onto a built-in id.
    await expect(
      tool.execute({ ...input, name: 'Executor' }, { projectRoot: root } as never, execOpts),
    ).rejects.toThrow(/built-in/);
    // Nothing was written for the refused role.
    expect(existsSync(path.join(root, '.wrongstack', 'agents', 'executor'))).toBe(false);
  });

  it('refuses a duplicate specialist', async () => {
    const root = newRoot();
    const tool = createCreateSpecialistTool({ roster: FLEET_ROSTER });
    await tool.execute(input, { projectRoot: root } as never, execOpts);
    await expect(
      tool.execute(input, { projectRoot: root } as never, execOpts),
    ).rejects.toThrow(/already exists/);
  });

  it('refuses an unknown baseRole', async () => {
    const root = newRoot();
    const tool = createCreateSpecialistTool({ roster: FLEET_ROSTER });
    await expect(
      tool.execute({ ...input, baseRole: 'no-such-role' }, { projectRoot: root } as never, execOpts),
    ).rejects.toThrow(/baseRole/);
  });

  it('is a confirm-permission mutating tool with visible write targets', () => {
    const tool = createCreateSpecialistTool({ roster: FLEET_ROSTER });
    expect(tool.permission).toBe('confirm');
    expect(tool.mutating).toBe(true);
    expect(tool.writeTargets?.(input)).toEqual([
      '.wrongstack/agents/zipkin-trace-specialist/identity.md',
      '.wrongstack/agents/zipkin-trace-specialist/profile.json',
    ]);
  });
});
