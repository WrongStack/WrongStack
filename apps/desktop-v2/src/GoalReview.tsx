import {
  GoalDelivery,
  type GoalMergedReply,
  type GoalReviewedReply,
} from '@wrongstack/project-surfaces/goals/GoalDelivery';
import { I18nextProvider } from 'react-i18next';
import type { EngineSend } from './engine-operations';
import type { EngineState } from './engine-state';
import { surfaceI18n } from './surface-i18n';
import './surfaces.css';

/** What a finished Goal changed on its branch: the panel shared with the WebUI. */
export function GoalReview({
  goalId,
  state,
  send,
  onError,
}: {
  goalId: string;
  state: EngineState;
  send: EngineSend;
  onError: (message: string) => void;
}) {
  return (
    <I18nextProvider i18n={surfaceI18n}>
      <div className="ws-surfaces">
        <GoalDelivery
          key={goalId}
          goalId={goalId}
          reviewed={state.results['goal.reviewed'] as GoalReviewedReply | undefined}
          merged={state.results['goal.merged'] as GoalMergedReply | undefined}
          send={(type, payload) =>
            void send(type, payload).catch((failure) =>
              onError(failure instanceof Error ? failure.message : String(failure)),
            )
          }
        />
      </div>
    </I18nextProvider>
  );
}
