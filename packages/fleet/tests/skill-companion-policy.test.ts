import { EventBus } from '@wrongstack/contracts/kernel';
import type { SkillManifest } from '@wrongstack/contracts/types';
import { readSkillCompanionState, recommendSkills, skillSpeedBump } from '@wrongstack/core/skills';
import { expect, it, vi } from 'vitest';
import { HostSkillCompanion } from '../src/host-skill-companion.js';

const catalog: SkillManifest[] = [
  {
    name: 'migration-guide',
    description: 'Handle migrations.',
    source: 'project',
    path: '/skills/migration-guide/SKILL.md',
    paths: ['*.sql'],
  },
];

function start(list: () => Promise<SkillManifest[]>) {
  const events = new EventBus();
  const ctx = {
    session: { id: 's' },
    messages: [],
    meta: {},
    tools: [{ name: 'skill' }, { name: 'edit' }],
  };
  let refresh: (config: { enforce: 'off' | 'speed-bump' }) => void = () => {};
  const note = vi.fn();
  const companion = new HostSkillCompanion({
    director: { on: () => () => {} } as never,
    events,
    skillLoader: () => ({ list }) as never,
    enabled: () => true,
    watchEnabled: (callback) => {
      refresh = callback;
      return () => {};
    },
    scrub: (text) => text,
    note,
  });
  // Short input arms path rules without launching a judge.
  events.emit('agent.run.started', {
    sessionId: 's',
    ctx: ctx as never,
    model: 'm',
    at: new Date().toISOString(),
    inputText: 'ok',
  });
  return { ctx, companion, refresh, events, note };
}

it('switches to notes only without leaving path or judge holds, then re-arms only path rules', async () => {
  const { ctx, companion, refresh, events, note } = start(async () => catalog);
  try {
    await vi.waitFor(() => expect(readSkillCompanionState(ctx)?.pathRules).toHaveLength(1));
    recommendSkills(ctx, 's', [{ name: 'testing', reason: 'run tests' }]);
    refresh({ enforce: 'off' });
    const edit = { id: 'change', name: 'edit', targets: ['up.sql'] };
    expect(skillSpeedBump(ctx, edit)).toBeUndefined();
    events.emit('tool.executed', {
      sessionId: 's',
      ok: true,
      name: 'edit',
      input: { path: 'up.sql' },
    } as never);
    await vi.waitFor(() => expect(note).toHaveBeenCalledOnce());
    expect(note.mock.calls[0]?.[2]).not.toMatch(/held once|load before changing/i);
    refresh({ enforce: 'speed-bump' });
    await vi.waitFor(() => expect(readSkillCompanionState(ctx)?.pathRules).toHaveLength(1));
    expect(skillSpeedBump(ctx, { ...edit, targets: ['other.txt'] })).toBeUndefined();
    expect(skillSpeedBump(ctx, edit)).toContain('migration-guide');
  } finally {
    companion.stop();
  }
});

it('does not arm a late catalog lookup after switching to notes only', async () => {
  const pending = Promise.withResolvers<SkillManifest[]>();
  const { ctx, companion, refresh } = start(() => pending.promise);
  try {
    refresh({ enforce: 'off' });
    pending.resolve(catalog);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(
      skillSpeedBump(ctx, { id: 'change', name: 'edit', targets: ['up.sql'] }),
    ).toBeUndefined();
  } finally {
    companion.stop();
  }
});
