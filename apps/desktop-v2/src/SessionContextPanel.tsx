import { Gauge, LoaderCircle, RefreshCw, X } from 'lucide-react';
import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import { ContextComposition } from './ContextComposition';
import { ContextEditorDialog } from './ContextEditorDialog';
import { ContextModes } from './ContextModes';
import { ContextResidency } from './ContextResidency';
import { ContextUsageSummary } from './ContextUsageSummary';
import { type CompactionOutcome, compactionOutcome, reductionLabels } from './compaction-outcome';
import type { ContextUsage } from './context-usage';
import { useDesktopText } from './desktop-i18n';
import type { EngineCommand } from './engine-operations';
import { contentText, entries, record } from './engine-values';
import { MarkdownContent } from './MarkdownContent';
import { Modal } from './Modal';
import type { MemoryContext, MemoryInjectorRun } from './memory-injections';
import { SessionMemoryInjections } from './SessionMemoryInjections';
import './composer-dialog.css';
import { displayLocale } from './display-dates';

export function SessionContextPanel({
  command,
  running,
  usage,
  systemPromptInfo,
  maxContext = usage?.max ?? 0,
  initialAction,
  onClose,
  memoryRuns = [],
  memoryContext = null,
}: {
  command: EngineCommand;
  running: boolean;
  /** The model's context window; the reported usage's window when not given. */
  maxContext?: number;
  initialAction?: 'compact' | 'compact-aggressive' | 'repair' | 'clear' | undefined;
  onClose: () => void;
  /** SAGE injector runs and the latest request's memories, as the engine reported them. */
  memoryRuns?: MemoryInjectorRun[] | undefined;
  memoryContext?: MemoryContext | null | undefined;
  /** The usage the engine reported live, shown before the estimated breakdown loads. */
  usage?: ContextUsage | undefined;
  systemPromptInfo?: object | undefined;
}) {
  const { t } = useDesktopText();
  const [snapshot, setSnapshot] = useState<Record<string, unknown> | null>(null),
    [instructions, setInstructions] = useState<string | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [confirmClear, setConfirmClear] = useState(initialAction === 'clear'),
    [compaction, setCompaction] = useState<CompactionOutcome | null>(null),
    [editing, setEditing] = useState(false);
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const revision = ++request.current;
    setLoading(true);
    setError('');
    try {
      const reply = await command('context.debug', {}, ['context.debug']);
      if (request.current === revision) setSnapshot(reply);
    } catch (error) {
      if (request.current === revision) throw error;
    } finally {
      if (request.current === revision) setLoading(false);
    }
  }, [command]);
  const mutate = useCallback(
    async (action: 'compact' | 'compact-aggressive' | 'repair' | 'clear') => {
      if (running) {
        setError(t('contextPanel.waitTurn'));
        return;
      }
      setBusy(true);
      setError('');
      setNotice('');
      setCompaction(null);
      try {
        // A compaction answers with its report first; a refusal arrives as an operation result.
        const compacting = action.startsWith('compact');
        const result = await command(
          compacting ? 'context.compact' : `context.${action}`,
          action === 'compact-aggressive' ? { aggressive: true } : {},
          compacting ? ['context.compacted', 'key.operation_result'] : ['key.operation_result'],
          { timeoutMs: 120000 },
        );
        const outcome = compacting ? compactionOutcome(result) : null;
        setCompaction(outcome);
        // A compaction's result section and the live summary already state what it saved; a
        // notice repeating it made the dialog say the same thing three times.
        setNotice(outcome ? '' : String(result['message'] ?? t('contextPanel.done')));
        setConfirmClear(false);
        await refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    },
    [command, refresh, running, t],
  );
  useEffect(() => {
    setInstructions(null);
    void refresh().catch((e) => setError(String(e instanceof Error ? e.message : e)));
    return () => {
      request.current++;
    };
  }, [refresh, systemPromptInfo]);
  useEffect(() => {
    if (initialAction && initialAction !== 'clear') void mutate(initialAction);
  }, []);
  const tools = record(snapshot?.['tools']),
    messages = record(snapshot?.['messages']),
    total = Number(snapshot?.['total'] ?? 0);
  const agentOwned = snapshot?.['agentOwned'] === true;
  if (editing)
    return (
      <ContextEditorDialog
        command={command}
        running={running}
        onClose={() => setEditing(false)}
        onApplied={() => void refresh().catch((e) => setError(String(e)))}
      />
    );
  return (
    <Modal
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className="composer-dialog resource-dialog context-inspector">
        <header>
          <div>
            <span className="eyebrow">{t('contextPanel.eyebrow')}</span>
            <h2 id="dialog-title">
              <Gauge size={20} /> {t('contextPanel.title')}
            </h2>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label={t('contextPanel.close')}
            disabled={busy}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>
        <div className="context-inspector-body">
          <p>{t('contextPanel.body')}</p>
          {error && (
            <p className="composer-error" role="alert">
              {error}
            </p>
          )}
          {compaction && (
            <section className="compaction-outcome" aria-label={t('contextPanel.result')}>
              {compaction.request && (
                <p>
                  {t('contextPanel.fullRequest', {
                    before: compaction.request.before.toLocaleString(displayLocale()),
                    after: compaction.request.after.toLocaleString(displayLocale()),
                  })}
                </p>
              )}
              {compaction.reductions.length > 0 ? (
                <ul>
                  {compaction.reductions.map((reduction) => (
                    <li key={reduction.phase}>
                      {t('contextPanel.reduction', {
                        label: t(`contextPanel.phase.${reduction.phase}`, {
                          defaultValue: reductionLabels[reduction.phase] ?? reduction.phase,
                        }),
                        saved: reduction.saved.toLocaleString(displayLocale()),
                      })}
                    </li>
                  ))}
                </ul>
              ) : (
                compaction.saved === 0 && <p>{t('contextPanel.nothing')}</p>
              )}
              {compaction.quality && !compaction.quality.ok && (
                <p role="alert">
                  {t('contextPanel.qualityFlag', { issues: compaction.quality.issues.join('; ') })}
                </p>
              )}
              {compaction.digest && (
                <details>
                  <summary>{t('contextPanel.digest')}</summary>
                  <pre>{compaction.digest}</pre>
                  {compaction.digestTruncated && <small>{t('contextPanel.digestShort')}</small>}
                </details>
              )}
            </section>
          )}
          {notice && (
            <p className="composer-notice" role="status">
              {notice}
            </p>
          )}
          {usage && (loading || !snapshot) && <ContextUsageSummary usage={usage} />}
          {loading ? (
            <p role="status">
              <LoaderCircle size={14} className="spin" /> {t('contextPanel.reading')}
            </p>
          ) : !snapshot ? (
            <p>{t('contextPanel.unavailable')}</p>
          ) : (
            <>
              {agentOwned ? (
                <p>{t('activity:ctxDash.agentOwnedComposition')}</p>
              ) : (
                <ContextComposition
                  total={total}
                  max={maxContext}
                  mode={String(snapshot['mode'] ?? t('contextPanel.defaultMode'))}
                  system={Number(snapshot['systemPrompt'] ?? 0)}
                  tools={Number(tools['total'] ?? 0)}
                  messages={Number(messages['total'] ?? 0)}
                />
              )}
              {usage && <ContextUsageSummary usage={usage} />}
              {!agentOwned && (
                <details>
                  <summary>
                    {t('contextPanel.section.tools')} · {String(tools['count'] ?? 0)}
                  </summary>
                  <div className="context-entries">
                    {entries(tools['breakdown']).map((tool, i, all) => (
                      <div key={i} style={shareOf(tool, all)}>
                        <span>{String(tool['name'] ?? t('contextPanel.toolFallback'))}</span>
                        <strong>
                          ~
                          {Number(tool['tokens'] ?? tool['total'] ?? 0).toLocaleString(
                            displayLocale(),
                          )}
                        </strong>
                      </div>
                    ))}
                  </div>
                </details>
              )}
              <details>
                <summary>
                  {t('contextPanel.section.messages')} · {String(messages['count'] ?? 0)}
                </summary>
                <div className="context-entries">
                  {entries(messages['breakdown']).map((message, i, all) => (
                    <div
                      key={i}
                      style={shareOf(message, all)}
                      data-role={String(message['role'] ?? '')}
                    >
                      <span>
                        <small>
                          {String(message['role'] ?? t('contextPanel.messageFallback'))}
                        </small>{' '}
                        {String(message['preview'] ?? '')}
                      </span>
                      <strong>
                        ~{Number(message['tokens'] ?? 0).toLocaleString(displayLocale())}
                      </strong>
                    </div>
                  ))}
                </div>
              </details>
              {!agentOwned && (
                <ContextResidency
                  residency={snapshot['residency']}
                  retention={snapshot['retention']}
                />
              )}
              <ContextModes command={command} onChanged={() => void refresh()} />
              <section className="context-instruction-actions">
                {!agentOwned && (
                  <button
                    type="button"
                    className="button secondary"
                    disabled={busy}
                    onClick={() => {
                      setBusy(true);
                      setError('');
                      void command('context.editor.open', { includeReadonlyContent: true }, [
                        'context.editor.snapshot',
                      ])
                        .then((result) =>
                          setInstructions(
                            contentText(record(result['readonlyContent'])['systemPrompt']),
                          ),
                        )
                        .catch((e) => setError(String(e instanceof Error ? e.message : e)))
                        .finally(() => setBusy(false));
                    }}
                  >
                    {t('contextPanel.readInstructions')}
                  </button>
                )}
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={() => setEditing(true)}
                >
                  {t('contextPanel.edit')}
                </button>
                {!agentOwned && instructions !== null && (
                  <div className="context-instructions">
                    <MarkdownContent text={instructions || t('contextPanel.noInstructions')} />
                  </div>
                )}
              </section>
            </>
          )}
          <SessionMemoryInjections runs={memoryRuns} context={memoryContext} />
        </div>
        <footer>
          <button
            type="button"
            className="button secondary"
            disabled={busy || loading}
            onClick={() => void refresh().catch((e) => setError(String(e)))}
          >
            <RefreshCw size={13} /> {t('contextPanel.refresh')}
          </button>
          <button
            type="button"
            className="button secondary"
            disabled={busy || running}
            onClick={() => void mutate('repair')}
          >
            {t('contextPanel.repair')}
          </button>
          <button
            type="button"
            className="button secondary"
            disabled={busy || running}
            onClick={() => void mutate('compact')}
          >
            {t('contextPanel.compact')}
          </button>
          <button
            type="button"
            className="button secondary"
            disabled={busy || running}
            onClick={() => void mutate('compact-aggressive')}
          >
            {t('contextPanel.compactAggressive')}
          </button>
          <button
            type="button"
            className="button secondary context-clear-action"
            disabled={busy || running}
            onClick={() => setConfirmClear(true)}
          >
            {t('contextPanel.clear')}
          </button>
        </footer>
        {confirmClear && (
          <div className="context-clear-confirm">
            <h3>{t('contextPanel.clearTitle')}</h3>
            <p>{t('contextPanel.clearBody')}</p>
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => setConfirmClear(false)}
            >
              {t('contextPanel.keep')}
            </button>
            <button
              type="button"
              className="button primary"
              disabled={busy || running}
              onClick={() => void mutate('clear')}
            >
              {t('contextPanel.confirmClear')}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** A breakdown row's tokens as a share of the largest row, for the bar drawn under it. */
function shareOf(row: Record<string, unknown>, all: Record<string, unknown>[]): CSSProperties {
  const tokens = (item: Record<string, unknown>) => Number(item['tokens'] ?? item['total'] ?? 0);
  const largest = Math.max(1, ...all.map(tokens));
  return { '--share-ratio': (tokens(row) / largest).toFixed(3) } as CSSProperties;
}
