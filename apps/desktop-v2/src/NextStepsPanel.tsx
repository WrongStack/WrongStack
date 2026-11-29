import type { ParsedNextStep } from '@wrongstack/webui-protocol';
import {
  ArrowRight,
  ArrowUp,
  ChevronDown,
  Lightbulb,
  MousePointerClick,
  PencilLine,
  Plus,
  Timer,
} from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useDesktopText } from './desktop-i18n';
import './next-steps.css';

/**
 * Suggestions come only from the engine's completed turn, never generated locally. As in the
 * WebUI, chosen steps and an optional message of your own are sent together in one click, or
 * added to the draft to edit first. Each choice is a labelled checkbox: its index badge is the
 * checkbox itself, so the step text stays the control's exact name and the whole row toggles it.
 */
export function NextStepsPanel({
  steps,
  onAdd,
  onSend,
  sending = false,
}: {
  steps: readonly ParsedNextStep[];
  onAdd: (text: string) => void;
  /** Sends the text as the next prompt; resolves false when it was not sent. */
  onSend?: ((text: string) => Promise<boolean>) | undefined;
  sending?: boolean | undefined;
}) {
  const { t } = useDesktopText();
  const [selected, setSelected] = useState<number[]>([]);
  const [message, setMessage] = useState('');
  const messageId = useId();
  useEffect(() => {
    setSelected([]);
    setMessage('');
  }, [steps]);
  const chosen = steps.filter((step) => selected.includes(step.index)).map((step) => step.text);
  const batch = message.trim() ? [...chosen, message.trim()] : chosen;
  return (
    <details className="next-steps-panel" open>
      <summary>
        <span className="next-steps-emblem" aria-hidden="true">
          <Lightbulb size={12} />
        </span>
        <span className="next-steps-title">{t('nextSteps.title')}</span>
        <span className="next-steps-hint">{t('nextSteps.hint')}</span>
        <small className="next-steps-count">{steps.length}</small>
        <ChevronDown className="next-steps-chevron" size={14} aria-hidden="true" />
      </summary>
      <div className="next-steps-list">
        {steps.map((step) => (
          <div key={step.index} className="next-step-row">
            <label className="next-step">
              <input
                type="checkbox"
                data-index={step.index}
                checked={selected.includes(step.index)}
                onChange={(event) =>
                  setSelected((old) =>
                    event.target.checked
                      ? [...old, step.index]
                      : old.filter((id) => id !== step.index),
                  )
                }
              />
              <ArrowRight className="next-step-arrow" size={14} aria-hidden="true" />
              <span className="next-step-text">{step.text}</span>
              <MousePointerClick className="next-step-click" size={14} aria-hidden="true" />
            </label>
            {step.auto && (
              <span className="next-step-auto">
                <Timer size={12} aria-hidden="true" /> {t('nextSteps.auto')}
              </span>
            )}
          </div>
        ))}
      </div>
      <div className="next-steps-footer">
        {onSend && (
          <div className="next-steps-message">
            <label className="next-steps-message-label" htmlFor={messageId}>
              <PencilLine size={14} aria-hidden="true" /> {t('nextSteps.message')}
            </label>
            <textarea
              id={messageId}
              rows={3}
              value={message}
              placeholder={t('nextSteps.placeholder')}
              onChange={(event) => setMessage(event.target.value)}
            />
          </div>
        )}
        <div className="next-steps-actions">
          <button
            type="button"
            className="button secondary small"
            disabled={!batch.length}
            onClick={() => {
              onAdd(batch.join('\n'));
              setSelected([]);
              setMessage('');
            }}
          >
            <Plus size={13} /> {t('nextSteps.add')}
          </button>
          {onSend && (
            <button
              type="button"
              className="button primary small"
              disabled={!batch.length || sending}
              onClick={() =>
                void onSend(batch.join('\n')).then((sent) => {
                  if (!sent) return;
                  setSelected([]);
                  setMessage('');
                })
              }
            >
              <ArrowUp size={13} />{' '}
              {t(batch.length === 1 ? 'nextSteps.sendOne' : 'nextSteps.sendMany', {
                count: batch.length,
              })}
            </button>
          )}
        </div>
      </div>
    </details>
  );
}
