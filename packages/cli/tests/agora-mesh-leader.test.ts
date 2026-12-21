import { describe, expect, it, vi } from 'vitest';
import { AgoraMesh } from '../src/agora/mesh.js';

type Registry = ConstructorParameters<typeof AgoraMesh>[0];

/** `team_status` and `workspace_status` as an Agora 0.3.91 node answers them. */
async function leaderFrom(leader: unknown): Promise<string | undefined> {
  const answers: Record<string, unknown> = {
    team_status: { team_version: 11, leader, members: leader ? [leader] : [], you: { role: null } },
    workspace_status: { machine: 'white', agents: [{ id: 'agent-176', you: true }] },
  };
  const registry = {
    describe: () => [],
    describeTools: () => Object.keys(answers).map((name) => ({ name })),
    getHostToolPolicy: () => ({ permission: 'auto' }),
    ensureConnected: async () => ({
      callTool: async (name: string) => ({ structuredContent: answers[name] }),
    }),
  } as unknown as Registry;
  const mesh = new AgoraMesh(registry, {
    serverName: 'agora-mesh',
    cursor: { get: () => undefined, set: async () => {} },
    onMessage: () => {},
  });
  await mesh.start(new AbortController().signal, { readInbox: false });
  return mesh.leaderId;
}

const row = (node: string, agent: string, bound = true) => ({ node, agent, bound, role: 'leader' });

describe('Agora leader from team_status', () => {
  it('names a leader on this machine by its agent id', async () => {
    expect(await leaderFrom(row('white', 'agent-144'))).toBe('agent-144');
  });

  it('names a leader on another machine as node/agent, even with the same agent id', async () => {
    expect(await leaderFrom(row('blackview', 'agent-176'))).toBe('blackview/agent-176');
  });

  it('has no leader when the role is unbound, absent or this run itself', async () => {
    expect(await leaderFrom(row('white', 'agent-144', false))).toBeUndefined();
    expect(await leaderFrom(null)).toBeUndefined();
    expect(await leaderFrom(row('white', 'agent-176'))).toBeUndefined();
  });
});

describe('Agora mesh after the registry gave up', () => {
  const setup = (state: string, enabled = true) => {
    const ensureConnected = vi.fn(async () => {
      throw new Error('node still away');
    });
    const registry = { describe: () => [{ name: 'agora-mesh', enabled, state }], ensureConnected };
    const mesh = new AgoraMesh(registry as unknown as Registry, {
      serverName: 'agora-mesh',
      cursor: { get: () => undefined, set: async () => {} },
      onMessage: () => {},
    });
    return { mesh, ensureConnected };
  };

  it('tries a failed server again, and a failure does not reach the turn', async () => {
    const t = setup('failed');
    expect(() => t.mesh.reviveIfFailed()).not.toThrow();
    await Promise.resolve();
    expect(t.ensureConnected).toHaveBeenCalledExactlyOnceWith('agora-mesh');
  });

  it('leaves a connected, stopped, disabled or closing server alone', () => {
    for (const t of [setup('connected'), setup('disconnected'), setup('failed', false)]) {
      t.mesh.reviveIfFailed();
      expect(t.ensureConnected).not.toHaveBeenCalled();
    }
    const closing = setup('failed');
    closing.mesh.beginClose();
    closing.mesh.reviveIfFailed();
    expect(closing.ensureConnected).not.toHaveBeenCalled();
  });
});
