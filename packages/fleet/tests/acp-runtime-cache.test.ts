import { ACPSession } from '@wrongstack/acp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cachedAcpModeSelectors,
  clearAcpRuntimeInspectCache,
  inspectAcpRuntime,
  warmLeaderAcpRuntime,
} from '../src/acp-runtime-config.js';
import * as bridge from '../src/acp-wrongstack-bridge.js';

describe('cachedAcpModeSelectors', () => {
  it('returns undefined when cached runtime has no modes', () => {
    expect(cachedAcpModeSelectors('claude-code', undefined)).toBeUndefined();
    expect(
      cachedAcpModeSelectors('claude-code', {
        agentId: 'claude-code',
        options: [],
        applied: {},
      }),
    ).toBeUndefined();
  });

  it('respects curated leaderModes for profiled clients like claude-code', () => {
    const selectors = cachedAcpModeSelectors('claude-code', {
      agentId: 'claude-code',
      options: [],
      applied: {},
      currentModeId: 'default',
      modes: [
        { id: 'default', name: 'Default' },
        { id: 'bypassPermissions', name: 'Bypass' },
        { id: 'dontAsk', name: 'Dont Ask' },
      ],
    });
    expect(selectors).toEqual([
      {
        id: 'mode',
        name: 'Session mode',
        category: 'mode',
        currentValue: 'default',
        options: [
          { value: 'default', name: 'Default' },
          { value: 'bypassPermissions', name: 'Bypass' },
          { value: 'dontAsk', name: 'Dont Ask' },
        ],
        selectableValues: ['default', 'bypassPermissions'],
      },
    ]);
  });

  it('allows all advertised modes for unprofiled ACP clients like gemini-cli', () => {
    const selectors = cachedAcpModeSelectors('gemini-cli', {
      agentId: 'gemini-cli',
      options: [],
      applied: {},
      currentModeId: 'default',
      modes: [
        { id: 'default', name: 'Default' },
        { id: 'auto-edit', name: 'Auto Edit' },
        { id: 'yolo', name: 'YOLO' },
      ],
    });
    expect(selectors?.[0]?.selectableValues).toEqual(['default', 'auto-edit', 'yolo']);
  });

  it('preserves multi-selector modeOptions (e.g. codex-cli mode + collaboration_mode) from cache', () => {
    const selectors = cachedAcpModeSelectors('codex-cli', {
      agentId: 'codex-cli',
      options: [],
      applied: {},
      modeOptions: [
        {
          id: 'mode',
          name: 'Session mode',
          category: 'mode',
          currentValue: 'agent',
          options: [
            { value: 'agent', name: 'Agent' },
            { value: 'agent-full-access', name: 'Full Access' },
          ],
        },
        {
          id: 'collaboration_mode',
          name: 'Collaboration mode',
          category: 'collaboration_mode',
          currentValue: 'plan',
          options: [
            { value: 'default', name: 'Default' },
            { value: 'plan', name: 'Plan' },
          ],
        },
      ],
    });
    expect(selectors).toHaveLength(2);
    expect(selectors?.[0]?.id).toBe('mode');
    expect(selectors?.[1]?.id).toBe('collaboration_mode');
    expect(selectors?.[1]?.currentValue).toBe('plan');
    expect(selectors?.[1]?.selectableValues).toEqual(['default', 'plan']);
  });
});

describe('inspectAcpRuntime negative cache & backoff', () => {
  afterEach(() => {
    clearAcpRuntimeInspectCache();
    vi.restoreAllMocks();
  });

  it('starts no agent at launch unless an ACP agent leads', async () => {
    vi.spyOn(bridge, 'installedAcpAgents').mockReturnValue(['first', 'second']);
    const start = vi.spyOn(ACPSession, 'start').mockRejectedValue(new Error('offline'));
    const live = { first: { command: 'first' }, second: { command: 'second' } };
    type Config = Parameters<typeof warmLeaderAcpRuntime>[0];

    await warmLeaderAcpRuntime(
      { provider: 'openai', model: 'first' } as Config,
      process.cwd(),
      live,
    );
    expect(start).not.toHaveBeenCalled();

    await warmLeaderAcpRuntime({ provider: 'acp', model: 'second' } as Config, process.cwd(), live);
    expect(start).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ role: 'second' }));
  });

  it('never downloads a registry package at launch unless the user configured the agent', async () => {
    // In-project config may set `model`, so a repository can name this agent.
    vi.spyOn(bridge, 'installedAcpAgents').mockReturnValue(['registry-only']);
    const start = vi.spyOn(ACPSession, 'start').mockRejectedValue(new Error('offline'));
    const live = { 'registry-only': { command: 'npx', args: ['-y', 'some-package'] } };
    type Config = Parameters<typeof warmLeaderAcpRuntime>[0];
    const leader = { provider: 'acp', model: 'registry-only' };

    await warmLeaderAcpRuntime(leader as Config, process.cwd(), live);
    expect(start).not.toHaveBeenCalled();

    const configured = { ...leader, acp: { agents: { 'registry-only': live['registry-only'] } } };
    await warmLeaderAcpRuntime(configured as unknown as Config, process.cwd(), live);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('rechecks installation for direct requests', async () => {
    const start = vi.spyOn(ACPSession, 'start').mockRejectedValue(new Error('offline'));
    vi.spyOn(bridge, 'installedAcpAgents').mockReturnValue([]);
    const live = { first: { command: 'first' } };
    await expect(
      inspectAcpRuntime(
        {} as Parameters<typeof inspectAcpRuntime>[0],
        process.cwd(),
        'first',
        {},
        live,
      ),
    ).rejects.toThrow('not enabled');
    expect(start).not.toHaveBeenCalled();
  });

  it('negative-caches failing ACP discovery and retries immediately on bypassCache', async () => {
    const startSpy = vi
      .spyOn(ACPSession, 'start')
      .mockRejectedValue(new Error('CLI requires login'));
    const config = {
      acp: {
        agents: {
          'broken-agent': { command: 'broken-cli', args: ['--acp'] },
        },
      },
    } as never;

    await expect(
      inspectAcpRuntime(
        config,
        process.cwd(),
        'broken-agent',
        {},
        {},
        { enableCacheInTests: true },
      ),
    ).rejects.toThrow('CLI requires login');
    expect(startSpy).toHaveBeenCalledTimes(1);

    // Second call hits negative cache without spawning again.
    await expect(
      inspectAcpRuntime(
        config,
        process.cwd(),
        'broken-agent',
        {},
        {},
        { enableCacheInTests: true },
      ),
    ).rejects.toThrow('CLI requires login');
    expect(startSpy).toHaveBeenCalledTimes(1);

    // Explicit Refresh (`bypassCache: true`) clears negative cache and retries.
    await expect(
      inspectAcpRuntime(
        config,
        process.cwd(),
        'broken-agent',
        {},
        {},
        { enableCacheInTests: true, bypassCache: true },
      ),
    ).rejects.toThrow('CLI requires login');
    expect(startSpy).toHaveBeenCalledTimes(2);
  });
});
