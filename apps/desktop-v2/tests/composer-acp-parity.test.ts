// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { ComposerAccessChip } from '../src/ComposerAccessChip';
import { ComposerAcpChip } from '../src/ComposerAcpChip';
import type { EngineCommand } from '../src/engine-operations';
import { emptyEngineState } from '../src/engine-state';
import { ProviderMark } from '../src/ProviderMark';
import { SessionModelControls } from '../src/SessionModelControls';

const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean | undefined };

async function withMounted(
  element: ReturnType<typeof createElement>,
  run: (host: HTMLElement) => Promise<void> | void,
) {
  const prior = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(element);
    });
    await run(host);
  } finally {
    await act(async () => {
      root.unmount();
    });
    host.remove();
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = prior;
  }
}

describe('Desktop ACP composer parity with WebUI', () => {
  it('renders ProviderLogo and an ACP bot badge in ProviderMark and SessionModelControls', async () => {
    await withMounted(
      createElement(ProviderMark, {
        provider: 'acp',
        model: 'claude-code',
        agent: true,
        size: 'sm',
      }),
      (host) => {
        expect(host.querySelector('[data-provider-brand="anthropic"]')).not.toBeNull();
        expect(host.querySelector('.provider-mark-agent')).not.toBeNull();
      },
    );

    await withMounted(
      createElement(SessionModelControls, {
        state: {
          ...emptyEngineState,
          connected: true,
          needsSetup: false,
          provider: 'acp',
          model: 'claude-code',
          sessionId: 'sess-1',
        },
        command: (async () => ({})) as EngineCommand,
        send: async () => {},
        onSettings: () => {},
        settingsTarget: null,
      }),
      (host) => {
        const button = host.querySelector('.model-selector');
        expect(button?.querySelector('[data-provider-brand="anthropic"]')).not.toBeNull();
        expect(button?.querySelector('.provider-mark-agent')).not.toBeNull();
      },
    );
  });

  it('exposes ACP model, effort pills, and extra options in ComposerAcpChip', async () => {
    const command = vi.fn(async (type: string, payload: Record<string, unknown> = {}) => {
      if (type === 'acp.config_options') {
        const selected = (payload['values'] as Record<string, string> | undefined) ?? {};
        return {
          ok: true,
          options: [
            {
              id: 'effort',
              name: 'Effort',
              category: 'effort',
              currentValue: selected['effort'] ?? 'medium',
              options: [
                { value: 'low', name: 'Low' },
                { value: 'medium', name: 'Medium' },
                { value: 'high', name: 'High' },
              ],
            },
            {
              id: 'model',
              name: 'Model',
              category: 'model',
              currentValue: selected['model'] ?? 'sonnet',
              options: [
                { value: 'sonnet', name: 'Sonnet' },
                { value: 'opus', name: 'Opus' },
                { value: 'haiku', name: 'Haiku' },
                { value: 'a', name: 'A' },
                { value: 'b', name: 'B' },
                { value: 'c', name: 'C' },
                { value: 'd', name: 'D' },
              ],
            },
            {
              id: 'fast_mode',
              name: 'Fast mode',
              currentValue: selected['fast_mode'] ?? 'off',
              options: [
                { value: 'off', name: 'Off' },
                { value: 'on', name: 'On' },
              ],
            },
          ],
        };
      }
      if (type === 'prefs.update') return { ok: true };
      if (type === 'prefs.get') {
        return {
          acpRuntime: {
            'claude-code': { model: 'sonnet', effort: 'high' },
          },
        };
      }
      throw new Error(`Unexpected command: ${type}`);
    });

    await withMounted(
      createElement(ComposerAcpChip, {
        agentId: 'claude-code',
        values: { model: 'sonnet', effort: 'medium' },
        command: command as EngineCommand,
      }),
      async (host) => {
        const trigger = host.querySelector<HTMLButtonElement>('.composer-acp-trigger')!;
        expect(trigger.querySelector('.composer-acp-label')?.textContent).toBe('sonnet / medium');

        await act(async () => {
          trigger.click();
        });

        // Model is ordered first even though effort came first from the agent.
        const optionNames = Array.from(document.querySelectorAll('.composer-acp-option-name')).map(
          (el) => el.textContent,
        );
        expect(optionNames).toEqual(['Model', 'Effort', 'Fast mode']);

        // Model (> 6 choices) uses <select>; Effort (3 choices) uses pill buttons.
        expect(document.querySelector('select[aria-label="Model"]')).not.toBeNull();
        const highPill = Array.from(
          document.querySelectorAll<HTMLButtonElement>('fieldset[aria-label="Effort"] button'),
        ).find((btn) => btn.textContent === 'High');
        expect(highPill).toBeDefined();

        await act(async () => {
          highPill!.click();
        });

        expect(command).toHaveBeenCalledWith(
          'prefs.update',
          { acpRuntime: { 'claude-code': { model: 'sonnet', effort: 'high' } } },
          ['key.operation_result'],
        );
        expect(document.querySelector('.composer-acp-reset')).not.toBeNull();
      },
    );
  });

  it('shows ACP permission modes, risk badges, and WrongStack YOLO levels in ComposerAccessChip', async () => {
    const command = vi.fn(async (type: string, payload: Record<string, unknown> = {}) => {
      if (type === 'acp.mode') {
        return {
          ok: true,
          modes: [
            {
              id: 'mode',
              name: 'Permission mode',
              currentValue: payload['value'] ?? 'default',
              options: [
                { value: 'default', name: 'Manual' },
                { value: 'acceptEdits', name: 'Accept edits' },
                { value: 'bypassPermissions', name: 'Bypass permissions' },
              ],
              selectableValues: ['default', 'acceptEdits', 'bypassPermissions'],
            },
          ],
        };
      }
      if (type === 'prefs.update') return { ok: true };
      throw new Error(`Unexpected command: ${type}`);
    });

    await withMounted(
      createElement(ComposerAccessChip, {
        prefs: { yolo: false, yoloPlus: false },
        command: command as EngineCommand,
        disabled: false,
        acpAgentId: 'claude-code',
        sessionId: 'sess-1',
        connected: true,
      }),
      async (host) => {
        const access = host.querySelector<HTMLDivElement>('.composer-access')!;
        const trigger = access.querySelector<HTMLButtonElement>('.composer-access-trigger')!;
        expect(access.dataset['risk']).toBe('unknown');
        expect(access.querySelector('.composer-access-mode')?.textContent).toContain(
          'agent mode not read',
        );

        await act(async () => {
          trigger.click();
        });

        const panel = document.querySelector<HTMLElement>('.composer-access-panel')!;
        expect(access.dataset['risk']).toBe('none');
        expect(access.querySelector('.composer-access-mode')?.textContent).toBe('· Manual');
        expect(panel.textContent).toContain('Fewer prompts');
        expect(panel.textContent).toContain('Skips prompts');

        const bypassBtn = Array.from(
          panel.querySelectorAll<HTMLButtonElement>('.composer-access-mode-option'),
        ).find((btn) => btn.textContent?.includes('Bypass permissions'));
        expect(bypassBtn).toBeDefined();

        await act(async () => {
          bypassBtn!.click();
        });

        expect(access.dataset['risk']).toBe('danger');
        expect(access.querySelector('.composer-access-mode')?.textContent).toBe(
          '· Bypass permissions',
        );

        const yoloBtn = Array.from(
          panel.querySelectorAll<HTMLButtonElement>('.composer-access-option'),
        ).find((btn) => btn.textContent?.includes('YOLO+'));
        await act(async () => {
          yoloBtn!.click();
        });
        expect(command).toHaveBeenCalledWith('prefs.update', { yolo: true, yoloPlus: true }, [
          'key.operation_result',
        ]);
      },
    );
    await withMounted(
      createElement(ComposerAccessChip, {
        prefs: { yolo: false, yoloPlus: false },
        command: command as EngineCommand,
        disabled: false,
        acpAgentId: 'codex-cli',
        sessionId: 'sess-live',
        connected: true,
        liveAcpMode: {
          ok: true,
          agentId: 'codex-cli',
          sessionId: 'sess-live',
          modes: [
            {
              id: 'mode',
              name: 'Session mode',
              currentValue: 'agent',
              options: [{ value: 'agent', name: 'Agent' }],
              selectableValues: ['agent'],
            },
            {
              id: 'collaboration_mode',
              name: 'Collaboration mode',
              currentValue: 'plan',
              options: [
                { value: 'default', name: 'Default' },
                { value: 'plan', name: 'Plan' },
              ],
              selectableValues: ['default', 'plan'],
            },
          ],
        },
      }),
      async (host) => {
        const access = host.querySelector<HTMLDivElement>('.composer-access')!;
        expect(access.querySelector('.composer-access-mode')?.textContent).toBe('· Agent · Plan');
      },
    );
  });
});
