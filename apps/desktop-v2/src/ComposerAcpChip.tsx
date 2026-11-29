import type {
  AcpRuntimeOption,
  AcpRuntimeOptionsResult,
  AcpRuntimeSelections,
  AcpRuntimeValues,
} from '@wrongstack/contracts/types/acp-runtime';
import { acpAgentName } from '@wrongstack/contracts/types/agent-identity';
import {
  isEffortOption,
  isModelOption,
  useAcpRuntime,
} from '@wrongstack/project-surfaces/ui/use-acp-runtime';
import { Brain, ChevronDown, Cpu, LoaderCircle, RefreshCw, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { useDesktopText } from './desktop-i18n';
import type { EngineCommand } from './engine-operations';
import { Button, Popover, PopoverContent, PopoverTrigger } from './ui';

/** A choice list short enough to show as pill buttons instead of a select. */
const BUTTONS_UP_TO = 6;

function OptionChoices({
  option,
  value,
  disabled,
  onPick,
}: {
  option: AcpRuntimeOption;
  value: string;
  disabled: boolean;
  onPick: (value: string) => void;
}) {
  if (option.options.length > 1 && option.options.length <= BUTTONS_UP_TO) {
    return (
      <fieldset className="composer-acp-pills" aria-label={option.name}>
        {option.options.map((choice) => {
          const active = choice.value === value;
          return (
            <button
              key={choice.value}
              type="button"
              data-ds="true"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => {
                if (!active) onPick(choice.value);
              }}
            >
              {choice.name}
            </button>
          );
        })}
      </fieldset>
    );
  }
  return (
    <select
      aria-label={option.name}
      disabled={disabled}
      value={value}
      onChange={(event) => onPick(event.target.value)}
    >
      {!option.options.some((choice) => choice.value === value) && (
        <option value={value} disabled>
          {value}
        </option>
      )}
      {option.options.map((choice) => (
        <option key={choice.value} value={choice.value}>
          {choice.name}
        </option>
      ))}
    </select>
  );
}

/**
 * An ACP session's own model, effort, and other runtime options, right beside the model chip
 * (matching the WebUI's ComposerAcpChip). Values apply on the agent's next turn.
 */
export function ComposerAcpChip({
  agentId,
  values,
  allValues,
  command,
  disabled = false,
}: {
  agentId: string;
  values?: AcpRuntimeValues | undefined;
  allValues?: AcpRuntimeSelections | undefined;
  command: EngineCommand;
  disabled?: boolean | undefined;
}) {
  const { t } = useDesktopText();
  const [open, setOpen] = useState(false);
  const runtime = useAcpRuntime({
    agentId,
    values,
    request: async (id, selected, skipUnavailable) => {
      const result = await command(
        'acp.config_options',
        { agentId: id, values: selected, ...(skipUnavailable ? { skipUnavailable } : {}) },
        ['acp.config_options'],
        { timeoutMs: 100_000 },
      );
      if (result['ok'] !== true)
        throw Error(String(result['error'] ?? 'ACP settings request failed.'));
      return result as unknown as AcpRuntimeOptionsResult;
    },
    onChange: async (nextValues) => {
      const next: AcpRuntimeSelections = { ...allValues, [agentId]: nextValues };
      await command('prefs.update', { acpRuntime: next }, ['key.operation_result']);
      const actual = await command('prefs.get', {}, ['prefs.updated']);
      if (JSON.stringify(actual['acpRuntime']) !== JSON.stringify(next))
        throw Error(t('modelControls.notConfirmed'));
    },
  });
  const { result, busy, saving, error, summary, pendingValues } = runtime;
  const options = result?.options ?? [];
  const ordered = [
    ...options.filter(isModelOption),
    ...options.filter(isEffortOption),
    ...options.filter((option) => !isModelOption(option) && !isEffortOption(option)),
  ];
  const agentName = acpAgentName(agentId);
  const label = summary || t('composerAcp.default');

  return (
    <div className="composer-acp">
      <Popover
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (nextOpen && !result && !busy) {
            void runtime.load(values ?? {}, false);
          }
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            data-ds="true"
            className="composer-acp-trigger"
            title={t('composerAcp.title', { agent: agentName })}
            aria-label={t('composerAcp.title', { agent: agentName })}
          >
            <Brain size={13} aria-hidden="true" />
            <span className="composer-acp-label">{label}</span>
            {saving ? (
              <LoaderCircle size={12} className="spin" aria-hidden="true" />
            ) : (
              <ChevronDown size={11} aria-hidden="true" className="composer-acp-chevron" />
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          sideOffset={8}
          className="composer-acp-panel w-[340px] max-w-[min(340px,var(--radix-popover-content-available-width,calc(100vw-20px)))] max-h-[min(460px,var(--radix-popover-content-available-height,55dvh))] p-3"
          aria-label={t('composerAcp.title', { agent: agentName })}
          aria-busy={busy}
        >
          <header className="composer-acp-header">
            <span className="composer-acp-title">
              <Cpu size={13} aria-hidden="true" />
              {agentName}
            </span>
            <small>{t('composerAcp.hint')}</small>
          </header>
          {busy && !result && (
            <p role="status" className="composer-acp-status">
              <LoaderCircle size={13} className="spin" aria-hidden="true" />
              {t('composerAcp.loading')}
            </p>
          )}
          {ordered.map((option) => (
            <div key={option.id} className="composer-acp-option" title={option.description}>
              <span className="composer-acp-option-name">{option.name}</span>
              <OptionChoices
                option={option}
                value={
                  pendingValues?.[option.id] ??
                  result?.unavailableValues?.[option.id] ??
                  option.currentValue
                }
                disabled={disabled || busy}
                onPick={(value) => runtime.applySelection(option, value)}
              />
            </div>
          ))}
          {result && options.length === 0 && (
            <p className="composer-acp-empty">{t('composerAcp.unsupported')}</p>
          )}
          {error && (
            <div className="flex flex-col items-start gap-2">
              <p role="alert" className="composer-acp-error">
                {error}
              </p>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                disabled={disabled || busy}
                onClick={() => void runtime.load(values ?? {}, false)}
              >
                <RefreshCw size={12} aria-hidden="true" />
                {t('mission.refresh')}
              </Button>
            </div>
          )}
          {result && Object.keys(values ?? {}).length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="composer-acp-reset justify-self-start"
              disabled={disabled || busy}
              onClick={() => void runtime.load({}, true)}
            >
              <RotateCcw size={12} aria-hidden="true" />
              {t('composerAcp.defaults')}
            </Button>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
