import {
  Cable,
  ChevronDown,
  Database,
  FolderOpen,
  GitPullRequest,
  KanbanSquare,
  List,
  Mail,
  Server,
  Users,
  X,
} from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { useAppTranslation } from '../../lib/i18n';
import { agentModelLabel } from '../OfficeMapCanvas/model-label';
import type { CampusAgent } from './campus-model';
import { CAMPUS_STATION_IDS, type CampusStation } from './campus-stations';
import type { CampusSelection } from './three/campus-scene';

const STATION_ICONS = {
  tools: Cable,
  memory: Database,
  kanban: KanbanSquare,
  files: FolderOpen,
  github: GitPullRequest,
  providers: Server,
};

export function CampusDock({
  selection,
  agents,
  unread,
  activityOpen,
  onToggleActivity,
  onSelect,
}: {
  selection: CampusSelection | null;
  agents: number;
  unread: number;
  activityOpen: boolean;
  onToggleActivity: () => void;
  onSelect: (selection: CampusSelection) => void;
}) {
  const { t } = useAppTranslation();
  const resources = useRef<HTMLDetailsElement>(null);
  const button = (target: CampusSelection, label: string, Icon: typeof Users, count: number) => (
    <button
      type="button"
      className="campus-dock-button"
      key={target.id}
      aria-pressed={selection?.kind === target.kind && selection.id === target.id}
      onClick={() => {
        if (resources.current) resources.current.open = false;
        onSelect(target);
      }}
    >
      <Icon size={16} aria-hidden="true" />
      <span>{label}</span>
      {count > 0 && <span className="campus-dock-count">{count}</span>}
    </button>
  );
  return (
    <nav className="campus-dock" aria-label={t('activity:campus.control.directory')}>
      {button(
        { kind: 'directory', id: 'agents' },
        t('activity:campus.control.agents'),
        Users,
        agents,
      )}
      {button({ kind: 'mailbox', id: 'mailbox' }, t('activity:campus.control.mail'), Mail, unread)}
      <button
        type="button"
        className="campus-dock-button"
        aria-expanded={activityOpen}
        onClick={() => {
          if (resources.current) resources.current.open = false;
          onToggleActivity();
        }}
      >
        <List size={16} aria-hidden="true" />
        {t('activity:campus.control.tools.activity')}
      </button>
      <details
        className="campus-resources"
        ref={resources}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !resources.current?.open) return;
          event.stopPropagation();
          resources.current.open = false;
          resources.current.querySelector('summary')?.focus();
        }}
      >
        <summary className="campus-dock-button">
          <FolderOpen size={16} aria-hidden="true" />
          {t('activity:campus.control.project')}
          <ChevronDown size={13} aria-hidden="true" />
        </summary>
        <div className="campus-resource-list">
          {CAMPUS_STATION_IDS.map((id) =>
            button(
              { kind: 'station', id },
              t(`activity:campus.control.station.${id}`),
              STATION_ICONS[id],
              0,
            ),
          )}
        </div>
      </details>
    </nav>
  );
}

export function CampusInspector({
  title,
  icon: Icon,
  station,
  onClose,
  children,
}: {
  title: string;
  icon?: typeof Users | undefined;
  station?: CampusStation | undefined;
  children: ReactNode;
  onClose: () => void;
}) {
  const { t } = useAppTranslation();
  const HeaderIcon = station ? STATION_ICONS[station] : Icon;
  return (
    <aside aria-label={title} className="campus-inspector">
      <header className="campus-inspector-header">
        {HeaderIcon && <HeaderIcon size={17} aria-hidden="true" />}
        <h3 title={title}>{title}</h3>
        <button
          type="button"
          className="campus-icon-button"
          aria-label={t('activity:campus.close')}
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </header>
      <div className="campus-inspector-body">{children}</div>
    </aside>
  );
}

const ACTIVITY_ORDER: Record<CampusAgent['activity'], number> = {
  blocked: 0,
  working: 1,
  break: 2,
  away: 3,
};

export function CampusDirectory({
  agents,
  onAgent,
  onSample,
}: {
  agents: CampusAgent[];
  onAgent: (id: string) => void;
  onSample: () => void;
}) {
  const { t } = useAppTranslation();
  const [filter, setFilter] = useState('');
  const query = filter.trim().toLowerCase();
  const matches = agents
    .filter((agent) =>
      `${agent.name} ${agent.model ?? ''} ${agent.provider ?? ''} ${agent.task ?? ''} ${agent.tool ?? ''}`
        .toLowerCase()
        .includes(query),
    )
    .sort(
      (a, b) =>
        ACTIVITY_ORDER[a.activity] - ACTIVITY_ORDER[b.activity] || a.name.localeCompare(b.name),
    );
  return (
    <>
      {agents.length > 0 && (
        <input
          type="search"
          className="campus-search"
          aria-label={t('activity:campus.control.filterAgents')}
          placeholder={t('activity:campus.control.filterAgents')}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
      )}
      <ul className="campus-data-list">
        {matches.map((agent) => (
          <li key={agent.id} className="campus-directory-item">
            <button type="button" onClick={() => onAgent(agent.id)}>
              <span className="campus-data-row flex-wrap justify-between">
                <strong className="min-w-0 wrap-anywhere">{agent.name}</strong>
                <span className={`campus-agent-status is-${agent.activity}`}>
                  {t(`activity:campus.activity.${agent.activity}`)}
                </span>
              </span>
              <span className="block break-all text-muted-foreground">
                {agentModelLabel(agent.provider, agent.model)}
              </span>
              {(agent.tool || agent.task) && (
                <span className="block wrap-anywhere">{agent.tool ?? agent.task}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {matches.length === 0 && (
        <p className="campus-notice">
          {t(agents.length ? 'activity:campus.control.noMatches' : 'activity:campus.emptyHint')}
        </p>
      )}
      {agents.length === 0 && (
        <button type="button" className="campus-workspace-button" onClick={onSample}>
          {t('activity:campus.showSample')}
        </button>
      )}
    </>
  );
}
