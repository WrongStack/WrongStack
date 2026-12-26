import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  FolderGit2,
  FolderPlus,
  Layers3,
  Plus,
  Terminal,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useDesktopText } from './desktop-i18n';
import {
  PINNED_SESSIONS_KEY,
  readPinnedSessions,
  sortSessions,
  writePinnedSessions,
} from './model';
import { addProject, native } from './platform';
import { Metric, SessionCard } from './SessionCard';
import { Badge, Button, SearchField, Tabs, TabsList, TabsTrigger } from './ui';
import type { DesktopController } from './useDesktop';

export function FleetPanel({ vm }: { vm: DesktopController }) {
  const {
    snapshot,
    project,
    selected,
    filter,
    setFilter,
    search,
    setSearch,
    pending,
    run,
    newSession,
    active,
    attention,
    sessions,
    jumpToSession,
  } = vm;
  const { t } = useDesktopText();
  const searchInput = useRef<HTMLInputElement>(null);
  const filtered = Boolean(search) || filter !== 'all';
  const [pinned, setPinned] = useState<string[]>([]);
  useEffect(() => {
    setPinned(readPinnedSessions());
    const sync = (event: StorageEvent) => {
      if (event.key === PINNED_SESSIONS_KEY || event.key === null) setPinned(readPinnedSessions());
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  const togglePin = (id: string) => {
    // Windows share this storage: start from what is persisted now, not from
    // the copy this window read at mount, or one window erases another's pins.
    const current = readPinnedSessions();
    const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
    writePinnedSessions(next);
    setPinned(next);
  };
  const projects = snapshot.projects.filter(
    (item) =>
      (!project || item.id === project) &&
      sessions.some((session) => session.projectId === item.id),
  );
  const liveAgents = active.filter((session) => session.kind === 'agent').length;
  const busyProjects = new Set(active.map((session) => session.projectId)).size;
  const midnight = new Date().setHours(0, 0, 0, 0);
  const startedToday = snapshot.sessions.filter((session) => session.createdAt >= midnight).length;
  return (
    <section className="sessions-region" aria-label={t('fleetView.sessionsLabel')}>
      <div className="metrics-strip fleet-kpis">
        <Metric
          icon={<Activity size={14} />}
          label={t(active.length === 1 ? 'fleetView.activeOne' : 'fleetView.activeMany')}
          value={active.length}
          live={active.length > 0}
          note={t('fleetView.kpi.liveNote', {
            agents: liveAgents,
            terminals: active.length - liveAgents,
          })}
        />
        <Metric
          icon={<AlertTriangle size={14} />}
          label={t('fleetView.kpi.attention')}
          value={attention.length}
          tone={attention.length ? 'warning' : 'muted'}
          note={t('fleetView.kpi.attentionNote')}
          // The tile is the way to those sessions; a "2 need attention →" link under it repeated it.
          onOpen={attention.length ? () => setFilter('attention') : undefined}
          description={t('fleetView.needAttention', { count: attention.length })}
        />
        <Metric
          icon={<FolderGit2 size={14} />}
          label={t(
            snapshot.projects.length === 1 ? 'fleetView.projectOne' : 'fleetView.projectMany',
          )}
          value={snapshot.projects.length}
          tone="info"
          segments={[
            { value: busyProjects, tone: 'info', label: t('fleetView.status.active') },
            {
              value: snapshot.projects.length - busyProjects,
              tone: 'muted',
              label: t('fleetView.status.stopped'),
            },
          ]}
          note={t('fleetView.kpi.projectsNote', { count: busyProjects })}
        />
        <Metric
          icon={<CalendarClock size={14} />}
          label={t('fleetView.kpi.today')}
          value={startedToday}
          tone="success"
          // "Started today 4 · 4 sessions in total" said the same number twice.
          note={
            snapshot.sessions.length === startedToday
              ? undefined
              : t('fleetView.kpi.totalNote', { count: snapshot.sessions.length })
          }
        />
      </div>
      <div className="section-toolbar flex flex-wrap items-center justify-between gap-3">
        <Tabs value={filter} onValueChange={setFilter}>
          <TabsList aria-label={t('fleetView.filterSessions')}>
            {[
              { id: 'all', label: t('fleetView.tab.all') },
              { id: 'active', label: t('fleetView.tab.active') },
              { id: 'attention', label: t('fleetView.tab.attention') },
              { id: 'history', label: t('fleetView.tab.history') },
            ].map((item) => (
              <TabsTrigger key={item.id} value={item.id}>
                {item.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="flex flex-1 flex-wrap items-center justify-end gap-2 sm:flex-initial">
          <SearchField
            ref={searchInput}
            className="w-full sm:w-[220px]"
            aria-label={t('fleetView.searchSessions')}
            value={search}
            onChange={setSearch}
            onClear={() => setSearch('')}
            placeholder={t('fleetView.findSession')}
          />
          <Button
            variant="secondary"
            size="md"
            className="overview-terminal"
            disabled={!native || !snapshot.projects.length}
            onClick={() => newSession(undefined, 'terminal')}
          >
            <Terminal size={14} />
            {t('fleetView.openTerminal')}
          </Button>
        </div>
      </div>
      {projects.map((item) => (
        <section
          className="project-session-group"
          key={item.id}
          aria-label={t('fleetView.groupSessions', { name: item.name })}
        >
          <header>
            <div className="flex min-w-0 items-center gap-2.5">
              <span className={`project-symbol color-${snapshot.projects.indexOf(item) % 4}`}>
                {item.name.slice(0, 1).toUpperCase()}
              </span>
              <h2 title={item.name}>{item.name}</h2>
              <Badge tone="neutral">
                {sessionCount(
                  t,
                  sessions.filter((session) => session.projectId === item.id).length,
                )}
              </Badge>
            </div>
            <Button
              variant="ghost"
              size="xs"
              disabled={!native || pending}
              onClick={() => newSession(item.id)}
            >
              <Plus size={13} />
              {t('fleetView.newSession')}
            </Button>
          </header>
          <div className="session-grid">
            {sortSessions(
              sessions.filter((session) => session.projectId === item.id),
              pinned,
            ).map((session) => (
              <SessionCard
                key={session.id}
                session={session}
                name={item.name}
                selected={selected === session.id}
                pinned={pinned.includes(session.id)}
                onOpen={() => jumpToSession(session)}
                onLaunch={() => jumpToSession(session)}
                onTogglePin={() => togglePin(session.id)}
              />
            ))}
          </div>
        </section>
      ))}
      {!sessions.length && (
        <div className="empty-state">
          <div className="empty-illustration">
            <Layers3 size={30} />
          </div>
          <h2>
            {filtered
              ? t('fleetView.empty.noMatch')
              : snapshot.projects.length
                ? t('fleetView.empty.welcome')
                : t('fleetView.empty.noProjects')}
          </h2>
          <p>{filtered ? t('fleetView.empty.tryFilter') : t('fleetView.empty.start')}</p>
          {filtered ? (
            <Button
              variant="secondary"
              onClick={() => {
                setSearch('');
                setFilter('all');
                searchInput.current?.focus();
              }}
            >
              {t('fleetView.tab.all')}
            </Button>
          ) : (
            <Button
              variant="primary"
              size="md"
              disabled={!native || pending}
              onClick={() => (snapshot.projects.length ? newSession() : void run(addProject))}
            >
              {snapshot.projects.length ? <Plus size={15} /> : <FolderPlus size={15} />}
              {snapshot.projects.length
                ? t('fleetView.createSession')
                : t('fleetView.addFirstProject')}
              <ArrowRight size={14} />
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

function sessionCount(t: (key: string, values: { count: number }) => string, count: number) {
  return t(count === 1 ? 'fleetView.sessionOne' : 'fleetView.sessionMany', { count });
}
