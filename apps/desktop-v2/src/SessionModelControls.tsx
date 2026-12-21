import type { AcpRuntimeSelections } from '@wrongstack/contracts/types/acp-runtime';
import { acpAgentName, isAcpProvider } from '@wrongstack/contracts/types/agent-identity';
import { Brain, ChevronDown, Fingerprint, TriangleAlert, Zap } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AcpRuntimeSettings, AcpSessionModes } from './AcpRuntimeSettings';
import { effortNames, sessionEffort, sessionReasoning } from './composer-model';
import { useDesktopText } from './desktop-i18n';
import type { EngineCommand, EngineSend } from './engine-operations';
import type { EngineState } from './engine-state';
import { backendStream } from './engine-stream';
import { identityLabel, sessionIdentity } from './identity-model';
import { Modal } from './Modal';
import { ModelQuickSwitcher } from './ModelQuickSwitcher';
import { ProfileModelPicker } from './ProfileModelPicker';
import { ProviderMark } from './ProviderMark';
import { request } from './platform';
import { switchSessionModel } from './session-model-switch';
import { Popover, PopoverContent, PopoverTrigger } from './ui';

export function SessionModelControls({
  state,
  command,
  send,
  onSettings,
  settingsTarget,
  conversationId,
}: {
  state: EngineState;
  command: EngineCommand;
  send: EngineSend;
  onSettings: () => void;
  /** Desktop tab id. An identity change is stored for this tab's next engine start. */
  conversationId?: string | undefined;
  /** Where the session's model settings (effort, reasoning, identity, ACP) are drawn; inline when unset. */
  settingsTarget?: HTMLElement | null | undefined;
}) {
  const { t } = useDesktopText();
  // The chip opens the quick switcher; its "All models" opens the full picker.
  const [open, setOpen] = useState<'' | 'switcher' | 'all'>(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const chip = useRef<HTMLButtonElement>(null);
  // The full picker opens from the switcher, which is gone when it closes: focus the chip.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current === 'all' && !open) chip.current?.focus();
    wasOpen.current = open;
  }, [open]);
  const [supersededLeader, setSupersededLeader] = useState<unknown>(null);
  const effort = sessionEffort(state, supersededLeader === state.results['leader.effort_changed']);
  const reasoning = sessionReasoning(state);
  const identity = sessionIdentity(
    state.results['system_prompt.info'],
    state.results['prefs.updated'],
  );
  const identityHint = identity.options.find((option) => option.variant === identity.current)?.hint;
  useEffect(() => {
    if (!state.connected || state.hydrating) return;
    void send('prefs.get').catch((e) => setError(String(e instanceof Error ? e.message : e)));
    void send('system_prompt.get').catch(() => {});
  }, [state.connected, state.hydrating, state.provider, state.model, send]);
  const chooseModel = async (provider: string, model: string) => {
    if (busy) return;
    setOpen('');
    setError('');
    if (provider === state.provider && model === state.model) return;
    setBusy(true);
    try {
      await switchSessionModel(
        backendStream('profile', ''),
        command,
        provider,
        model,
        t('modelPicker.disabled'),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  const chooseEffort = async (value: string) => {
    setBusy(true);
    setError('');
    try {
      await command('prefs.update', { reasoningEffort: value }, ['key.operation_result']);
      const actual = await command('prefs.get', {}, ['prefs.updated']);
      if (actual['reasoningEffort'] !== value) throw Error(t('modelControls.effortNotConfirmed'));
      setSupersededLeader(state.results['leader.effort_changed']);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  /** A session-scoped preference, confirmed by reading the session back. */
  const chooseReasoning = async (
    key: 'reasoningMode' | 'reasoningPreserve' | 'systemPromptVariant',
    value: unknown,
  ) => {
    setBusy(true);
    setError('');
    try {
      await command('prefs.update', { [key]: value }, ['key.operation_result']);
      const actual = await command('prefs.get', {}, ['prefs.updated']);
      if (actual[key] !== value) throw Error(t('modelControls.notConfirmed'));
      if (key === 'systemPromptVariant' && conversationId && typeof value === 'string') {
        await request('session.prompt-variant', {
          id: conversationId,
          systemPromptVariant: value,
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const settingsGroup: ReactNode = (
    <div className="session-model-controls composer-setting-group">
      {settingsTarget === undefined && state.provider === 'acp' && state.sessionId && (
        <AcpSessionModes
          key={`${state.sessionId}:${state.model}`}
          agentId={state.model}
          sessionId={state.sessionId}
          connected={state.connected && !state.hydrating}
          running={state.running}
          disabled={busy}
          command={command}
          liveAcpMode={state.results['acp.mode']}
        />
      )}
      {settingsTarget === undefined && state.provider === 'acp' && (
        <AcpRuntimeSettings
          key={state.model}
          agentId={state.model}
          command={command}
          disabled={!state.connected || busy}
          values={
            (state.results['prefs.updated']?.['acpRuntime'] as AcpRuntimeSelections | undefined)?.[
              state.model
            ]
          }
          onChange={async (values) => {
            const settings = state.results['prefs.updated']?.['acpRuntime'] as
              | AcpRuntimeSelections
              | undefined;
            const next = { ...settings, [state.model]: values };
            await command('prefs.update', { acpRuntime: next }, ['key.operation_result']);
            const actual = await command('prefs.get', {}, ['prefs.updated']);
            if (JSON.stringify(actual['acpRuntime']) !== JSON.stringify(next))
              throw Error(t('modelControls.notConfirmed'));
          }}
        />
      )}
      {state.provider !== 'acp' && !effort.hidden && (
        <label
          className="composer-chip effort-control"
          title={effort.reason || t('modelControls.effortTitle')}
        >
          <Zap size={12} />
          <span className="composer-setting-name">{t('composer.settings.effort')}</span>
          <select
            aria-label={t('modelControls.effortLabel')}
            disabled={!state.connected || busy || state.needsSetup}
            value={effort.current}
            onChange={(e) => void chooseEffort(e.target.value)}
          >
            <option value="auto">
              {effort.projectEffort
                ? t('modelControls.autoEffortProject', {
                    effort: t(`options.${effort.projectEffort}`, {
                      defaultValue: effortNames[effort.projectEffort],
                    }),
                  })
                : t('modelControls.autoEffort')}
            </option>
            {effort.options.map((level) => (
              <option key={level} value={level}>
                {t(`options.${level}`, { defaultValue: effortNames[level] })}
              </option>
            ))}
          </select>
        </label>
      )}
      {state.provider !== 'acp' && reasoning && !reasoning.alwaysOn && (
        <label className="composer-chip effort-control" title={t('modelControls.reasoningTitle')}>
          <Brain size={12} />
          <span className="composer-setting-name">{t('composer.settings.reasoning')}</span>
          <select
            aria-label={t('modelControls.reasoningLabel')}
            disabled={!state.connected || busy || state.needsSetup}
            value={reasoning.mode}
            onChange={(e) => void chooseReasoning('reasoningMode', e.target.value)}
          >
            <option value="auto">{t('modelControls.reasoningAuto')}</option>
            <option value="on">{t('modelControls.reasoningOn')}</option>
            {(reasoning.canDisable || reasoning.mode === 'off') && (
              <option value="off">{t('modelControls.reasoningOff')}</option>
            )}
          </select>
        </label>
      )}
      {reasoning?.preserve === 'optional' && (
        <label className="composer-chip effort-control" title={t('modelControls.preserveTitle')}>
          <input
            type="checkbox"
            aria-label={t('modelControls.preserveLabel')}
            disabled={!state.connected || busy || state.needsSetup}
            checked={reasoning.preserveOn}
            onChange={(e) => void chooseReasoning('reasoningPreserve', e.target.checked)}
          />
          {t('modelControls.preserve')}
        </label>
      )}
      {identity.options.length > 1 && (
        <label
          className="composer-chip effort-control"
          title={
            identityHint
              ? t('modelControls.identityTitleHint', { hint: identityHint })
              : t('modelControls.identityTitle')
          }
        >
          <Fingerprint size={12} />
          <span className="composer-setting-name">{t('composer.settings.identity')}</span>
          <select
            aria-label={t('modelControls.identityLabel')}
            disabled={!state.connected || busy || state.needsSetup}
            value={identity.current}
            onChange={(e) => void chooseReasoning('systemPromptVariant', e.target.value)}
          >
            {!identity.options.some((option) => option.variant === identity.current) && (
              <option value={identity.current}>{identity.current}</option>
            )}
            {identity.options.map((option) => (
              <option key={option.variant} value={option.variant} title={option.hint}>
                {identityLabel(option, (tokens) => t('modelControls.identityTokens', { tokens }))}
              </option>
            ))}
          </select>
        </label>
      )}
      {effort.leaderEffort && (
        <small className="composer-effort-hint" title={effort.reason}>
          {t('modelControls.leader', { effort: effort.leaderEffort })}
        </small>
      )}
      {/* An icon with the sentence as its name, not a sentence wedged between the controls. */}
      {effort.unsupported && (
        <span
          className="composer-effort-warning"
          role="img"
          aria-label={t('modelControls.unsupported')}
          title={t('modelControls.unsupported')}
        >
          <TriangleAlert size={14} />
        </span>
      )}
    </div>
  );
  return (
    <div className="session-model-controls">
      <Popover
        open={open === 'switcher'}
        onOpenChange={(next) => {
          if (busy && next) return;
          if (state.needsSetup) {
            if (next) onSettings();
            return;
          }
          setError('');
          setOpen(next ? 'switcher' : '');
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            data-ds="true"
            className="composer-chip model-selector"
            aria-label={t('modelControls.choose')}
            aria-busy={busy}
            aria-disabled={busy}
            disabled={!state.connected}
            title={t('modelControls.title', { provider: state.provider, model: state.model })}
            ref={chip}
          >
            {state.provider && !state.needsSetup ? (
              <ProviderMark
                size="sm"
                provider={state.provider}
                agent={isAcpProvider(state.provider)}
                model={state.model}
              />
            ) : (
              <span className={`status-dot ${state.connected ? 'running' : 'starting'}`} />
            )}
            <span>
              {state.needsSetup
                ? t('modelControls.connect')
                : isAcpProvider(state.provider) && state.model
                  ? acpAgentName(state.model)
                  : state.model || t('modelControls.connecting')}
            </span>
            <ChevronDown size={11} className="model-selector-chevron" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          sideOffset={8}
          aria-label={t('switcher.label')}
          className="model-switcher p-0"
        >
          <ModelQuickSwitcher
            session={state}
            onSessionPick={chooseModel}
            onAllModels={() => setOpen('all')}
            onSettings={() => {
              setOpen('');
              onSettings();
            }}
          />
        </PopoverContent>
      </Popover>
      {/* Undefined: no popover, draw inline. Null: the popover's slot has not mounted yet, so
          draw nothing rather than mount the group twice (ACP mode reads would run twice). */}
      {settingsTarget === undefined
        ? settingsGroup
        : settingsTarget && createPortal(settingsGroup, settingsTarget)}
      {!open && error && (
        <p className="composer-error" role="alert">
          {error}
        </p>
      )}
      {open === 'all' && (
        <Modal
          onClose={() => {
            if (!busy) setOpen('');
          }}
        >
          <ProfileModelPicker
            session={state}
            onSessionPick={chooseModel}
            onBusy={setBusy}
            onClose={() => setOpen('')}
            onSettings={() => {
              setOpen('');
              onSettings();
            }}
          />
        </Modal>
      )}
    </div>
  );
}
