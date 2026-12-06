import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EventBus } from '@wrongstack/contracts/kernel';
import type { Config } from '@wrongstack/contracts/types';
import { expect, it } from 'vitest';
import { bindAcpLeaderHost } from '../src/acp-leader/acp-leader-host.js';
import { AcpLeaderProvider } from '../src/acp-leader/acp-leader-provider.js';
import { writeLeaderSession } from '../src/acp-leader/acp-leader-resume.js';
import { buildAcpCommand } from '../src/portable-commands/acp.js';

it.each(['modern', 'legacy'])(
  'switches permission-controlled %s modes in the active ACP conversation',
  async (protocol) => {
    const model = 'claude-code';
    const sessionId = 'active-acp-mode';
    const config = {
      model,
      acp: {
        agents: {
          [model]: {
            command: process.execPath,
            args: [
              fileURLToPath(new URL('./fixtures/acp-session-peer.ts', import.meta.url)),
              `mode-${protocol}`,
            ],
          },
        },
        bridge: { agents: [], servers: [] },
      },
    } as unknown as Config;
    bindAcpLeaderHost({
      events: new EventBus(),
      projectRoot: process.cwd(),
      getConfig: () => config,
      permission: () => ({ evaluate: async () => ({ permission: 'deny' }) }) as never,
      context: () => ({ meta: {} }) as never,
      getTool: () => undefined,
      runTool: async () => ({ content: '', isError: true }),
    });
    const provider = new AcpLeaderProvider({ bootConfig: config, buildProvider: () => undefined });
    const command = buildAcpCommand({
      renderer: { write: () => {}, writeInfo: () => {}, writeWarning: () => {} },
      projectRoot: process.cwd(),
      cwd: process.cwd(),
      configStore: { get: () => config } as never,
    });
    const ctx = { provider, model, session: { id: sessionId }, meta: {} } as never;
    const run = async (rest = '') => (await command.run(`mode ${rest}`, ctx))?.message;
    try {
      expect(await run()).toContain('mode: default');
      if (protocol === 'modern') {
        expect(await run()).toContain(
          'toString: inspect\n  Agent offers: inspect\n  Selectable: view only',
        );
      }
      expect(await run('auto')).toContain('mode: auto');
      expect(await run('acceptEdits')).toContain('mode: acceptEdits');
      expect(await run('bypassPermissions')).toContain('mode: bypassPermissions');
      expect(await run('dontAsk')).toContain('cannot switch');
      expect(await run('missing')).toContain('does not offer');

      const output: string[] = [];
      for await (const event of provider.stream(
        {
          model,
          cache: { sessionId, threadId: sessionId },
          messages: [{ role: 'user', content: [{ type: 'text', text: 'Report your mode' }] }],
        } as never,
        { signal: AbortSignal.timeout(15_000) },
      )) {
        if (event.type === 'text_delta') output.push(event.text);
      }
      expect(output.join('')).toBe('Mode bypassPermissions on fresh-session');
      expect(await run('plan')).toContain('mode: plan');
      expect(await run('mode default')).toContain('mode: default');
    } finally {
      await provider.closeAll();
      bindAcpLeaderHost(undefined);
    }
  },
);

it.each([
  { model: 'codex-acp', peerMode: 'codex', current: 'agent', target: 'agent-full-access' },
  {
    model: 'claude-code',
    peerMode: 'resume-bypass',
    current: 'bypassPermissions',
    target: 'default',
  },
])('uses the native permission mode for $model', async ({ model, peerMode, current, target }) => {
  const stateDir = await mkdtemp(join(tmpdir(), 'acp-leader-permission-mode-'));
  const sessionId = 'permission-mode';
  const config = {
    model,
    acp: {
      agents: {
        [model]: {
          command: process.execPath,
          args: [
            fileURLToPath(new URL('./fixtures/acp-session-peer.ts', import.meta.url)),
            'mode-modern',
            peerMode,
          ],
        },
      },
      bridge: { agents: [], servers: [] },
    },
  } as unknown as Config;
  bindAcpLeaderHost({
    events: new EventBus(),
    stateDir,
    projectRoot: process.cwd(),
    getConfig: () => config,
    permission: () => ({ evaluate: async () => ({ permission: 'deny' }) }) as never,
    context: () => ({ meta: {} }) as never,
    getTool: () => undefined,
    runTool: async () => ({ content: '', isError: true }),
  });
  const provider = new AcpLeaderProvider({ bootConfig: config, buildProvider: () => undefined });
  try {
    if (peerMode === 'resume-bypass') {
      await writeLeaderSession(stateDir, sessionId, {
        agentId: model,
        agentSessionId: 'original-session',
      });
    }
    const selectors = await provider.configureNativeMode(model, sessionId);
    expect(selectors[0]?.currentValue).toBe(current);
    const changed = await provider.configureNativeMode(model, sessionId, {
      optionId: 'mode',
      value: target,
    });
    expect(changed[0]?.currentValue).toBe(target);
  } finally {
    await provider.closeAll();
    bindAcpLeaderHost(undefined);
    await rm(stateDir, { recursive: true, force: true });
  }
});

const copilotMode = 'https://agentclientprotocol.com/protocol/session-modes#';
it.each([
  ['command-code', ['default', 'auto-accept', 'plan', 'dont-ask', 'bypass']],
  ['kimi', ['default', 'plan', 'auto', 'yolo']],
  ['kimi-code', ['default', 'plan', 'auto', 'yolo']],
  ['qwen-code', ['default', 'plan', 'auto-edit', 'auto', 'yolo']],
  ['goose', ['approve', 'smart_approve', 'auto']],
  ['copilot', ['agent', 'plan', 'autopilot'].map((id) => copilotMode + id)],
  ['antigravity-acp', ['default', 'accept-edits', 'plan', 'auto']],
  ['oh-my-pi', ['default', 'plan']],
  ['opencode-classic', ['build', 'plan']],
  ['factory-droid', ['normal', 'spec', 'auto-low', 'auto-medium', 'auto-high'], 'autonomy_level'],
] as Array<[string, string[], string?]>)(
  'switches advertised native modes for %s',
  async (model, modes, optionId = 'mode') => {
    const sessionId = 'native-acp-mode';
    const config = {
      acp: {
        agents: {
          [model]: {
            command: process.execPath,
            args: [
              fileURLToPath(new URL('./fixtures/acp-session-peer.ts', import.meta.url)),
              'mode-modern',
              `mode-id=${optionId}`,
              'modes-override',
              ...modes,
              'unmanaged',
            ],
          },
        },
        bridge: { agents: [], servers: [] },
      },
    } as unknown as Config;
    const provider = new AcpLeaderProvider({ bootConfig: config, buildProvider: () => undefined });
    try {
      const [selector] = await provider.configureNativeMode(model, sessionId);
      expect(selector?.currentValue).toBe(modes[0]);
      expect(selector?.selectableValues).toEqual(modes);
      await expect(
        provider.configureNativeMode(model, sessionId, { optionId, value: 'unmanaged' }),
      ).rejects.toThrow('WrongStack cannot switch');
      const value = modes.at(-1)!;
      const [updated] = await provider.configureNativeMode(model, sessionId, {
        optionId,
        value,
      });
      expect(updated?.currentValue).toBe(value);
    } finally {
      await provider.closeAll();
    }
  },
);

it('allows switching any agent-advertised mode for unprofiled ACP clients like gemini-cli', async () => {
  const model = 'gemini-cli';
  const modes = ['default', 'auto-edit', 'yolo'];
  const sessionId = 'unprofiled-acp-mode';
  const config = {
    acp: {
      agents: {
        [model]: {
          command: process.execPath,
          args: [
            fileURLToPath(new URL('./fixtures/acp-session-peer.ts', import.meta.url)),
            'mode-modern',
            'mode-id=mode',
            'modes-override',
            ...modes,
          ],
        },
      },
      bridge: { agents: [], servers: [] },
    },
  } as unknown as Config;
  const provider = new AcpLeaderProvider({ bootConfig: config, buildProvider: () => undefined });
  try {
    const [selector] = await provider.configureNativeMode(model, sessionId);
    expect(selector?.currentValue).toBe('default');
    expect(selector?.selectableValues).toEqual(modes);
    const [updated] = await provider.configureNativeMode(model, sessionId, {
      optionId: 'mode',
      value: 'yolo',
    });
    expect(updated?.currentValue).toBe('yolo');
  } finally {
    await provider.closeAll();
  }
});
