/**
 * The 2D chrome around the 3D campus: the identity, the toolbar, the
 * detail panel for whatever is selected, and the agent/rack labels the scene positions.
 */

import {
  Building2,
  Clapperboard,
  Crosshair,
  Eye,
  GitBranch,
  Play,
  ScanLine,
  Server,
  Tags,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useSurfaceHost } from '../../host';
import { displayDecimal, useAppTranslation } from '../../lib/i18n';
import { cn } from '../../lib/utils';
import { fmtCompact } from '../OfficeMapCanvas/utils.js';
import type { MailboxMessage } from '../types';
import { CampusAgentActivity } from './CampusBroadcast';
import { CampusInspector } from './CampusControl';
import { CampusKanbanTask, WorkspaceButton } from './CampusStationContent';
import type { CampusDispatch } from './campus-dispatch';
import type { CampusAgent, CampusMachine, CampusModel, CampusOffice } from './campus-model';
import type { CampusSelection } from './three/campus-scene';
import type { CampusTimeMode } from './three/sky';

const ACTIVITY_DOT: Record<CampusAgent['activity'], string> = {
  working: 'bg-success',
  blocked: 'bg-destructive',
  break: 'bg-warning',
  away: 'bg-muted-foreground',
};

export function CampusIdentity({
  project,
  model,
  sample,
  connected,
}: {
  project: string | undefined;
  model: CampusModel;
  sample: boolean;
  connected: boolean;
}) {
  const { t } = useAppTranslation();
  const { stats } = model;
  return (
    <div className="campus-identity">
      <div className="flex items-center gap-2 text-xs font-bold text-foreground">
        <Building2 className="h-4 w-4 text-primary" aria-hidden="true" />
        <span className="truncate">{project ?? t('activity:campus.title')}</span>
        <span
          className={cn(
            'campus-connection',
            sample ? 'text-warning' : connected ? 'text-success' : 'text-muted-foreground',
          )}
        >
          {t(
            sample
              ? 'activity:campus.sampleBadge'
              : connected
                ? 'activity:campus.control.live'
                : 'activity:campus.control.offline',
          )}
        </span>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10px] text-muted-foreground">
        <Stat dot="bg-success" label={t('activity:campus.working')} value={stats.working} />
        <Stat dot="bg-destructive" label={t('activity:campus.blocked')} value={stats.blocked} />
        <Stat dot="bg-warning" label={t('activity:campus.onBreak')} value={stats.onBreak} />
        <span>
          {t('activity:campus.offices', { count: model.offices.length })} ·{' '}
          {t('activity:campus.machines', { count: model.machines.length })}
        </span>
      </div>
    </div>
  );
}

function Stat({ dot, label, value }: { dot: string; label: string; value: number }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className={cn('h-1.5 w-1.5 rounded-full', dot)} aria-hidden="true" />
      <span className="text-foreground">{value}</span> {label}
    </span>
  );
}

function ToolButton({
  active,
  disabled,
  onClick,
  title,
  children,
}: {
  active?: boolean | undefined;
  disabled?: boolean | undefined;
  onClick: () => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      aria-pressed={active}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium transition-colors',
        disabled && 'pointer-events-none opacity-40',
        active
          ? 'bg-primary/15 text-primary'
          : 'text-muted-foreground hover:bg-accent hover:text-foreground',
      )}
    >
      {children}
    </button>
  );
}

export function CampusToolbar({
  timeMode,
  onTimeMode,
  showLabels,
  onToggleLabels,
  showInteriors,
  onToggleInteriors,
  sample,
  onToggleSample,
  onOverview,
  touring,
  onTour,
  tourDisabled,
  sceneUnavailable,
}: {
  timeMode: CampusTimeMode;
  onTimeMode: (mode: CampusTimeMode) => void;
  showLabels: boolean;
  onToggleLabels: () => void;
  showInteriors: boolean;
  onToggleInteriors: () => void;
  sample: boolean;
  onToggleSample: () => void;
  onOverview: () => void;
  touring: boolean;
  onTour: () => void;
  tourDisabled: boolean;
  sceneUnavailable: boolean;
}) {
  const { t } = useAppTranslation();
  return (
    <div className="campus-toolbar">
      <ToolButton onClick={onOverview} title={t('activity:campus.overviewTitle')}>
        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
        {t('activity:campus.overview')}
      </ToolButton>
      <ToolButton
        active={touring}
        disabled={tourDisabled}
        onClick={onTour}
        title={t('activity:campus.tourTitle')}
      >
        <Clapperboard className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden lg:inline">{t('activity:campus.tour')}</span>
      </ToolButton>
      <select
        className="campus-time-select"
        aria-label={t('activity:campus.timeOfDay')}
        value={timeMode}
        disabled={sceneUnavailable}
        onChange={({ currentTarget }) => onTimeMode(currentTarget.value as CampusTimeMode)}
      >
        <option value="auto">{t('activity:campus.timeAuto')}</option>
        <option value="day">{t('activity:campus.timeDay')}</option>
        <option value="dusk">{t('activity:campus.timeDusk')}</option>
        <option value="night">{t('activity:campus.timeNight')}</option>
      </select>
      <ToolButton
        disabled={sceneUnavailable}
        active={showInteriors}
        onClick={onToggleInteriors}
        title={t('activity:campus.interiors')}
      >
        <ScanLine className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden lg:inline">{t('activity:campus.interiors')}</span>
      </ToolButton>
      <ToolButton
        disabled={sceneUnavailable}
        active={showLabels}
        onClick={onToggleLabels}
        title={t('activity:campus.labelsTitle')}
      >
        <Tags className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden lg:inline">{t('activity:campus.labels')}</span>
      </ToolButton>
      <ToolButton active={sample} onClick={onToggleSample} title={t('activity:campus.sampleTitle')}>
        <Play className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden lg:inline">{t('activity:campus.sample')}</span>
      </ToolButton>
    </div>
  );
}

/** Name chips over agents and racks; the scene moves them every frame. */
export function CampusLabels({
  model,
  bind,
  onSelect,
}: {
  model: CampusModel;
  bind: (id: string) => (element: HTMLElement | null) => void;
  onSelect: (selection: CampusSelection) => void;
}) {
  return (
    <div className="campus-labels">
      {model.offices.map((office) => (
        <button
          key={office.id}
          type="button"
          className="campus-label campus-office-label"
          title={office.label}
          style={{ visibility: 'hidden' }}
          ref={bind(`office:${office.id}`)}
          onClick={() => onSelect({ kind: 'office', id: office.id })}
        >
          <Building2 className="campus-office-icon" aria-hidden="true" />
          <span className="truncate">{office.label.replace(' · PID ', ' #')}</span>
          <strong>{office.agents.length}</strong>
        </button>
      ))}
      {model.agents.map((agent) => (
        <button
          key={agent.id}
          type="button"
          ref={bind(`agent:${agent.id}`)}
          onClick={() => onSelect({ kind: 'agent', id: agent.id })}
          className="campus-label pointer-events-auto absolute left-0 top-0 flex max-w-[180px] items-center gap-1 whitespace-nowrap rounded-full border border-border/60 bg-card/90 px-1.5 py-0.5 text-[10px] font-semibold text-foreground shadow-sm backdrop-blur"
          style={{ visibility: 'hidden' }}
        >
          <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', ACTIVITY_DOT[agent.activity])} />
          <span className="truncate">{agent.name}</span>
          {agent.activity === 'working' && agent.tool && (
            <span className="truncate font-mono text-[9px] font-normal text-muted-foreground">
              {agent.tool}
            </span>
          )}
        </button>
      ))}
      {model.machines.map((machine) => (
        <div
          key={machine.id}
          ref={bind(`rack:${machine.id}`)}
          className="campus-label absolute left-0 top-0 flex max-w-[160px] items-center gap-1 whitespace-nowrap rounded border border-info/40 bg-card/90 px-1.5 py-0.5 font-mono text-[9px] text-foreground shadow-sm"
          style={{ visibility: 'hidden' }}
        >
          <Server className="h-2.5 w-2.5 text-info" />
          <span className="truncate">{machine.label}</span>
          <span className="text-muted-foreground">
            {machine.busy}/{machine.agentIds.length}
          </span>
        </div>
      ))}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border/40 py-1 text-[11px] last:border-b-0">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 wrap-anywhere text-right font-mono text-foreground">{children}</span>
    </div>
  );
}

export function CampusDetails({
  selection,
  allowKanban,
  model,
  messages,
  unread,
  following,
  travelling,
  activity,
  onActivityFile,
  onClose,
  onFollow,
  onWatch,
  onSelect,
}: {
  selection: Exclude<CampusSelection, { kind: 'station' | 'directory' }>;
  allowKanban: boolean;
  model: CampusModel;
  messages: MailboxMessage[];
  unread: number;
  following: boolean;
  travelling: boolean;
  activity?: CampusDispatch[] | undefined;
  onActivityFile?: ((file: NonNullable<CampusDispatch['file']>) => void) | undefined;
  onClose: () => void;
  onFollow?: (() => void) | undefined;
  onWatch?: ((sessionId: string, label: string) => void) | undefined;
  onSelect: (selection: CampusSelection) => void;
}) {
  const { t } = useAppTranslation();
  const navigation = useSurfaceHost().campusNavigation;
  let title = '';
  let body: ReactNode = null;
  if (selection.kind === 'agent') {
    const agent = model.agents.find((a) => a.id === selection.id);
    if (!agent) return null;
    title = agent.name;
    body = (
      <AgentBody
        agent={agent}
        allowKanban={allowKanban}
        following={following}
        travelling={travelling}
        activity={
          <CampusAgentActivity key={agent.id} events={activity ?? []} onFile={onActivityFile} />
        }
        onFollow={onFollow}
        onWatch={onWatch}
        onSelect={onSelect}
      />
    );
  } else if (selection.kind === 'office') {
    const office = model.offices.find((o) => o.id === selection.id);
    if (!office) return null;
    title = office.label;
    body = (
      <OfficeBody office={office} allowKanban={allowKanban} onWatch={onWatch} onSelect={onSelect} />
    );
  } else if (selection.kind === 'rack') {
    const machine = model.machines.find((m) => m.id === selection.id);
    if (!machine) return null;
    title = machine.label;
    body = <RackBody machine={machine} model={model} onSelect={onSelect} />;
  } else {
    title = t('activity:campus.postOffice');
    body = (
      <>
        {navigation && (
          <WorkspaceButton onClick={() => navigation.openWorkspace('mailbox')}>
            {t('activity:campus.control.open.mailbox')}
          </WorkspaceButton>
        )}
        <Row label={t('activity:campus.unread')}>{unread}</Row>
        <ul className="mt-2 space-y-1.5">
          {messages.slice(0, 6).map((message) => (
            <li
              key={message.id}
              className="rounded border border-border/50 bg-background/60 px-2 py-1 text-[10px]"
            >
              <div className="truncate font-mono text-muted-foreground">
                {message.from} → {message.to}
              </div>
              <div className="truncate text-foreground">{message.subject}</div>
            </li>
          ))}
          {messages.length === 0 && (
            <li className="text-[11px] text-muted-foreground">{t('activity:campus.noMail')}</li>
          )}
        </ul>
      </>
    );
  }
  return (
    <CampusInspector title={title} onClose={onClose}>
      {body}
    </CampusInspector>
  );
}

function AgentBody({
  agent,
  allowKanban,
  following,
  travelling,
  activity,
  onFollow,
  onWatch,
  onSelect,
}: {
  agent: CampusAgent;
  allowKanban: boolean;
  following: boolean;
  travelling: boolean;
  activity: ReactNode;
  onFollow?: (() => void) | undefined;
  onWatch?: ((sessionId: string, label: string) => void) | undefined;
  onSelect: (selection: CampusSelection) => void;
}) {
  const { t } = useAppTranslation();
  const where: Record<CampusAgent['zone'], string> = {
    desk: t('activity:campus.whereDesk'),
    kitchen: t('activity:campus.whereKitchen'),
    garden: t('activity:campus.whereGarden'),
    plaza: t('activity:campus.wherePlaza'),
  };
  return (
    <>
      <div className="mb-2 flex items-center gap-1.5 text-[11px]">
        <span
          className={cn('h-2 w-2 rounded-full', ACTIVITY_DOT[agent.activity])}
          aria-hidden="true"
        />
        <span className="font-medium text-foreground">
          {t(`activity:campus.activity.${agent.activity}`)}
        </span>
        {agent.activity !== 'away' && (
          <span className="text-muted-foreground">
            · {travelling ? t('activity:campus.whereWalking') : where[agent.zone]}
          </span>
        )}
      </div>
      {allowKanban && agent.taskId ? (
        <div className="campus-kanban-standalone">
          <CampusKanbanTask
            key={agent.taskId}
            taskId={agent.taskId}
            title={agent.task ?? agent.taskId}
            subtitle={t('activity:campus.control.station.kanban')}
          />
        </div>
      ) : (
        agent.task && (
          <p className="mb-2 wrap-anywhere text-[11px] leading-snug text-foreground/90">
            {agent.task}
          </p>
        )
      )}
      {agent.tool && agent.activity === 'working' && (
        <Row label={t('activity:campus.tool')}>{agent.tool}</Row>
      )}
      <div className="flex gap-1.5">
        {onFollow && (
          <button
            type="button"
            onClick={onFollow}
            aria-pressed={following}
            className={cn(
              'inline-flex flex-1 items-center justify-center gap-1 rounded-md border px-2 py-1.5 text-[11px] font-medium',
              following
                ? 'border-primary/50 bg-primary/15 text-primary'
                : 'border-border hover:bg-accent',
            )}
          >
            <Crosshair className="h-3.5 w-3.5" aria-hidden="true" /> {t('activity:campus.follow')}
          </button>
        )}
        {agent.sessionId && onWatch && (
          <button
            type="button"
            onClick={() => onWatch(agent.sessionId ?? '', agent.name)}
            className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-border px-2 py-1.5 text-[11px] font-medium hover:bg-accent"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" /> {t('activity:campus.watch')}
          </button>
        )}
      </div>
      {activity}
      <div>
        {agent.model && <Row label={t('activity:campus.model')}>{agent.model}</Row>}
        {agent.provider && (
          <Row label={t('activity:campus.control.provider')}>{agent.provider}</Row>
        )}
        <Row label={t('activity:campus.toolCalls')}>{fmtCompact(agent.toolCalls)}</Row>
        <Row label={t('activity:campus.iteration')}>{agent.iteration}</Row>
        <Row label={t('activity:campus.cost')}>${displayDecimal(agent.costUsd, 2)}</Row>
        {agent.ctxPct !== undefined && (
          <Row label={t('activity:campus.context')}>{Math.round(agent.ctxPct)}%</Row>
        )}
      </div>
      <div className="campus-segments">
        <button
          type="button"
          onClick={() => onSelect({ kind: 'station', id: 'tools', agentId: agent.id })}
        >
          {t('activity:campus.control.station.tools')}
        </button>
        <button
          type="button"
          onClick={() => onSelect({ kind: 'station', id: 'files', agentId: agent.id })}
        >
          {t('activity:campus.control.station.files')}
        </button>
      </div>
    </>
  );
}

function OfficeBody({
  office,
  allowKanban,
  onWatch,
  onSelect,
}: {
  office: CampusOffice;
  allowKanban: boolean;
  onWatch?: ((sessionId: string, label: string) => void) | undefined;
  onSelect: (selection: CampusSelection) => void;
}) {
  const { t } = useAppTranslation();
  const linkedTasks = new Map<string, { title: string; agents: string[] }>();
  if (allowKanban) {
    for (const agent of office.agents) {
      if (!agent.taskId || agent.activity === 'away') continue;
      const link = linkedTasks.get(agent.taskId);
      if (link) link.agents.push(agent.name);
      else
        linkedTasks.set(agent.taskId, { title: agent.task ?? agent.taskId, agents: [agent.name] });
    }
  }
  return (
    <>
      <p className="mb-2 truncate font-mono text-[10px] text-muted-foreground">{office.sublabel}</p>
      {office.branch && (
        <p className="mb-2 flex items-center gap-1 break-all font-mono text-[11px] text-muted-foreground">
          <GitBranch size={13} aria-hidden="true" />
          {office.branch}
        </p>
      )}
      <ul className="space-y-1">
        {office.agents.map((agent) => (
          <li key={agent.id}>
            <button
              type="button"
              onClick={() => onSelect({ kind: 'agent', id: agent.id })}
              className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] hover:bg-accent"
            >
              <span
                className={cn('h-1.5 w-1.5 shrink-0 rounded-full', ACTIVITY_DOT[agent.activity])}
                aria-hidden="true"
              />
              <span className="truncate font-medium text-foreground">{agent.name}</span>
              <span className="ml-auto truncate font-mono text-[9px] text-muted-foreground">
                {agent.activity === 'working'
                  ? (agent.tool ?? '')
                  : t(`activity:campus.activity.${agent.activity}`)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {linkedTasks.size > 0 && (
        <section className="campus-lane" aria-label={t('activity:campus.control.station.kanban')}>
          <h4>{t('activity:campus.control.station.kanban')}</h4>
          <ul className="campus-data-list">
            {[...linkedTasks].map(([taskId, { title, agents }]) => (
              <li key={taskId} className="campus-kanban-item">
                <CampusKanbanTask taskId={taskId} title={title} subtitle={agents.join(', ')} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {office.todos && office.todos.length > 0 && (
        <ul className="campus-data-list">
          {office.todos.slice(0, 6).map((todo) => (
            <li
              key={todo.id}
              className={
                todo.status === 'completed' ? 'text-muted-foreground line-through' : undefined
              }
            >
              {todo.content}
            </li>
          ))}
        </ul>
      )}
      {office.sessionId && onWatch && (
        <button
          type="button"
          onClick={() => onWatch(office.sessionId ?? '', office.label)}
          className="mt-2.5 inline-flex w-full items-center justify-center gap-1 rounded-md border border-border px-2 py-1.5 text-[11px] font-medium hover:bg-accent"
        >
          <Eye className="h-3.5 w-3.5" aria-hidden="true" /> {t('activity:campus.watch')}
        </button>
      )}
    </>
  );
}

function RackBody({
  machine,
  model,
  onSelect,
}: {
  machine: CampusMachine;
  model: CampusModel;
  onSelect: (selection: CampusSelection) => void;
}) {
  const { t } = useAppTranslation();
  return (
    <>
      {machine.provider && (
        <Row label={t('activity:campus.control.provider')}>{machine.provider}</Row>
      )}
      <Row label={t('activity:campus.busy')}>
        {machine.busy}/{machine.agentIds.length}
      </Row>
      <ul className="mt-2 space-y-1">
        {machine.agentIds.map((id) => {
          const agent = model.agents.find((a) => a.id === id);
          if (!agent) return null;
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => onSelect({ kind: 'agent', id })}
                className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] hover:bg-accent"
              >
                <span
                  className={cn('h-1.5 w-1.5 rounded-full', ACTIVITY_DOT[agent.activity])}
                  aria-hidden="true"
                />
                {agent.name}
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
