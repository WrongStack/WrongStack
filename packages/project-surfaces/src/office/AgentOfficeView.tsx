import { Activity, Bot, Box, Building2, Clock3, Coffee, HardDrive, Mail, Zap } from 'lucide-react';
import { type CSSProperties, useMemo, useState } from 'react';
import { useSurfaceHost } from '../host';
import { displayLocale, useAppTranslation } from '../lib/i18n';
import { ActionDetail, type SelectedAction } from './AgentOfficeDetails.js';
import { AgentLane } from './AgentOfficeView/AgentLane.js';
import { BreakRoom, isDeskAgent } from './AgentOfficeView/BreakRoom.js';
import { ClientOfficeHeader } from './AgentOfficeView/ClientOfficeHeader.js';
import {
  type ClientOfficeModel,
  clientOfficeStats,
  fallbackLogCalls,
  mergeCalls,
  mergeMail,
  type OfficeAgentModel,
} from './AgentOfficeView/model.js';
import { OfficeBriefing } from './AgentOfficeView/OfficeBriefing.js';
import {
  buildAgentMailActivities,
  buildAgentToolCalls,
  buildMailRoutes,
  buildSnapshotMailActivities,
  buildSnapshotToolCalls,
  synthesizeCurrentTool,
} from './agent-office';
import { useMonitorStats, useOfficeFeed, WEBUI_SELF } from './feed';
import { resolveClients } from './OfficeMapCanvas/resolve.js';
import { useRecentlyFinishedFleetAgents } from './OfficeMapCanvas/use-recently-finished.js';
import './AgentOfficeView.css';

export { AgentLane };

export function AgentOfficeView({ onCampus }: { onCampus?: (id?: string) => void } = {}) {
  const { t } = useAppTranslation();
  const connected = useSurfaceHost().useConnected();
  const feed = useOfficeFeed();
  const liveSessions = feed.useLiveSessions();
  const { aggregate } = useMonitorStats();
  const fleetAgents = feed.useFleetAgents();
  const mailboxAgents = feed.useMailboxAgents();
  const mailboxMessages = feed.useMailboxMessages();
  const toolEvents = feed.useToolEvents();
  const projectNameFromSession = feed.useProjectName();
  const recentlyFinished = useRecentlyFinishedFleetAgents(fleetAgents);
  const [selected, setSelected] = useState<SelectedAction | null>(null);

  const clients = useMemo(
    () =>
      resolveClients(
        liveSessions,
        fleetAgents,
        mailboxAgents,
        recentlyFinished.map,
        recentlyFinished.now,
        feed.self ?? WEBUI_SELF,
      ),
    [liveSessions, fleetAgents, mailboxAgents, recentlyFinished],
  );

  const models = useMemo<OfficeAgentModel[]>(
    () =>
      clients.flatMap((client) =>
        client.agents.map((agent) => {
          const richCalls = buildAgentToolCalls(toolEvents, agent.serverId, client.sessionId);
          const snapshotCalls = buildSnapshotToolCalls(
            agent.recentTools,
            agent.serverId,
            client.sessionId,
          );
          const logs = fleetAgents.get(agent.serverId)?.toolLog ?? [];
          const calls = mergeCalls(richCalls, snapshotCalls, fallbackLogCalls(agent, client, logs));
          const isActive = agent.status === 'active' || agent.status === 'streaming';
          let current = calls.find((call) => call.status === 'running');
          if (!current && isActive && agent.currentTool) {
            current = synthesizeCurrentTool(agent.serverId, agent.currentTool, client.sessionId);
          }
          const display = current ?? calls[0];
          const history = calls.filter((call) => call.status !== 'running').slice(0, 6);
          const mail = mergeMail(
            buildSnapshotMailActivities(agent.recentMail),
            buildAgentMailActivities(mailboxMessages, agent, client.sessionId),
          );
          return {
            key: agent.officeId,
            client,
            agent,
            calls,
            current,
            display,
            history,
            mail,
          };
        }),
      ),
    [clients, fleetAgents, mailboxMessages, toolEvents],
  );

  const offices = useMemo<ClientOfficeModel[]>(
    () =>
      clients
        .map((client) => {
          const agents = models.filter((model) => model.client.id === client.id);
          return { client, agents, stats: clientOfficeStats(agents) };
        })
        .filter((office) => office.agents.length > 0),
    [clients, models],
  );

  const activeCount = models.filter(
    ({ agent }) => agent.status === 'active' || agent.status === 'streaming',
  ).length;
  const projectName =
    projectNameFromSession ||
    liveSessions.find((candidate) => candidate.projectName)?.projectName ||
    t('activity:office.fleetHq');
  const now = Date.now();

  return (
    <div className="agent-office">
      <header className="agent-office__header">
        <div className="agent-office__title">
          <span className="agent-office__brand-mark">
            <Building2 aria-hidden="true" />
          </span>
          <div>
            <span>{t('activity:agentOffice.liveProjectOffice')}</span>
            <h1>{projectName}</h1>
          </div>
        </div>

        <div className="agent-office__live-pill" data-connected={connected}>
          <span />{' '}
          {connected ? t('activity:agentOffice.live') : t('activity:campus.control.offline')}
        </div>

        <div className="agent-office__summary">
          <div>
            <Bot />
            <strong>{models.length}</strong>
            <span>{t('activity:agentOffice.agents')}</span>
          </div>
          <div>
            <Zap />
            <strong>{activeCount}</strong>
            <span>{t('activity:agentOffice.working')}</span>
          </div>
          <div>
            <Activity />
            <strong>{aggregate.toolCalls.toLocaleString(displayLocale())}</strong>
            <span>{t('activity:agentOffice.toolCalls')}</span>
          </div>
        </div>
      </header>

      <main className="agent-office__floor">
        {models.length > 0 ? (
          offices.map((office) => {
            const deskAgents = office.agents.filter(isDeskAgent);
            const loungeAgents = office.agents.filter((model) => !isDeskAgent(model));
            const mailRoutes = buildMailRoutes(deskAgents, now);
            const routedMailIds = new Set(mailRoutes.map((route) => route.id));
            return (
              <section className="agent-office__client-office" key={office.client.id}>
                <ClientOfficeHeader office={office} now={now} onCampus={onCampus} />
                <OfficeBriefing office={office} now={now} onSelect={setSelected} />
                {deskAgents.length > 0 && (
                  <div className="agent-office__column-headings" aria-hidden="true">
                    <span>{t('activity:agentOffice.team')}</span>
                    <span>{t('activity:agentOffice.liveDesk')}</span>
                    <span>{t('activity:agentOffice.lastActions')}</span>
                  </div>
                )}
                <div className="agent-office__client-desks">
                  {deskAgents.map((model) => (
                    <AgentLane
                      key={model.key}
                      model={model}
                      now={now}
                      onSelect={setSelected}
                      routedMailIds={routedMailIds}
                    />
                  ))}
                  {mailRoutes.length > 0 && (
                    <div className="agent-office__mail-routes" aria-hidden="true">
                      {mailRoutes.map((route) => (
                        <div
                          key={route.id}
                          className="agent-office__mail-route"
                          style={
                            {
                              '--from': `${((route.fromIndex + 0.5) / deskAgents.length) * 100}%`,
                              '--to': `${((route.toIndex + 0.5) / deskAgents.length) * 100}%`,
                            } as CSSProperties
                          }
                        >
                          <span className="agent-office__mail-route-parcel">
                            <Mail aria-hidden="true" />
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {deskAgents.length === 0 && (
                    <div className="agent-office__desks-empty">
                      <Coffee aria-hidden="true" />
                      {t('activity:agentOffice.desksEmpty')}
                    </div>
                  )}
                </div>
                {loungeAgents.length > 0 && (
                  <BreakRoom agents={loungeAgents} now={now} onSelect={setSelected} />
                )}
              </section>
            );
          })
        ) : (
          <div className="agent-office__empty-state">
            <EmptyDesk />
            <h2>{t('activity:agentOffice.readyTitle')}</h2>
            <p>{t('activity:agentOffice.readyBody')}</p>
            {onCampus && (
              <button
                className="agent-office__campus-link"
                type="button"
                onClick={() => onCampus()}
              >
                <Box aria-hidden="true" /> {t('activity:agentOffice.campus')}
              </button>
            )}
          </div>
        )}
      </main>

      <footer className="agent-office__footer">
        <span>
          <span
            className={
              connected ? 'agent-office__status-dot is-active' : 'agent-office__status-dot'
            }
          />{' '}
          {connected ? t('activity:agentOffice.liveEvent') : t('activity:campus.control.offline')}
        </span>
        <span>
          <HardDrive />{' '}
          {t('activity:agentOffice.connectedSessions', { count: liveSessions.length })}
        </span>
        <span>
          <Clock3 /> {t('activity:agentOffice.detailHint')}
        </span>
      </footer>

      {selected && (
        <>
          <button
            type="button"
            className="agent-office__detail-backdrop"
            onClick={() => setSelected(null)}
            aria-label={t('activity:agentOffice.closeToolDetails')}
          />
          <ActionDetail selected={selected} onClose={() => setSelected(null)} />
        </>
      )}
    </div>
  );
}

/** Tiny axonometric workstation for the empty floor. No fake feed or second WebGL context. */
function EmptyDesk() {
  return (
    <svg className="agent-office__empty-desk" viewBox="0 0 300 168" aria-hidden="true">
      <path d="M9 102 146 40 291 102 154 164Z" fill="currentColor" opacity=".09" />
      <g fill="none" stroke="currentColor" strokeLinejoin="round">
        <path
          opacity=".3"
          d="m9 102 137-62 145 62-137 62Zm36-16 145 62M80 70l145 62M116 54l145 62M47 118l137-62M83 134l137-62M119 150l137-62"
        />
        <path d="M65 70v40l112 47v-40M230 91v39l-53 27" strokeWidth="4" />
        <path d="m55 66 66-29 120 50-66 30Z" fill="#dca46f" stroke="#ad744d" />
        <path d="m55 66 120 51 66-30v6l-66 30L55 72Z" fill="#a96c45" stroke="#a96c45" />
        <path d="M150 76V51m-10 21 21 9" strokeWidth="5" stroke="#354860" />
        <path d="M112 6v47l78 33V39Z" fill="#142439" strokeWidth="4" />
        <path
          d="m121 23 10 4m5 2 20 9m-35-6 28 12m-28-3 15 6m5 2 25 11"
          strokeWidth="3"
          stroke="#65e0c0"
        />
        <path d="m99 75 13-6 41 17-13 6Z" fill="#354860" />
        <path d="M205 89V64" strokeWidth="3" stroke="#368568" />
      </g>
      <path d="M205 80q-17-2-16-18 17 2 16 18m0-4q0-24 17-24-1 19-17 24" fill="#47b794" />
      <path d="M194 78h22l-4 16h-14Z" fill="#e78158" />
      <path d="M72 59h14v12H72Z" fill="#fff1d2" />
    </svg>
  );
}
