import { Activity, FileText, Gauge, Wrench } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { displayCount, displayLocale, displayTime } from './display-dates';
import type { EngineState } from './engine-state';
import { durationText } from './engine-values';
import { SessionToolSummary } from './SessionToolSummary';
import { type ActivityRow, activityRows } from './session-activity-model';
import {
  callsByAgent,
  recentToolCalls,
  splitPath,
  toolOutcomes,
  touchedFiles,
} from './session-details-model';
import { surfaceI18n } from './surface-i18n';
import { Badge, Tabs, TabsContent, TabsList, TabsTrigger } from './ui';
import './session-details.css';

const sections = [
  { id: 'tools', key: 'tabTools', Icon: Wrench },
  { id: 'calls', key: 'tabCalls', Icon: Activity },
  { id: 'files', key: 'tabFiles', Icon: FileText },
  { id: 'overview', key: 'tabOverview', Icon: Gauge },
] as const;
type Section = (typeof sections)[number]['id'];

type Details = Pick<
  EngineState,
  | 'sessionId'
  | 'provider'
  | 'model'
  | 'connected'
  | 'running'
  | 'messages'
  | 'turnStats'
  | 'context'
  | 'turnActivity'
  | 'runTimeline'
  | 'toolCalls'
>;

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Overview({ state, extra }: { state: Details; extra?: ReactNode }) {
  const { t: words } = useTranslation('sessionInspector', { i18n: surfaceI18n });
  const { context } = state;
  const share = context.max > 0 ? Math.min(100, (context.tokens / context.max) * 100) : 0;
  return (
    <>
      <section className="session-details-card">
        <h3>{words('contextTitle')}</h3>
        <p className="session-details-figure">
          {context.max > 0
            ? words('contextUsed', {
                used: displayCount(context.tokens),
                max: displayCount(context.max),
              })
            : words('contextTokens', { used: displayCount(context.tokens) })}
          {context.max > 0 && <strong>{Math.round(share)}%</strong>}
        </p>
        {context.max > 0 && (
          <div
            className="session-details-meter"
            data-level={share >= 85 ? 'high' : share >= 60 ? 'mid' : 'low'}
            aria-hidden="true"
          >
            <span style={{ width: `${share}%` }} />
          </div>
        )}
        <dl className="session-details-grid">
          <Row label={words('tokensIn')}>{displayCount(context.totals.input)}</Row>
          <Row label={words('tokensOut')}>{displayCount(context.totals.output)}</Row>
          <Row label={words('cacheRead')}>{displayCount(context.totals.cacheRead)}</Row>
          <Row label={words('cacheWrite')}>{displayCount(context.totals.cacheWrite)}</Row>
          <Row label={words('responses')}>{displayCount(context.responses)}</Row>
          {context.compaction && (
            <Row label={words('compactionSaved')}>{displayCount(context.compaction.saved)}</Row>
          )}
        </dl>
      </section>
      <dl className="session-details-list">
        <Row label={words('state')}>
          <Badge tone={!state.connected ? 'neutral' : state.running ? 'accent' : 'success'} dot>
            {words(!state.connected ? 'offline' : state.running ? 'running' : 'idle')}
          </Badge>
        </Row>
        <Row label={words('session')}>
          <code>{state.sessionId || '—'}</code>
        </Row>
        <Row label={words('provider')}>{state.provider || '—'}</Row>
        <Row label={words('model')}>{state.model || '—'}</Row>
        <Row label={words('messages')}>{displayCount(state.messages.length)}</Row>
        <Row label={words('turns')}>{displayCount(Object.keys(state.turnStats).length)}</Row>
        {extra}
      </dl>
    </>
  );
}

function Tools({ state, rows }: { state: Details; rows: readonly ActivityRow[] }) {
  const { t: words } = useTranslation('sessionInspector', { i18n: surfaceI18n });
  const outcomes = useMemo(() => toolOutcomes(rows), [rows]);
  const agents = useMemo(() => callsByAgent(rows), [rows]);
  return (
    <>
      <SessionToolSummary activity={state} outcomes={outcomes} />
      {agents.length > 0 && (
        <section className="session-details-card">
          <h3>{words('byAgent')}</h3>
          <ul className="session-details-agents">
            {agents.map((agent) => (
              <li key={agent.name}>
                <span className="session-details-agent-name">{agent.name}</span>
                {agent.failed > 0 && (
                  <Badge tone="danger">{words('failedCount', { count: agent.failed })}</Badge>
                )}
                <strong>{displayCount(agent.calls)}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="session-details-note">{words('windowNote')}</p>
    </>
  );
}

function Files({ rows }: { rows: readonly ActivityRow[] }) {
  const { t: words } = useTranslation('sessionInspector', { i18n: surfaceI18n });
  const files = useMemo(() => touchedFiles(rows), [rows]);
  if (!files.length) return <p className="session-details-empty">{words('filesEmpty')}</p>;
  return (
    <ul className="session-details-files">
      {files.map((file) => {
        const { name, folder } = splitPath(file.path);
        return (
          <li key={file.path} title={file.path}>
            <div className="session-details-file-name">
              <strong>{name}</strong>
              {folder && <small>{folder}</small>}
            </div>
            <div className="session-details-file-meta">
              {file.operations.map((operation) => (
                <Badge key={operation} tone={operation === 'read' ? 'neutral' : 'accent'}>
                  {operation}
                </Badge>
              ))}
              {file.failed > 0 && (
                <Badge tone="danger">{words('failedCount', { count: file.failed })}</Badge>
              )}
              <small>{words('fileCalls', { count: file.calls })}</small>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const statusTone = {
  running: 'accent',
  done: 'success',
  failed: 'danger',
  aborted: 'warning',
  info: 'neutral',
} as const;

function Calls({ rows }: { rows: readonly ActivityRow[] }) {
  const { t: words } = useTranslation('sessionInspector', { i18n: surfaceI18n });
  const calls = useMemo(() => recentToolCalls(rows), [rows]);
  if (!calls.length) return <p className="session-details-empty">{words('callsEmpty')}</p>;
  return (
    <ol className="session-details-calls">
      {calls.map((call) => (
        <li key={call.id} data-status={call.status}>
          <Badge tone={statusTone[call.status]} dot className="session-details-call-status">
            <code>{call.title}</code>
          </Badge>
          <div className="session-details-call-meta">
            {call.agent && <span>{call.agent}</span>}
            {call.durationMs !== undefined && (
              <span>{durationText(call.durationMs, displayLocale())}</span>
            )}
            {call.at !== undefined && <time>{displayTime(call.at)}</time>}
          </div>
          {call.agentTitle && (
            <small className="session-details-call-title" title={call.agentTitle}>
              {call.agentTitle}
            </small>
          )}
        </li>
      ))}
    </ol>
  );
}

/** The Details tab: runtime overview, tools, touched files and recent calls of one conversation. */
export function SessionDetails({
  state,
  extra,
  active = true,
}: {
  state: Details;
  extra?: ReactNode;
  /** False while the panel is hidden: the activity is then not folded on every frame. */
  active?: boolean;
}) {
  const { t: words } = useTranslation('sessionInspector', { i18n: surfaceI18n });
  const [section, setSection] = useState<Section>('tools');
  // Fold the activity only while a panel that reads it is shown.
  const needsRows = active && section !== 'overview';
  const rows = useMemo(
    // The same history the Usage view reads: every finished turn's, then the running turn's.
    () =>
      needsRows
        ? activityRows([...Object.values(state.turnActivity).flat(), ...state.runTimeline])
        : [],
    [needsRows, state.turnActivity, state.runTimeline],
  );
  return (
    <Tabs
      className="session-details"
      value={section}
      onValueChange={(value) => setSection(value as Section)}
    >
      <TabsList className="session-details-tabs" aria-label={words('details')}>
        {sections.map(({ id, key, Icon }) => (
          <TabsTrigger key={id} value={id} title={words(key)}>
            <Icon size={13} aria-hidden="true" />
            <span className="session-details-tab-label">{words(key)}</span>
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="overview" className="session-details-panel">
        <Overview state={state} extra={extra} />
      </TabsContent>
      <TabsContent value="tools" className="session-details-panel">
        <Tools state={state} rows={rows} />
      </TabsContent>
      <TabsContent value="files" className="session-details-panel">
        <Files rows={rows} />
      </TabsContent>
      <TabsContent value="calls" className="session-details-panel">
        <Calls rows={rows} />
      </TabsContent>
    </Tabs>
  );
}
