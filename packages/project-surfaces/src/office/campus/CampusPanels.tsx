/**
 * The 2D chrome over the 3D campus: the identity/stats card, the toolbar, the legend, the
 * detail panel for whatever is selected, and the agent/rack labels the scene positions.
 */

import {
  Building2,
  Coffee,
  Crosshair,
  Eye,
  Mail,
  Moon,
  Server,
  Sparkles,
  Sun,
  SunMoon,
  Tags,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { displayDecimal, useAppTranslation } from '../../lib/i18n';
import { cn } from '../../lib/utils';
import { fmtCompact } from '../OfficeMapCanvas/utils.js';
import type { MailboxMessage } from '../types';
import type { CampusAgent, CampusMachine, CampusModel, CampusOffice } from './campus-model';
import type { CampusSelection } from './three/campus-scene';
import type { CampusTimeMode } from './three/sky';

const ACTIVITY_DOT: Record<CampusAgent['activity'], string> = {
  working: 'bg-success',
  blocked: 'bg-destructive',
  break: 'bg-warning',
  away: 'bg-muted-foreground',
};

const CARD = 'rounded-lg border border-border/70 bg-card/90 shadow-lg backdrop-blur-md';

export function CampusIdentity({
  project,
  model,
  sample,
}: {
  project: string | undefined;
  model: CampusModel;
  sample: boolean;
}) {
  const { t } = useAppTranslation();
  const { stats } = model;
  return (
    <div className={cn(CARD, 'pointer-events-auto px-3.5 py-2.5')}>
      <div className="flex items-center gap-2 text-xs font-bold text-foreground">
        <Building2 className="h-4 w-4 text-primary" aria-hidden="true" />
        <span className="truncate">{project ?? t('activity:campus.title')}</span>
        {sample && (
          <span className="rounded-full border border-warning/50 bg-warning/15 px-1.5 py-px text-[9px] font-semibold uppercase tracking-wide text-warning">
            {t('activity:campus.sampleBadge')}
          </span>
        )}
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
  onClick,
  title,
  children,
}: {
  active?: boolean | undefined;
  onClick: () => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={active}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium transition-colors',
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
  sample,
  onToggleSample,
  onOverview,
}: {
  timeMode: CampusTimeMode;
  onTimeMode: (mode: CampusTimeMode) => void;
  showLabels: boolean;
  onToggleLabels: () => void;
  sample: boolean;
  onToggleSample: () => void;
  onOverview: () => void;
}) {
  const { t } = useAppTranslation();
  const modes: Array<{ id: CampusTimeMode; icon: typeof Sun; label: string }> = [
    { id: 'auto', icon: SunMoon, label: t('activity:campus.timeAuto') },
    { id: 'day', icon: Sun, label: t('activity:campus.timeDay') },
    { id: 'night', icon: Moon, label: t('activity:campus.timeNight') },
  ];
  return (
    <div className={cn(CARD, 'pointer-events-auto flex flex-wrap items-center gap-0.5 p-1')}>
      <ToolButton onClick={onOverview} title={t('activity:campus.overviewTitle')}>
        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
        {t('activity:campus.overview')}
      </ToolButton>
      <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
      {modes.map(({ id, icon: Icon, label }) => (
        <ToolButton key={id} active={timeMode === id} onClick={() => onTimeMode(id)} title={label}>
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden lg:inline">{label}</span>
        </ToolButton>
      ))}
      <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
      <ToolButton
        active={showLabels}
        onClick={onToggleLabels}
        title={t('activity:campus.labelsTitle')}
      >
        <Tags className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden lg:inline">{t('activity:campus.labels')}</span>
      </ToolButton>
      <ToolButton active={sample} onClick={onToggleSample} title={t('activity:campus.sampleTitle')}>
        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden lg:inline">{t('activity:campus.sample')}</span>
      </ToolButton>
    </div>
  );
}

export function CampusLegend() {
  const { t } = useAppTranslation();
  return (
    <div
      className={cn(
        CARD,
        'pointer-events-auto hidden px-3 py-2 text-[10px] text-muted-foreground sm:block',
      )}
    >
      <div className="mb-1 font-semibold uppercase tracking-wide text-foreground">
        {t('activity:campus.legend')}
      </div>
      <div className="grid gap-0.5">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rotate-45 bg-success" aria-hidden="true" />{' '}
          {t('activity:campus.legendWorking')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rotate-45 bg-destructive" aria-hidden="true" />{' '}
          {t('activity:campus.legendBlocked')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Coffee className="h-2.5 w-2.5 text-warning" aria-hidden="true" />{' '}
          {t('activity:campus.legendBreak')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Mail className="h-2.5 w-2.5 text-destructive" aria-hidden="true" />{' '}
          {t('activity:campus.legendMail')}
        </span>
      </div>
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
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {model.agents.map((agent) => (
        <button
          key={agent.id}
          type="button"
          tabIndex={-1}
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
          className="campus-label absolute left-0 top-0 flex items-center gap-1 whitespace-nowrap rounded border border-info/40 bg-card/90 px-1.5 py-0.5 font-mono text-[9px] text-foreground shadow-sm"
          style={{ visibility: 'hidden' }}
        >
          <Server className="h-2.5 w-2.5 text-info" />
          {machine.label}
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
      <span className="min-w-0 truncate text-right font-mono text-foreground">{children}</span>
    </div>
  );
}

export function CampusDetails({
  selection,
  model,
  messages,
  unread,
  following,
  onClose,
  onFollow,
  onWatch,
  onSelect,
}: {
  selection: CampusSelection;
  model: CampusModel;
  messages: MailboxMessage[];
  unread: number;
  following: boolean;
  onClose: () => void;
  onFollow: () => void;
  onWatch: (sessionId: string, label: string) => void;
  onSelect: (selection: CampusSelection) => void;
}) {
  const { t } = useAppTranslation();
  let title = '';
  let body: ReactNode = null;
  if (selection.kind === 'agent') {
    const agent = model.agents.find((a) => a.id === selection.id);
    if (!agent) return null;
    title = agent.name;
    body = <AgentBody agent={agent} following={following} onFollow={onFollow} onWatch={onWatch} />;
  } else if (selection.kind === 'office') {
    const office = model.offices.find((o) => o.id === selection.id);
    if (!office) return null;
    title = office.label;
    body = <OfficeBody office={office} onWatch={onWatch} onSelect={onSelect} />;
  } else if (selection.kind === 'rack') {
    const machine = model.machines.find((m) => m.id === selection.id);
    if (!machine) return null;
    title = machine.label;
    body = <RackBody machine={machine} model={model} onSelect={onSelect} />;
  } else {
    title = t('activity:campus.postOffice');
    body = (
      <>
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
    <div className={cn(CARD, 'pointer-events-auto w-[min(300px,calc(100vw-2rem))] p-3')}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="truncate text-sm font-bold text-foreground">{title}</h3>
        <button
          type="button"
          onClick={onClose}
          title={t('activity:campus.close')}
          className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {body}
    </div>
  );
}

function AgentBody({
  agent,
  following,
  onFollow,
  onWatch,
}: {
  agent: CampusAgent;
  following: boolean;
  onFollow: () => void;
  onWatch: (sessionId: string, label: string) => void;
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
        <span className="text-muted-foreground">· {where[agent.zone]}</span>
      </div>
      {agent.task && (
        <p className="mb-2 line-clamp-3 text-[11px] leading-snug text-foreground/90">
          {agent.task}
        </p>
      )}
      {agent.tool && agent.activity === 'working' && (
        <Row label={t('activity:campus.tool')}>{agent.tool}</Row>
      )}
      {agent.model && <Row label={t('activity:campus.model')}>{agent.model}</Row>}
      <Row label={t('activity:campus.toolCalls')}>{fmtCompact(agent.toolCalls)}</Row>
      <Row label={t('activity:campus.iteration')}>{agent.iteration}</Row>
      <Row label={t('activity:campus.cost')}>${displayDecimal(agent.costUsd, 2)}</Row>
      {agent.ctxPct !== undefined && (
        <Row label={t('activity:campus.context')}>{Math.round(agent.ctxPct)}%</Row>
      )}
      <div className="mt-2.5 flex gap-1.5">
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
        {agent.sessionId && (
          <button
            type="button"
            onClick={() => onWatch(agent.sessionId ?? '', agent.name)}
            className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-border px-2 py-1.5 text-[11px] font-medium hover:bg-accent"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" /> {t('activity:campus.watch')}
          </button>
        )}
      </div>
    </>
  );
}

function OfficeBody({
  office,
  onWatch,
  onSelect,
}: {
  office: CampusOffice;
  onWatch: (sessionId: string, label: string) => void;
  onSelect: (selection: CampusSelection) => void;
}) {
  const { t } = useAppTranslation();
  return (
    <>
      <p className="mb-2 truncate font-mono text-[10px] text-muted-foreground">{office.sublabel}</p>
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
      {office.sessionId && (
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
