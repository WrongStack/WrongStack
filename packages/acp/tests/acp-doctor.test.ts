import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { formatAcpDoctorReport, runAcpDoctor } from '../src/index.js';
import { findAgentDescriptor } from '../src/registry/agents.catalog.js';

const tempDirs: string[] = [];

function makeTempHome(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ws-acp-doctor-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('runAcpDoctor', () => {
  it('reports launcher health, auth status, handshake probe results, and next actions', async () => {
    const home = makeTempHome();
    mkdirSync(join(home, '.claude'), { recursive: true });
    writeFileSync(join(home, '.claude', '.credentials.json'), '{"ok":true}');

    const resolved = new Map<string, string>([
      ['npx', '/usr/bin/npx'],
      ['npm', '/usr/bin/npm'],
      ['claude', '/usr/local/bin/claude'],
      ['opencode', '/usr/local/bin/opencode'],
    ]);

    const report = await runAcpDoctor({
      home,
      env: {},
      resolveCommandPath: (cmd) => resolved.get(cmd) ?? null,
      live: {
        fetchedAt: new Date().toISOString(),
        byId: {
          'claude-acp': { command: 'npx', args: ['-y', '@agentclientprotocol/claude-agent-acp'] },
          opencode: { command: 'opencode', args: ['acp'] },
        },
        agents: [
          {
            id: 'claude-acp',
            displayName: 'Claude Agent',
            vendor: 'anthropic',
            probe: { command: 'npx', args: ['--version'] },
            acp: { command: 'npx', args: ['-y', '@agentclientprotocol/claude-agent-acp'] },
            supports: { loadSession: true, promptImages: true, terminal: true, fs: true },
            integration: 'adapter',
            docs: 'https://docs.anthropic.com',
          },
          {
            id: 'opencode',
            displayName: 'OpenCode',
            vendor: 'community',
            probe: { command: 'opencode', args: ['--version'] },
            acp: { command: 'opencode', args: ['acp'] },
            supports: { loadSession: true, promptImages: true, terminal: true, fs: true },
            integration: 'native',
            docs: 'https://opencode.ai',
          },
        ],
      },
      probe: true,
      probeFn: async ({ agentIds }) =>
        agentIds.map((id) =>
          id === 'claude-code'
            ? { id, ok: true, ms: 120, capabilities: { loadSession: true } }
            : { id, ok: false, ms: 400, error: 'auth required' },
        ),
    });

    expect(report.environment.launchers.npx).toBe('/usr/bin/npx');
    expect(report.environment.launchers.uvx).toBeNull();
    expect(report.environment.registry.synced).toBe(true);
    expect(report.summary.installed).toBe(2);
    expect(report.summary.ready).toBe(1);
    expect(report.summary.needsLogin).toBe(1);
    expect(report.summary.healthy).toBe(1);
    expect(report.summary.errors).toBe(1);

    const claude = report.agents.find((a) => a.id === 'claude-code');
    expect(claude?.health).toBe('healthy');
    expect(claude?.probe?.ok).toBe(true);
    expect(claude?.probe?.capabilities).toContain('load');

    const opencode = report.agents.find((a) => a.id === 'opencode');
    expect(opencode?.health).toBe('error');
    expect(opencode?.nextAction?.kind).toBe('login');
    expect(opencode?.nextAction?.command).toBe('opencode auth login');

    const text = formatAcpDoctorReport(report);
    expect(text).toContain('WrongStack ACP Doctor');
    expect(text).toContain('claude-code');
    expect(text).toContain('ok (120ms)');
    expect(text).toContain('opencode auth login');
  });

  it('does not widen an explicit self-agent request to every agent', async () => {
    // Regression: `wstack acp doctor wrongstack` (this session's own agent id)
    // enabled probing because one id was supplied; the self id was then filtered
    // out, the empty list was read as "no filter", and the whole inventory was
    // diagnosed instead of rejecting the uncheckable target.
    const report = await runAcpDoctor({
      env: {},
      resolveCommandPath: (cmd) => (cmd === 'npx' ? '/usr/bin/npx' : null),
      live: {
        fetchedAt: new Date().toISOString(),
        byId: {
          opencode: { command: 'opencode', args: ['acp'] },
        },
        agents: [
          {
            id: 'opencode',
            displayName: 'OpenCode',
            vendor: 'community',
            probe: { command: 'opencode', args: ['--version'] },
            acp: { command: 'opencode', args: ['acp'] },
            supports: { loadSession: true, promptImages: true, terminal: true, fs: true },
            integration: 'native',
            docs: 'https://opencode.ai',
          },
        ],
      },
      agentIds: ['wrongstack'],
      probe: false,
    });
    expect(report.agents).toEqual([]);
    expect(report.summary.total).toBe(0);
  });

  it('reports a configured command that does not exist (F3320)', async () => {
    const doctor = (command: string) =>
      runAcpDoctor({
        home: makeTempHome(),
        env: {},
        resolveCommandPath: (cmd) => (cmd === '/opt/good-agent' ? cmd : null),
        live: null,
        overrides: { custom: { command } },
        agentIds: ['custom'],
      });
    const good = (await doctor('/opt/good-agent')).agents[0];
    expect(good?.health).toBe('healthy');
    const bad = (await doctor('/opt/missing-agent')).agents[0];
    expect(bad?.health).toBe('error');
    expect(bad?.checks[0]?.message).toContain('/opt/missing-agent');
    expect(bad?.nextAction?.kind).toBe('config');
    // Relative to the project the agent starts in, so it cannot be judged here.
    expect((await doctor('./tools/agent')).agents[0]?.health).toBe('healthy');
  });

  it('installs the command the Amp entry starts (F3321)', () => {
    const amp = findAgentDescriptor('amp-acp');
    expect(amp?.acp.command).toBe('amp-acp');
    expect(amp?.install?.args).toContain('amp-acp');
    expect(amp?.install?.hint).toContain(' amp-acp');
  });
});
