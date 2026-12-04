import {
  AlertTriangle,
  ArrowUpRight,
  Cable,
  ChevronRight,
  Clapperboard,
  Cpu,
  Database,
  Mail,
  Radio,
  UserRound,
} from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useAppTranslation } from '../../lib/i18n';
import { CampusInspector } from './CampusControl';
import { agentDispatchKey, type CampusDispatch, type DispatchPlace } from './campus-dispatch';

const ICONS = { tool: Cable, model: Cpu, memory: Database, mail: Mail, agent: UserRound };

export function CampusBroadcast({
  events,
  current,
  onReview,
  director,
  onDirector,
  canDirect,
  now,
  onSample,
}: {
  events: CampusDispatch[];
  current: CampusDispatch | null;
  onReview: (event: CampusDispatch) => void;
  director: boolean;
  onDirector: () => void;
  canDirect: boolean;
  now: number;
  onSample?: (() => void) | undefined;
}) {
  const { t } = useAppTranslation();
  const [attention, setAttention] = useState(false);
  const visible = (attention ? events.filter((event) => event.state === 'failed') : events).slice(
    0,
    20,
  );
  const failures = events.filter((event) => event.state === 'failed').length;
  return (
    <section className="campus-broadcast" aria-label={t('activity:campus.broadcast.title')}>
      <header className="campus-broadcast-header">
        <h3>
          <Radio className="campus-broadcast-icon" size={14} aria-hidden="true" />
          {t('activity:campus.broadcast.title')}
        </h3>
        <div className="campus-broadcast-actions">
          {onSample && events.length === 0 && (
            <button type="button" onClick={onSample}>
              {t('activity:campus.broadcast.demo')}
            </button>
          )}
          <button
            type="button"
            aria-pressed={attention}
            onClick={() => setAttention((value) => !value)}
          >
            <AlertTriangle size={13} aria-hidden="true" />
            {t('activity:campus.broadcast.attention')}
            {failures > 0 && <span>{failures}</span>}
          </button>
          <button type="button" aria-pressed={director} disabled={!canDirect} onClick={onDirector}>
            <Clapperboard size={13} aria-hidden="true" />
            {t('activity:campus.broadcast.director')}
          </button>
        </div>
      </header>
      {visible.length === 0 ? (
        <p className="campus-broadcast-empty">
          {t(
            attention ? 'activity:campus.broadcast.noAlerts' : 'activity:campus.broadcast.waiting',
          )}
        </p>
      ) : (
        <ol className="campus-dispatch-list">
          {visible.map((event) => {
            const Icon = event.state === 'failed' ? AlertTriangle : ICONS[event.kind];
            const age = Math.max(0, Math.floor((now - event.at) / 1000));
            const status = eventLabel(event, t);
            return (
              <li key={event.id}>
                <button
                  type="button"
                  data-state={event.state}
                  aria-pressed={current?.id === event.id}
                  onClick={() => onReview(event)}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span className="campus-dispatch-copy">
                    <span className="campus-dispatch-meta">
                      <span>{status}</span>
                      <time dateTime={new Date(event.at).toISOString()}>
                        {age < 60 ? `${age}s` : `${Math.floor(age / 60)}m`}
                      </time>
                    </span>
                    <strong title={event.label}>{event.label}</strong>
                    {event.agent && event.kind !== 'agent' && <small>{event.agent.name}</small>}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function eventLabel(event: CampusDispatch, t: ReturnType<typeof useAppTranslation>['t']): string {
  if (event.activity) {
    if (event.activity === 'joined') return t('activity:campus.broadcast.joined');
    return t(`activity:campus.activity.${event.activity}`);
  }
  if (event.hookBlocked) return t('activity:campus.control.receipt.hook');
  if (event.state === 'failed') return t('activity:campus.control.receipt.failed');
  return t(`activity:campus.broadcast.kind.${event.kind}`);
}

export function CampusAgentActivity({
  events,
  onFile,
}: {
  events: CampusDispatch[];
  onFile?: ((file: NonNullable<CampusDispatch['file']>) => void) | undefined;
}) {
  const { t, i18n } = useAppTranslation();
  const heading = useId();
  const timeFormat = useMemo(
    () => new Intl.DateTimeFormat(i18n.language, { timeStyle: 'medium' }),
    [i18n.language],
  );
  return (
    <section className="campus-agent-activity" aria-labelledby={heading}>
      <h4 id={heading}>{t('activity:campus.broadcast.agentRecent')}</h4>
      {events.length === 0 ? (
        <p className="campus-notice">{t('activity:campus.broadcast.agentEmpty')}</p>
      ) : (
        <ol className="campus-data-list">
          {events.map((event) => {
            const Icon = event.state === 'failed' ? AlertTriangle : ICONS[event.kind];
            const date = new Date(event.at);
            const file = event.file;
            const label = event.kind === 'agent' ? eventLabel(event, t) : event.label;
            const status =
              (event.kind === 'tool' || event.kind === 'model') &&
              event.state !== 'info' &&
              !event.hookBlocked
                ? t(`activity:campus.control.receipt.${event.state}`)
                : eventLabel(event, t);
            return (
              <li key={agentDispatchKey(event)} data-state={event.state}>
                <details>
                  <summary>
                    <Icon size={14} aria-hidden="true" />
                    <span className="campus-agent-activity-label">
                      <strong title={label}>{label}</strong>
                      {event.kind !== 'agent' && <small>{status}</small>}
                    </span>
                    <time dateTime={date.toISOString()}>{timeFormat.format(date)}</time>
                    <ChevronRight
                      className="campus-agent-activity-chevron"
                      size={12}
                      aria-hidden="true"
                    />
                  </summary>
                  <div className="campus-agent-activity-detail">
                    {event.kind !== 'agent' && (
                      <span className="text-muted-foreground">
                        {t(`activity:campus.broadcast.kind.${event.kind}`)}
                        {event.durationMs !== undefined && ` · ${Math.round(event.durationMs)} ms`}
                      </span>
                    )}
                    {event.detail && event.detail !== label && <p>{event.detail}</p>}
                    {file &&
                      (onFile ? (
                        <button
                          type="button"
                          className="campus-workspace-button"
                          onClick={() => onFile(file)}
                        >
                          <span>
                            {file.path}
                            {file.line ? `:${file.line}` : ''}
                          </span>
                          <ArrowUpRight size={13} aria-hidden="true" />
                        </button>
                      ) : (
                        <span>
                          {file.path}
                          {file.line ? `:${file.line}` : ''}
                        </span>
                      ))}
                  </div>
                </details>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

export function CampusDispatchInspector({
  event,
  onClose,
  onShowOnMap,
  onInspect,
  onFile,
}: {
  event: CampusDispatch;
  onClose: () => void;
  onShowOnMap?: (() => void) | undefined;
  onInspect: (place: DispatchPlace) => void;
  onFile?: (() => void) | undefined;
}) {
  const { t } = useAppTranslation();
  const destination = event.to.kind === 'agent' ? event.from : event.to;
  return (
    <CampusInspector title={event.label} icon={ICONS[event.kind]} onClose={onClose}>
      <p className={event.state === 'failed' ? 'text-destructive' : 'text-muted-foreground'}>
        {eventLabel(event, t)}
      </p>
      {event.detail && event.detail !== event.label && (
        <p className="break-words">{event.detail}</p>
      )}
      {event.durationMs !== undefined && (
        <span className="font-mono text-muted-foreground">{Math.round(event.durationMs)} ms</span>
      )}
      {event.file && onFile && (
        <button type="button" className="campus-workspace-button" onClick={onFile}>
          {event.file.path}
          {event.file.line ? `:${event.file.line}` : ''}
          <ArrowUpRight size={14} aria-hidden="true" />
        </button>
      )}
      <div className="campus-segments">
        {onShowOnMap && (
          <button type="button" onClick={onShowOnMap}>
            {t('activity:campus.broadcast.replay')}
          </button>
        )}
        {event.agent && (
          <button
            type="button"
            onClick={() => onInspect({ kind: 'agent', id: event.agent?.id ?? '' })}
          >
            {event.agent.name}
          </button>
        )}
        {destination && (
          <button type="button" onClick={() => onInspect(destination)}>
            {t('activity:campus.broadcast.inspect')} <ArrowUpRight size={12} aria-hidden="true" />
          </button>
        )}
      </div>
    </CampusInspector>
  );
}
