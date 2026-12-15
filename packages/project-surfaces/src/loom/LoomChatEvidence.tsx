import { displayDecimal, useAppTranslation } from '../lib/i18n';
import { Button } from '../ui/button';
import type { LoomChatRun } from './loom-chat-wire';

export function LoomChatEvidence({
  run,
  onContinue,
  disabled,
}: {
  run: LoomChatRun;
  onContinue?: ((text: string) => void) | undefined;
  disabled: boolean;
}) {
  const { t } = useAppTranslation('common');
  const agent = run.startedBy === 'agent';
  const terminal = ['success', 'failure', 'cancelled'].includes(run.status);
  const checks = run.checks;
  const failed = checks?.some((check) => check.outcome === 'failed');
  const canContinue =
    agent && terminal && onContinue && /^lr_[0-9]{14}_[0-9a-f]{6}$/.test(run.runId);
  return (
    <div className="space-y-1 text-xs wrap-anywhere">
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
        {agent && (
          <strong className="text-foreground">
            {t('loom.startedByAgent', { defaultValue: 'Started by agent' })}
          </strong>
        )}
        {run.startedBy === 'user' && (
          <span>{t('loom.manual', { defaultValue: 'Manual run' })}</span>
        )}
        {run.costUsd !== undefined && (
          <span>
            {t('loom.spent', { defaultValue: 'Spent' })} ${displayDecimal(run.costUsd, 4)}
          </span>
        )}
        {run.maxCostUsd !== undefined && (
          <span>
            {t('loom.limit', { defaultValue: 'Budget' })} ${displayDecimal(run.maxCostUsd, 4, true)}
          </span>
        )}
        {run.elapsedMs !== undefined && <span>{displayDecimal(run.elapsedMs / 1000, 1)} s</span>}
      </div>
      {agent && run.workRef && (
        <p>
          {t('loom.linked', { defaultValue: 'Linked task' })}: <code>{run.workRef}</code>
        </p>
      )}
      {agent && terminal && !checks && (
        <p>{t('loom.unavailableChecks', { defaultValue: 'Check history unavailable.' })}</p>
      )}
      {checks?.length === 0 && (
        <p>{t('loom.noChecks', { defaultValue: 'No direct checks recorded.' })}</p>
      )}
      {checks && checks.length > 0 && (
        <details open={failed}>
          <summary className="cursor-pointer py-1 font-medium">
            {t('loom.attempts', { defaultValue: 'Check attempts' })} ({checks.length})
            {failed && (
              <span className="text-destructive">
                {' '}
                · {t('loom.hadFailure', { defaultValue: 'Includes a failed attempt' })}
              </span>
            )}
          </summary>
          {!!run.earlierChecks && (
            <p>
              {t('loom.earlier', { defaultValue: 'Earlier attempts omitted' })}: {run.earlierChecks}
            </p>
          )}
          <ol className="space-y-1 border-s border-border ps-2">
            {checks.map((check, index) => (
              <li
                className="flex flex-wrap gap-x-2"
                key={`${check.step}:${check.attempt}:${index}`}
              >
                <code>
                  {check.step} #{check.attempt}
                </code>
                <span className={check.outcome === 'failed' ? 'text-destructive' : undefined}>
                  {t(`loom.${check.outcome}`, { defaultValue: check.outcome })}
                </span>
                {check.exitCode !== undefined && <span>exit {check.exitCode}</span>}
              </li>
            ))}
          </ol>
        </details>
      )}
      {canContinue && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          className="h-auto whitespace-normal pointer-coarse:min-h-11"
          onClick={() =>
            onContinue(
              `Use loom_result for run ${run.runId}. Compare the evidence with the original task. Which checks passed, failed or were skipped, and what remains unverified? Suggest a next step without starting another run.`,
            )
          }
        >
          {t('loom.continue', { defaultValue: 'Continue with result' })}
        </Button>
      )}
    </div>
  );
}
