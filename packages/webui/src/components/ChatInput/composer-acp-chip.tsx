import type { AcpRuntimeOption } from '@wrongstack/contracts/types/acp-runtime';
import { acpAgentName } from '@wrongstack/contracts/types/agent-identity';
import {
  isEffortOption,
  isModelOption,
  useAcpRuntime,
} from '@wrongstack/project-surfaces/ui/use-acp-runtime';
import { Brain, ChevronDown, Cpu, LoaderCircle, RefreshCw, RotateCcw, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppTranslation } from '@/i18n';
import { requestAcpRuntime, saveSessionAcpRuntime } from '@/lib/acp-runtime';
import { cn } from '@/lib/utils';
import { getWSClient } from '@/lib/ws-client';
import { useLocalPrefs } from '@/stores/local-prefs';
import { ChipPanel } from './chip-panel';
import { useComposerPopover } from './use-composer-popover';

/** A choice list short enough to show as buttons instead of a select. */
const BUTTONS_UP_TO = 6;
/** Show an inline search filter when an ACP agent advertises a large model catalog (e.g. OpenCode's 429 models). */
const FILTER_ABOVE = 15;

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
  const [filter, setFilter] = useState('');
  const searchable = option.options.length > FILTER_ABOVE;
  const filteredOptions = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!searchable || !q) return option.options;
    return option.options.filter(
      (choice) => choice.name.toLowerCase().includes(q) || choice.value.toLowerCase().includes(q),
    );
  }, [filter, option.options, searchable]);

  if (option.options.length > 1 && option.options.length <= BUTTONS_UP_TO)
    return (
      <fieldset className="m-0 flex flex-wrap gap-1 border-0 p-0" aria-label={option.name}>
        {option.options.map((choice) => {
          const active = choice.value === value;
          return (
            <button
              key={choice.value}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => {
                if (!active) onPick(choice.value);
              }}
              className={cn(
                'border px-2 py-1 text-[11px] transition-colors disabled:opacity-60',
                active
                  ? 'border-primary bg-primary/15 font-medium text-foreground'
                  : 'border-border/60 text-muted-foreground hover:border-border hover:text-foreground',
              )}
            >
              {choice.name}
            </button>
          );
        })}
      </fieldset>
    );

  const visibleHasValue = filteredOptions.some((choice) => choice.value === value);
  const currentChoice = option.options.find((choice) => choice.value === value);
  return (
    <div className="grid min-w-0 gap-1">
      {searchable && (
        <div className="flex items-center gap-1.5 border border-border/60 bg-background/80 px-2 py-1 text-[11px] focus-within:border-primary">
          <Search className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder={`Filter ${option.options.length} ${option.name.toLowerCase()}…`}
            aria-label={`Filter ${option.name}`}
            className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
          />
          {filter.trim() && (
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
              {filteredOptions.length}/{option.options.length}
            </span>
          )}
        </div>
      )}
      <select
        aria-label={option.name}
        disabled={disabled}
        value={value}
        onChange={(event) => onPick(event.target.value)}
        className="w-full min-w-0 border border-border bg-background px-2 py-1 text-xs text-foreground outline-none focus:border-primary"
      >
        {!visibleHasValue && (
          <option value={value} disabled={!currentChoice}>
            {currentChoice?.name ?? value}
          </option>
        )}
        {filteredOptions.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * An ACP session's own model and effort, next to the model chip: the chip says what the agent
 * will run ("opus · high"), the popover sets it. Values apply on the agent's next turn; the
 * agent's permission mode lives on the permission chip.
 */
export function ComposerAcpChip({
  agentId,
  inline = false,
}: {
  agentId: string;
  /** Inside the phone's Run settings dialog: the panel opens under the chip. */
  inline?: boolean | undefined;
}) {
  const { t } = useAppTranslation();
  const settings = useLocalPrefs((s) => s.acpRuntime);
  const sessionId = useLocalPrefs((s) => s.activeSessionId);
  const { open, setOpen, anchorRef, panelRef } = useComposerPopover();
  const runtime = useAcpRuntime({
    agentId,
    scopeId: sessionId,
    values: settings?.[agentId],
    request: requestAcpRuntime,
    onChange: async (values) => {
      const next = { ...settings, [agentId]: values };
      await saveSessionAcpRuntime(next, sessionId);
      const prefs = useLocalPrefs.getState();
      if (prefs.activeSessionId === sessionId) prefs.set({ acpRuntime: next });
    },
  });
  const { result, busy, saving, error, summary, pendingValues } = runtime;
  // Quietly prefetch the selected ACP agent's model/effort options once per (session, agent)
  // while connected, so the chip displays the real model and opens instantaneously.
  const prefetchedKeyRef = useRef<string | null>(null);
  const prefetchKey = `${sessionId ?? ''}:${agentId}`;
  useEffect(() => {
    if (prefetchedKeyRef.current === prefetchKey) return;
    if (result || busy) return;
    if (getWSClient().status.state !== 'open') return;
    prefetchedKeyRef.current = prefetchKey;
    void runtime.load(settings?.[agentId] ?? {}, false);
  }, [agentId, busy, prefetchKey, result, runtime, settings]);
  const options = result?.options ?? [];
  const ordered = [
    ...options.filter(isModelOption),
    ...options.filter(isEffortOption),
    ...options.filter((option) => !isModelOption(option) && !isEffortOption(option)),
  ];
  const unavailable = Object.entries(result?.unavailableValues ?? {});
  const hasSaved = Object.keys(settings?.[agentId] ?? {}).length > 0;
  const label = summary || t('chat:composerChips.acpDefault', { defaultValue: 'Agent default' });
  return (
    <span
      ref={anchorRef}
      className={cn(inline ? 'flex min-w-0 flex-col items-start' : 'inline-flex min-w-0 shrink')}
    >
      <button
        type="button"
        data-testid="composer-acp-chip"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t('chat:composerChips.acpTitle', {
          defaultValue: '{{agent}} model and effort',
          agent: acpAgentName(agentId),
        })}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next && !result && !busy) void runtime.load(settings?.[agentId] ?? {}, false);
        }}
        className={cn(
          'inline-flex min-w-0 max-w-[18rem] items-center gap-1.5 border border-border/50 bg-card/50 px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/30 hover:bg-accent/50 hover:text-foreground',
          open && 'border-primary/40 bg-accent/50 text-foreground',
        )}
      >
        <Brain className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 truncate">{label}</span>
        {saving ? (
          <LoaderCircle className="h-3 w-3 shrink-0 animate-spin" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-3 w-3 shrink-0 opacity-60" aria-hidden="true" />
        )}
      </button>
      {open && (
        <ChipPanel
          inline={inline}
          anchorRef={anchorRef}
          panelRef={panelRef}
          width={340}
          role="dialog"
          aria-label={t('chat:composerChips.acpTitle', {
            defaultValue: '{{agent}} model and effort',
            agent: acpAgentName(agentId),
          })}
          aria-busy={busy}
          data-testid="composer-acp-popover"
          className="grid gap-3"
        >
          <header className="grid gap-0.5">
            <span className="flex items-center justify-between gap-1.5 text-xs font-semibold">
              <span className="flex items-center gap-1.5">
                <Cpu className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                {acpAgentName(agentId)}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void runtime.load(settings?.[agentId] ?? {}, false, true)}
                title={t('activity:acp.runtimeRefresh', { defaultValue: 'Refresh' })}
                aria-label={t('activity:acp.runtimeRefresh', { defaultValue: 'Refresh' })}
                className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground disabled:opacity-50"
              >
                <RefreshCw className={cn('h-3 w-3', busy && 'animate-spin')} aria-hidden="true" />
              </button>
            </span>
            <small className="text-[11px] text-muted-foreground">
              {t('activity:acp.runtimeHint', {
                defaultValue: 'Applies on the next turn or subagent start.',
              })}
            </small>
            <small className="text-[11px] text-muted-foreground">
              {t('activity:acp.runtimePreview', {
                defaultValue:
                  'Checked in a separate agent session, not read from the running turn.',
              })}
            </small>
            {hasSaved && unavailable.length === 0 && (
              <small className="text-[11px] text-muted-foreground">
                {t('activity:acp.runtimeSavedNext', { defaultValue: 'Saved for the next turn' })}
              </small>
            )}
          </header>
          {busy && !result && (
            <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
              <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              {t('activity:acp.runtimeLoading', { defaultValue: 'Reading agent settings…' })}
            </p>
          )}
          {ordered.map((option) => (
            <div key={option.id} className="grid min-w-0 gap-1.5" title={option.description}>
              <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                {option.name}
              </span>
              <OptionChoices
                option={option}
                value={
                  pendingValues?.[option.id] ??
                  result?.unavailableValues?.[option.id] ??
                  option.currentValue
                }
                disabled={busy}
                onPick={(value) => runtime.applySelection(option, value)}
              />
            </div>
          ))}
          {result && options.length === 0 && (
            <p className="text-xs text-muted-foreground">
              {t('activity:acp.runtimeUnsupported', {
                defaultValue: 'This agent does not expose model or effort settings through ACP.',
              })}
            </p>
          )}
          {unavailable.length > 0 && (
            <ul className="grid gap-0.5 text-[11px] text-muted-foreground">
              {unavailable.map(([id, value]) => (
                <li key={id} className="break-all">
                  {t('activity:acp.runtimeUnavailableValue', {
                    defaultValue: 'Saved value unavailable:',
                  })}{' '}
                  {result?.options.find((option) => option.id === id)?.name ?? id} = {value}
                </li>
              ))}
            </ul>
          )}
          {error && (
            <div role="alert" className="grid gap-1.5 text-xs text-destructive">
              <p>{error}</p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void runtime.load(settings?.[agentId] ?? {}, false, true)}
                className="inline-flex items-center gap-1 justify-self-start rounded border border-destructive/40 px-2 py-0.5 text-[11px] text-destructive transition-colors hover:bg-destructive/10 disabled:opacity-50"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                {t('activity:acp.runtimeRefresh', { defaultValue: 'Refresh' })}
              </button>
            </div>
          )}
          {result && hasSaved && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runtime.load({}, true)}
              className="inline-flex items-center gap-1.5 justify-self-start text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-60"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              {t('activity:acp.runtimeDefaults', { defaultValue: 'Use defaults' })}
            </button>
          )}
        </ChipPanel>
      )}
    </span>
  );
}
