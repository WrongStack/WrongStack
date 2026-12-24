import { describe, expect, it, vi } from 'vitest';
import type { SlashCommandContext } from '../src/slash-commands/command-context.js';
import { buildFleetCommand } from '../src/slash-commands/fleet.js';
import { buildGoalCommand } from '../src/slash-commands/goal.js';
import { buildPlanCommand } from '../src/slash-commands/plan.js';
import { buildTodosCommand } from '../src/slash-commands/todos.js';
import { buildWorktreeCommand } from '../src/slash-commands/worktree.js';

const cases = [
  ['todos', buildTodosCommand, 'toggleTodosMonitor', 'show'],
  ['plan', buildPlanCommand, 'togglePlanPanel', 'show'],
  ['goal', buildGoalCommand, 'toggleGoalPanel', 'status'],
  ['fleet', buildFleetCommand, 'toggleMonitor', 'status'],
  ['worktree', buildWorktreeCommand, 'toggleWorktreeMonitor', 'list'],
] as const;

function context(open: ((action: string) => boolean) | null, extra = {}): SlashCommandContext {
  return {
    context: { todos: [], session: { id: 's' } },
    planPath: 'missing-plan-file.json',
    projectRoot: process.cwd(),
    renderer: { write: () => {} },
    onPanelOpen: { current: open },
    onFleetStatus: () => null,
    onWorktree: async () => 'No worktrees.',
    ...extra,
  } as unknown as SlashCommandContext;
}

describe('bare slash commands in the TUI', () => {
  it.each(cases)(
    '/%s opens its panel, a subcommand prints text',
    async (_n, build, action, sub) => {
      const open = vi.fn(() => true);
      const cmd = build(context(open));
      expect((await cmd.run('', {} as never))?.message).toBe('');
      expect(open.mock.calls).toEqual([[action]]);
      await cmd.run(sub, {} as never).catch(() => {});
      expect(open).toHaveBeenCalledOnce();
    },
  );

  it('/plan --json stays JSON and keeps the plan metadata', async () => {
    const open = vi.fn(() => true);
    const cmd = buildPlanCommand(context(open));
    expect(JSON.parse((await cmd.run('--json', {} as never))?.message ?? '')).toMatchObject({
      ok: true,
    });
    expect(open).not.toHaveBeenCalled();
    expect(await cmd.run('', {} as never)).toMatchObject({ metadata: { plan: { ok: true } } });
  });

  it('/goal keeps the phase list while a phase build is running', async () => {
    const open = vi.fn(() => true);
    const view = {
      graph: { title: 'Build it', phases: new Map(), phaseOrder: [] },
      isRunning: () => true,
      getProgress: () => null,
    };
    await buildGoalCommand(context(open, { getGoalRunner: () => view }))
      .run('', {} as never)
      .catch(() => {});
    expect(open).not.toHaveBeenCalled();
  });

  it('prints text when no panel is available', async () => {
    const message = (await buildTodosCommand(context(null)).run('', {} as never))?.message;
    expect(message).not.toBe('');
  });
});
