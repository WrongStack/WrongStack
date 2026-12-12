import { describe, expect, it } from 'vitest';
import { HostSkillCompanion } from '../src/host-skill-companion.js';

describe('HostSkillCompanion onSessionTerminate fencing (F3146)', () => {
  it('terminates late-resolving spawnCompanion workers and skips post-termination dispatch while allowing later turns', async () => {
    type Listener = (event: unknown) => void;
    const busListeners = new Map<string, Set<Listener>>();
    const events = {
      on(type: string, fn: Listener) {
        let set = busListeners.get(type);
        if (!set) {
          set = new Set();
          busListeners.set(type, set);
        }
        set.add(fn);
        return () => set.delete(fn);
      },
      emit(type: string, payload: unknown) {
        for (const fn of busListeners.get(type) ?? []) fn(payload);
      },
    };

    let terminateListener: ((sessionId: string) => void) | undefined;
    const resolvers: Array<(id: string) => void> = [];
    const terminated: string[] = [];
    const assigned: string[] = [];

    const director = {
      on: () => () => {},
      onSessionTerminate: (fn: (sessionId: string) => void) => {
        terminateListener = fn;
        return () => {};
      },
      spawnCompanion: () =>
        new Promise<string>((resolve) => {
          resolvers.push(resolve);
        }),
      assignInternal: (task: { subagentId: string }) => {
        assigned.push(task.subagentId);
        return 'task-1';
      },
      terminate: async (agentId: string) => {
        terminated.push(agentId);
      },
    };

    const skillLoader = () => ({
      list: async () => [
        {
          name: 'custom-migration-playbook',
          description: 'Guide for safely migrating SQLite database schemas with rollback steps.',
          source: 'project',
          triggers: ['sqlite', 'migration', 'schema'],
          path: '/skills/custom-migration-playbook/SKILL.md',
        },
      ],
      load: async () => undefined,
    });

    const companion = new HostSkillCompanion({
      director: director as never,
      events: events as never,
      skillLoader: skillLoader as never,
      enabled: () => true,
      scrub: (t) => t,
      note: () => {},
    });

    companion.ensure('s-term');
    events.emit('agent.run.started', {
      sessionId: 's-term',
      inputText: 'Please migrate our sqlite database schema with rollback steps carefully',
      ctx: { session: { id: 's-term' }, tools: [{ name: 'skill' }], meta: {} },
    });
    for (let i = 0; i < 20 && resolvers.length < 1; i++) await Promise.resolve();
    expect(resolvers.length).toBe(1);

    terminateListener?.('s-term');
    resolvers[0]?.('skill-companion-1');
    for (let i = 0; i < 20; i++) await Promise.resolve();

    expect(terminated).toContain('skill-companion-1');
    expect(assigned).toEqual([]);

    // A later turn on the same sessionId still works normally.
    events.emit('agent.run.started', {
      sessionId: 's-term',
      inputText: 'Now run a second sqlite database schema migration check with rollback',
      ctx: { session: { id: 's-term' }, tools: [{ name: 'skill' }], meta: {} },
    });
    for (let i = 0; i < 20 && resolvers.length < 2; i++) await Promise.resolve();
    expect(resolvers.length).toBe(2);
    resolvers[1]?.('skill-companion-2');
    for (let i = 0; i < 20; i++) await Promise.resolve();

    expect(assigned).toEqual(['skill-companion-2']);
    companion.stop();
  });
});
