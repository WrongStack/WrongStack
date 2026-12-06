import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  acpLegacyModelOption,
  acpLegacyModes,
  acpRuntimeOptions,
  acpSessionModeOptions,
  applyAcpRuntimeValues,
} from '../src/client/acp-runtime-options.js';
import { ACPSession } from '../src/client/acp-session.js';
import { runOneAcpTask } from '../src/integration/run-one-acp-task.js';

const sessions: ACPSession[] = [];
afterEach(async () => {
  await Promise.all(sessions.splice(0).map((session) => session.close()));
});
async function start(env = {}) {
  const session = await ACPSession.start({
    command: process.execPath,
    args: [fileURLToPath(new URL('./fixtures/runtime-config-agent.ts', import.meta.url))],
    projectRoot: process.cwd(),
    timeoutMs: 5000,
    env,
  });
  sessions.push(session);
  await session.openSession();
  return session;
}
describe('ACP runtime configuration over real stdio', () => {
  it('reports a reset value that the agent no longer offers without sending it', async () => {
    const session = await start({ ACP_UNLISTED_DEFAULT: '1' });
    expect(session.getConfigOptions().find((x) => x.id === 'thought')?.currentValue).toBe(
      'default',
    );
    await applyAcpRuntimeValues(session, { thought: 'medium' });
    const unavailable = vi.fn();
    const result = await applyAcpRuntimeValues(session, {}, unavailable);
    expect(unavailable).toHaveBeenCalledExactlyOnceWith('thought', 'default');
    expect(result.find((x) => x.id === 'thought')?.currentValue).toBe('medium');
  });

  it('sends a typed boolean for a wire-level boolean selector', async () => {
    const session = await start({ ACP_BOOLEAN_SETTING: '1' });
    const selected = await applyAcpRuntimeValues(session, { thinking: 'true' });
    expect(selected.find((option) => option.id === 'thinking')?.currentValue).toBe('true');
    await applyAcpRuntimeValues(session, {});
    expect(
      session.getConfigOptions().find((option) => option.id === 'thinking')?.currentValue,
    ).toBe('false');
  });

  it('accepts acknowledged config updates delivered as session notifications', async () => {
    const session = await start({ ACP_NOTIFY_ONLY: '1' });
    await applyAcpRuntimeValues(session, { engine: 'deep', thought: 'ultra' });
    expect(session.getConfigOptions().map((x) => x.currentValue)).toEqual(['deep', 'ultra']);
  });
  it('runs a real subagent prompt using the selected internal model and effort', async () => {
    const result = await runOneAcpTask({
      command: process.execPath,
      args: [fileURLToPath(new URL('./fixtures/runtime-config-agent.ts', import.meta.url))],
      role: 'fixture',
      task: 'Report configuration',
      runtimeValues: { engine: 'deep', thought: 'ultra' },
      timeoutMs: 5000,
    });
    expect(result.result).toBe('deep/ultra');
  });
  it('applies the model before effort, refreshes vocabulary and restores the session baseline', async () => {
    const session = await start();
    expect(session.getConfigOptions().map((x) => x.id)).toEqual(['engine', 'thought']);
    const selected = await applyAcpRuntimeValues(session, { thought: 'ultra', engine: 'deep' });
    expect(selected.find((x) => x.id === 'thought')).toMatchObject({
      currentValue: 'ultra',
      options: [
        { value: 'high', name: 'high' },
        { value: 'ultra', name: 'ultra' },
      ],
    });
    await applyAcpRuntimeValues(session, {});
    expect(session.getConfigOptions().map((x) => x.currentValue)).toEqual(['fast', 'low']);
  });
  it('rejects unsupported effort and permission selectors and keeps independent sessions isolated', async () => {
    const session = await start();
    await expect(
      applyAcpRuntimeValues(session, { engine: 'deep', thought: 'medium' }),
    ).rejects.toThrow('does not offer');
    await expect(applyAcpRuntimeValues(session, { mode: 'all' })).rejects.toThrow(
      'does not advertise',
    );
    await applyAcpRuntimeValues(session, {});
    const other = await start();
    expect(other.getConfigOptions().map((x) => x.currentValue)).toEqual(['fast', 'low']);
  });
  it('requires the agent acknowledgement to match the selected value', async () => {
    const session = await start({ ACP_IGNORE_SETTING: '1' });
    await expect(applyAcpRuntimeValues(session, { thought: 'medium' })).rejects.toThrow(
      'did not confirm',
    );
  });
  it('flattens model groups and excludes non-model permission modes', () => {
    expect(
      acpRuntimeOptions([
        {
          id: 'model',
          category: 'model',
          name: 'Models',
          type: 'select',
          currentValue: 'a',
          options: [{ group: 'p', options: [{ value: 'a', name: 'A' }] }],
        },
        {
          id: 'reasoning_effort',
          name: 'Reasoning Effort',
          type: 'select',
          currentValue: 'medium',
          options: [
            { value: 'low', name: 'Low' },
            { value: 'medium', name: 'Medium' },
          ],
        },
        {
          id: 'mode',
          type: 'select',
          currentValue: 'all',
          options: [{ value: 'all', name: 'All' }],
        },
      ]),
    ).toMatchObject([
      { id: 'model', category: 'model', options: [{ value: 'a', name: 'A' }] },
      {
        id: 'reasoning_effort',
        category: 'thought_level',
        options: [
          { value: 'low', name: 'Low' },
          { value: 'medium', name: 'Medium' },
        ],
      },
    ]);
  });

  it('uses the native model config option when the same model is also advertised in legacy models', async () => {
    const session = await start({ ACP_MODERN_AND_LEGACY_MODELS: '1' });
    await applyAcpRuntimeValues(session, { model: 'deep', thought: 'ultra' });
    expect(session.getConfigOptions().map((x) => x.currentValue)).toEqual(['deep', 'ultra']);
  });

  it('supports legacy ACP models + session/set_model over real stdio', async () => {
    const session = await start({ ACP_LEGACY_MODELS: '1' });
    expect(session.getConfigOptions()).toMatchObject([
      {
        id: 'model',
        category: 'model',
        currentValue: 'fast',
        options: [
          { value: 'fast', name: 'Fast' },
          { value: 'deep', name: 'Deep' },
        ],
      },
    ]);
    const updated = await applyAcpRuntimeValues(session, { model: 'deep' });
    expect(updated[0]?.currentValue).toBe('deep');
    expect(session.getConfigOptions()[0]?.currentValue).toBe('deep');
  });

  it('tolerates non-compliant option shapes (missing type, id/string choices, missing currentValue, custom mode ids)', () => {
    const runtime = acpRuntimeOptions([
      {
        id: 'model',
        // omitted type: 'select', omitted currentValue, id-based choices
        options: [{ id: 'gpt-5', name: 'GPT-5' }, { id: 'gpt-5-mini' }],
      },
      {
        id: 'reasoning_effort',
        // omitted type, bare string choices, `current` alias instead of `currentValue`
        current: 'high',
        options: ['low', 'medium', 'high'],
      },
      {
        id: 'thinking',
        // omitted type: 'boolean'
        currentValue: true,
      },
    ]);
    expect(runtime).toMatchObject([
      {
        id: 'model',
        category: 'model',
        currentValue: 'gpt-5',
        options: [
          { value: 'gpt-5', name: 'GPT-5' },
          { value: 'gpt-5-mini', name: 'gpt-5-mini' },
        ],
      },
      {
        id: 'reasoning_effort',
        category: 'thought_level',
        currentValue: 'high',
        options: [
          { value: 'low', name: 'low' },
          { value: 'medium', name: 'medium' },
          { value: 'high', name: 'high' },
        ],
      },
      {
        id: 'thinking',
        type: 'boolean',
        currentValue: 'true',
      },
    ]);

    const modes = acpSessionModeOptions([
      {
        id: 'permission_mode',
        options: ['ask', 'auto-edit', 'yolo'],
      },
      {
        id: 'autonomy_level',
        type: 'select',
        currentValue: 'normal',
        options: [
          { value: 'normal', name: 'Normal' },
          { value: 'auto-high', name: 'Auto High' },
        ],
      },
    ]);
    expect(modes).toMatchObject([
      {
        id: 'permission_mode',
        category: 'mode',
        currentValue: 'ask',
        options: [
          { value: 'ask', name: 'ask' },
          { value: 'auto-edit', name: 'auto-edit' },
          { value: 'yolo', name: 'yolo' },
        ],
      },
      {
        id: 'autonomy_level',
        category: 'mode',
        currentValue: 'normal',
      },
    ]);
  });

  it('tolerates non-standard legacy models and modes blocks from flaky ACP servers', () => {
    expect(acpLegacyModelOption(['gemini-2.5-pro', 'gemini-2.5-flash'])).toEqual({
      id: 'model',
      name: 'Model',
      category: 'model',
      currentValue: 'gemini-2.5-pro',
      options: [
        { value: 'gemini-2.5-pro', name: 'gemini-2.5-pro' },
        { value: 'gemini-2.5-flash', name: 'gemini-2.5-flash' },
      ],
    });
    expect(
      acpLegacyModelOption({
        currentModel: 'sonnet-4',
        models: [{ value: 'sonnet-4', label: 'Sonnet 4' }, { id: 'opus-4' }],
      }),
    ).toEqual({
      id: 'model',
      name: 'Model',
      category: 'model',
      currentValue: 'sonnet-4',
      options: [
        { value: 'sonnet-4', name: 'Sonnet 4' },
        { value: 'opus-4', name: 'opus-4' },
      ],
    });

    expect(
      acpLegacyModes({
        modes: ['default', { id: 'yolo' }, { value: 'plan', label: 'Plan Mode' }],
        currentMode: 'yolo',
      }),
    ).toEqual({
      availableModes: [
        { id: 'default', name: 'default' },
        { id: 'yolo', name: 'yolo' },
        { id: 'plan', name: 'Plan Mode' },
      ],
      currentModeId: 'yolo',
    });

    expect(
      acpLegacyModes({
        availableModes: [{ id: 'ask', name: 'Ask' }],
        modeId: 'ask',
      }),
    ).toEqual({
      availableModes: [{ id: 'ask', name: 'Ask' }],
      currentModeId: 'ask',
    });
  });
});
