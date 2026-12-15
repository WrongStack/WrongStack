import { CheckCircle2, Flag, Target } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useDesktopText } from './desktop-i18n';
import { entries } from './engine-state';
import { countedPhrase } from './engine-values';
import { GoalPhaseVerification } from './GoalPhaseVerification';
import { Button } from './ui';
import { count, label, reportedCount, statusText, type RequestKind } from './goal-view-values';
export function GoalTaskWorkspace({
  selected,
  phases,
  readOnly,
  liveBoard,
  action,
  sendRequest,
}: {
  selected: string;
  phases: Record<string, unknown>[];
  readOnly: boolean;
  liveBoard: boolean;
  action: string;
  sendRequest: (type: string, payload: Record<string, unknown>, kind: RequestKind) => Promise<void>;
}) {
  const { t } = useDesktopText();
  // Engine words (statuses) are named per language; unknown ones read as before.
  const named = (value: unknown) => {
    const raw = label(value);
    return raw === '—' ? raw : t(`goals.status.${raw}`, { defaultValue: statusText(raw) });
  };
  const [selectedTask, setSelectedTask] = useState('');
  const [newTasks, setNewTasks] = useState<Record<string, string>>({});
  const [agentName, setAgentName] = useState('');
  const [destination, setDestination] = useState('');
  const [confirmMove, setConfirmMove] = useState(false);
  const task = phases
    .flatMap((phase) =>
      entries(phase['tasks']).map<Record<string, unknown>>((item) => ({
        ...item,
        phaseId: phase['id'],
        phaseName: phase['name'],
      })),
    )
    .find((item) => item['id'] === selectedTask);
  useEffect(() => {
    setAgentName(typeof task?.['assignee'] === 'string' ? task['assignee'] : '');
    setDestination('');
    setConfirmMove(false);
  }, [selectedTask]);
  return (
    <div className="goal-workspace">
      <div className="goal-phase-list">
        <header>
          <Flag size={15} />
          <strong>{t('goals.phasesAndTasks')}</strong>
          <span>{t('goals.phaseCount', { count: phases.length })}</span>
        </header>
        {phases.map((phase) => (
          <article key={String(phase['id'])} className="goal-phase">
            <div className="goal-phase-head">
              <div>
                <strong>{label(phase['name'], t('goals.phase'))}</strong>
                <p>{label(phase['description'], '')}</p>
              </div>
              <span>{named(phase['status'])}</span>
            </div>
            <div className="goal-phase-progress">
              <span
                style={{
                  width: `${Math.max(0, Math.min(100, count(phase['progressPercent'])))}%`,
                }}
              />
            </div>
            <small>
              {t('goals.taskCount', {
                done: reportedCount(phase['completedTasks']),
                total: countedPhrase(t, 'tasks', phase['taskCount']),
              })}
              {typeof phase['priority'] === 'string' &&
                phase['priority'] &&
                ` · ${t('goals.priorityLine', {
                  priority: t(`goals.priority.${phase['priority']}`, {
                    defaultValue: phase['priority'],
                  }),
                })}`}
            </small>
            <GoalPhaseVerification phase={phase} />
            <div className="goal-tasks">
              {entries(phase['tasks']).map((item) => (
                <button
                  type="button"
                  key={String(item['id'])}
                  aria-pressed={selectedTask === item['id']}
                  onClick={() => setSelectedTask(String(item['id']))}
                >
                  <CheckCircle2 size={14} />
                  <span>{label(item['title'], t('goals.task'))}</span>
                  <small>{named(item['status'])}</small>
                </button>
              ))}
            </div>
            {liveBoard && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const phaseId = String(phase['id']);
                  const newTask = newTasks[phaseId] ?? '';
                  if (!newTask.trim()) return;
                  void sendRequest(
                    'goal.addTask',
                    { goalId: selected, phaseId: phase['id'], title: newTask.trim() },
                    'addTask',
                  );
                }}
              >
                <input
                  aria-label={t('goals.newTaskFor', {
                    phase: label(phase['name'], t('goals.phaseLower')),
                  })}
                  value={newTasks[String(phase['id'])] ?? ''}
                  onChange={(event) =>
                    setNewTasks((current) => ({
                      ...current,
                      [String(phase['id'])]: event.target.value,
                    }))
                  }
                  placeholder={t('goals.addTaskPlaceholder')}
                />
                <button
                  type="submit"
                  disabled={!(newTasks[String(phase['id'])] ?? '').trim() || Boolean(action)}
                >
                  {t('goals.add')}
                </button>
              </form>
            )}
          </article>
        ))}
        {!phases.length && <p className="goal-empty">{t('goals.noPhases')}</p>}
      </div>
      <aside className="goal-inspector">
        {task ? (
          <>
            <span className="eyebrow">{t('goals.taskDetails')}</span>
            <h3>{label(task['title'], t('goals.task'))}</h3>
            <p>{label(task['description'], t('goals.noDescription'))}</p>
            <dl>
              {(
                [
                  ['phase', task['phaseName']],
                  ['status', task['status']],
                  ['priority', task['priority']],
                  ['type', task['type']],
                  ['assignee', task['assignee']],
                  ['estimateHours', task['estimateHours']],
                  ['actualHours', task['actualHours']],
                ] as const
              ).map(([name, value]) => (
                <div key={name}>
                  <dt>{t(`goals.field.${name}`)}</dt>
                  <dd>
                    {typeof value === 'number'
                      ? value
                      : name === 'status'
                        ? named(value)
                        : (name === 'priority' || name === 'type') &&
                            typeof value === 'string' &&
                            value
                          ? t(
                              `goals.${name === 'priority' ? 'priorityName' : 'taskType'}.${value}`,
                              { defaultValue: statusText(value) },
                            )
                          : label(value)}
                  </dd>
                </div>
              ))}
            </dl>
            {Array.isArray(task['tags']) && task['tags'].length > 0 && (
              <p>
                {t('goals.tags', {
                  tags: task['tags'].filter((tag) => typeof tag === 'string').join(', '),
                })}
              </p>
            )}
            {!readOnly && (
              <>
                <label>
                  {t('goals.changeStatus')}
                  <select
                    disabled={task['status'] === 'in_progress' || Boolean(action)}
                    value={label(task['status'], 'pending')}
                    onChange={(e) =>
                      void sendRequest(
                        'goal.taskStatus',
                        { goalId: selected, taskId: task['id'], status: e.target.value },
                        'statusChange',
                      )
                    }
                  >
                    {[
                      'pending',
                      ...(task['status'] === 'in_progress' ? ['in_progress'] : []),
                      'blocked',
                      'failed',
                      'review',
                      'completed',
                    ].map((value) => (
                      <option key={value} value={value}>
                        {t(`goals.status.${value}`)}
                      </option>
                    ))}
                  </select>
                </label>
                {['failed', 'blocked'].includes(String(task['status'])) && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      void sendRequest(
                        'goal.retryTask',
                        { goalId: selected, taskId: task['id'] },
                        'retry',
                      )
                    }
                  >
                    {t('goals.retryTask')}
                  </Button>
                )}
                {liveBoard && (
                  <div className="goal-task-actions">
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        void sendRequest(
                          'goal.assignTask',
                          {
                            goalId: selected,
                            taskId: task['id'],
                            ...(agentName.trim() ? { agentName: agentName.trim() } : {}),
                          },
                          'assignment',
                        );
                      }}
                    >
                      <label>
                        {t('goals.assignAgent')}
                        <input
                          value={agentName}
                          onChange={(event) => setAgentName(event.target.value)}
                          placeholder={t('goals.agentPlaceholder')}
                        />
                      </label>
                      <Button type="submit" variant="secondary" disabled={Boolean(action)}>
                        {t('goals.updateAssignment')}
                      </Button>
                    </form>
                    {phases.length > 1 && (
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (destination) setConfirmMove(true);
                        }}
                      >
                        <label>
                          {t('goals.moveToPhase')}
                          <select
                            value={destination}
                            onChange={(event) => {
                              setDestination(event.target.value);
                              setConfirmMove(false);
                            }}
                          >
                            <option value="">{t('goals.selectDestination')}</option>
                            {phases
                              .filter(
                                (phase) =>
                                  typeof phase['id'] === 'string' &&
                                  phase['id'] !== task['phaseId'],
                              )
                              .map((phase) => (
                                <option key={String(phase['id'])} value={String(phase['id'])}>
                                  {label(phase['name'], t('goals.phase'))}
                                </option>
                              ))}
                          </select>
                        </label>
                        {confirmMove ? (
                          <>
                            <p>{t('goals.moveWarning')}</p>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={Boolean(action)}
                              onClick={() => {
                                setConfirmMove(false);
                                void sendRequest(
                                  'goal.moveTask',
                                  {
                                    goalId: selected,
                                    taskId: task['id'],
                                    toPhaseId: destination,
                                  },
                                  'moveTask',
                                );
                              }}
                            >
                              {t('goals.confirmMove')}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              onClick={() => setConfirmMove(false)}
                            >
                              {t('goals.cancel')}
                            </Button>
                          </>
                        ) : (
                          <Button
                            type="submit"
                            variant="secondary"
                            disabled={!destination || Boolean(action)}
                          >
                            {t('goals.moveTask')}
                          </Button>
                        )}
                      </form>
                    )}
                  </div>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <Target size={25} />
            <h3>{t('goals.inspectTitle')}</h3>
            <p>{t('goals.inspectHelp')}</p>
          </>
        )}
      </aside>
    </div>
  );
}
