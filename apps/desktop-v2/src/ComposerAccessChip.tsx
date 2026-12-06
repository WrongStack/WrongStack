import type { AcpNativeModeSelector } from '@wrongstack/contracts/types/acp-runtime';
import { acpAgentName } from '@wrongstack/contracts/types/agent-identity';
import { type AcpModeRisk, acpModeRisk } from '@wrongstack/project-surfaces/ui/acp-mode-risk';
import {
  Check,
  ChevronDown,
  LoaderCircle,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  ShieldQuestion,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useDesktopText } from './desktop-i18n';
import type { EngineCommand } from './engine-operations';
import './composer-access.css';
import { Badge, Popover, PopoverContent, PopoverTrigger, Separator } from './ui';

const LEVELS: ReadonlyArray<{
  id: 'off' | 'on' | 'plus';
  patch: { yolo: boolean; yoloPlus: boolean };
  risk?: AcpModeRisk | undefined;
}> = [
  { id: 'off', patch: { yolo: false, yoloPlus: false } },
  { id: 'on', patch: { yolo: true, yoloPlus: false }, risk: 'caution' },
  { id: 'plus', patch: { yolo: true, yoloPlus: true }, risk: 'danger' },
];

/** The worse of two risks: danger over caution over none. */
function worse(a: AcpModeRisk | undefined, b: AcpModeRisk | undefined): AcpModeRisk | undefined {
  return a === 'danger' || b === 'danger' ? 'danger' : (a ?? b);
}

/**
 * The agent's current mode: the first selector's name for the chip, the worst risk across every
 * selector (Codex has two). `undefined` while no mode has been read in this tab.
 */
function currentMode(agentId: string, modes: AcpNativeModeSelector[] | undefined) {
  if (!modes) return undefined;
  const labelFor = (selector: AcpNativeModeSelector) =>
    selector.options.find((choice) => choice.value === selector.currentValue)?.name ??
    selector.currentValue;
  const primary = modes[0];
  const secondary = modes
    .slice(1)
    .filter((s) => s.currentValue && s.currentValue !== 'default' && s.currentValue !== 'off')
    .map(labelFor)
    .filter(Boolean);
  const name = primary ? [labelFor(primary), ...secondary].filter(Boolean).join(' · ') : undefined;
  const risk = modes.reduce<AcpModeRisk | undefined>(
    (worst, each) => worse(worst, acpModeRisk(agentId, each.currentValue)),
    undefined,
  );
  return { name, risk };
}

/**
 * How freely the conversation acts, in one chip: WrongStack's approvals (Approvals on, YOLO,
 * YOLO+) and, for an ACP agent, the agent's own permission mode as last read in this tab. A
 * mode that skips the agent's prompts, or YOLO+, tints the chip red; the popover changes either.
 */
export function ComposerAccessChip({
  prefs,
  command,
  disabled,
  acpAgentId,
  sessionId,
  connected = true,
  running = false,
  liveAcpMode,
}: {
  prefs: Record<string, unknown> | undefined;
  command: EngineCommand;
  disabled: boolean;
  acpAgentId?: string | undefined;
  sessionId?: string | undefined;
  connected?: boolean | undefined;
  running?: boolean | undefined;
  /** Latest `acp.mode` engine frame (`state.results['acp.mode']`) for live mode updates. */
  liveAcpMode?: Record<string, unknown> | undefined;
}) {
  const { t } = useDesktopText();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [modesByKey, setModesByKey] = useState<Record<string, AcpNativeModeSelector[]>>({}),
    [modeBusy, setModeBusy] = useState(false),
    [modeError, setModeError] = useState('');
  const sequence = useRef(0);

  useEffect(() => {
    if (liveAcpMode?.['ok'] !== true || !Array.isArray(liveAcpMode['modes'])) return;
    const agentId = typeof liveAcpMode['agentId'] === 'string' ? liveAcpMode['agentId'] : '';
    if (!agentId) return;
    const sid =
      typeof liveAcpMode['sessionId'] === 'string' && liveAcpMode['sessionId']
        ? liveAcpMode['sessionId']
        : (sessionId ?? '');
    const key = `${sid}:${agentId}`;
    setModesByKey((prev) => ({
      ...prev,
      [key]: liveAcpMode['modes'] as AcpNativeModeSelector[],
    }));
  }, [liveAcpMode, sessionId]);

  const level = prefs?.['yoloPlus'] === true ? 'plus' : prefs?.['yolo'] === true ? 'on' : 'off';
  const current = LEVELS.find((entry) => entry.id === level) ?? LEVELS[0]!;
  const modeKey = acpAgentId ? `${sessionId ?? ''}:${acpAgentId}` : '';
  const modes = modeKey ? modesByKey[modeKey] : undefined;
  const mode = acpAgentId ? currentMode(acpAgentId, modes) : undefined;
  const risk = worse(current.risk, mode?.risk);
  // An ACP agent whose mode has not been read in this tab may be skipping its own prompts:
  // never show that as safe.
  const unknown = acpAgentId !== undefined && mode === undefined;
  const Icon =
    risk === 'danger'
      ? ShieldOff
      : risk === 'caution'
        ? ShieldAlert
        : unknown
          ? ShieldQuestion
          : ShieldCheck;

  const readModes = async (choice?: { optionId: string; value: string }) => {
    if (!acpAgentId || !sessionId || !connected) return;
    const key = `${sessionId}:${acpAgentId}`;
    const version = ++sequence.current;
    setModeBusy(true);
    setModeError('');
    try {
      const result = await command(
        'acp.mode',
        { agentId: acpAgentId, sessionId, ...choice },
        ['acp.mode'],
        { timeoutMs: 100_000 },
      );
      if (sequence.current !== version) return;
      if (result['ok'] !== true) throw Error(String(result['error'] ?? 'ACP mode request failed.'));
      const nextModes = (result['modes'] as AcpNativeModeSelector[] | undefined) ?? [];
      setModesByKey((prev) => ({ ...prev, [key]: nextModes }));
    } catch (failure) {
      if (sequence.current === version)
        setModeError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      if (sequence.current === version) setModeBusy(false);
    }
  };

  return (
    <div
      className={`composer-access level-${level}`}
      data-risk={risk ?? (unknown ? 'unknown' : 'none')}
    >
      <Popover
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (nextOpen) void readModes();
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            data-ds="true"
            className="composer-access-trigger"
            aria-label={`${t('autonomyControl.yoloLabel')}: ${t(`autonomyControl.yolo.${level}`)}`}
            title={error || t(`autonomyControl.yolo.${level}Title`)}
          >
            <Icon size={13} aria-hidden="true" />
            <span>{t(`autonomyControl.yolo.${level}`)}</span>
            {mode?.name && <span className="composer-access-mode">· {mode.name}</span>}
            {unknown && (
              <span className="composer-access-mode">· {t('composerAccess.agentModeUnread')}</span>
            )}
            <ChevronDown size={11} aria-hidden="true" className="composer-access-chevron" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          sideOffset={8}
          className="composer-access-panel w-[320px] max-w-[min(320px,var(--radix-popover-content-available-width,calc(100vw-20px)))] max-h-[min(460px,var(--radix-popover-content-available-height,55dvh))] p-2"
        >
          <section className="composer-access-section">
            <h3 className="composer-access-heading">{t('composerAccess.approvals')}</h3>
            {LEVELS.map(({ id, patch, risk: entryRisk }) => {
              const active = id === level;
              return (
                <button
                  key={id}
                  type="button"
                  data-ds="true"
                  className={`composer-access-option level-${id}`}
                  aria-pressed={active}
                  disabled={disabled || busy}
                  onClick={() => {
                    if (active) return;
                    setBusy(true);
                    setError('');
                    void command('prefs.update', patch, ['key.operation_result'])
                      .catch((failure) =>
                        setError(failure instanceof Error ? failure.message : String(failure)),
                      )
                      .finally(() => setBusy(false));
                  }}
                >
                  <span
                    className={`composer-access-dot is-${entryRisk ?? 'safe'}`}
                    aria-hidden="true"
                  />
                  <span className="composer-access-copy">
                    <strong>{t(`autonomyControl.yolo.${id}`)}</strong>
                    <small>{t(`autonomyControl.yolo.${id}Title`)}</small>
                  </span>
                  {active && (
                    <Check size={13} aria-hidden="true" className="composer-access-check" />
                  )}
                </button>
              );
            })}
            {error && (
              <p role="alert" className="composer-access-error">
                {error}
              </p>
            )}
          </section>
          {acpAgentId && (
            <>
              <Separator className="my-0.5" />
              <section className="composer-access-section" aria-busy={modeBusy}>
                <h3 className="composer-access-heading">
                  {t('composerAccess.agentMode', { agent: acpAgentName(acpAgentId) })}
                  {modeBusy && <LoaderCircle size={12} className="spin" aria-hidden="true" />}
                </h3>
                {modes?.length === 0 && !modeBusy && (
                  <p className="composer-access-empty">{t('composerAccess.agentModeNone')}</p>
                )}
                {modes?.map((selector) => {
                  const selectable = new Set(selector.selectableValues);
                  return selector.options.map((choice) => {
                    const active = choice.value === selector.currentValue;
                    const choiceRisk = acpModeRisk(acpAgentId, choice.value);
                    return (
                      <button
                        key={`${selector.id}:${choice.value}`}
                        type="button"
                        data-ds="true"
                        className="composer-access-mode-option"
                        aria-pressed={active}
                        disabled={disabled || running || modeBusy || !selectable.has(choice.value)}
                        title={
                          selectable.has(choice.value)
                            ? undefined
                            : t('composerAccess.agentModeManaged')
                        }
                        onClick={() => {
                          if (!active)
                            void readModes({ optionId: selector.id, value: choice.value });
                        }}
                      >
                        <span className="composer-access-mode-name">{choice.name}</span>
                        {choiceRisk === 'danger' && (
                          <Badge tone="danger" className="composer-access-badge is-danger">
                            {t('composerAccess.skipsPrompts')}
                          </Badge>
                        )}
                        {choiceRisk === 'caution' && (
                          <Badge tone="warning" className="composer-access-badge is-caution">
                            {t('composerAccess.fewerPrompts')}
                          </Badge>
                        )}
                        {active && (
                          <Check size={13} aria-hidden="true" className="composer-access-check" />
                        )}
                      </button>
                    );
                  });
                })}
                {modeError && (
                  <p role="alert" className="composer-access-error">
                    {modeError}
                  </p>
                )}
              </section>
            </>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
