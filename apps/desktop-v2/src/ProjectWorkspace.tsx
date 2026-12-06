import {
  Activity,
  ArrowRight,
  BookOpen,
  Brain,
  Folder,
  KanbanSquare,
  Network,
  Plus,
  Settings,
  Terminal,
  Workflow,
} from 'lucide-react';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AdrPending } from './AdrPending';
import { useDesktopText } from './desktop-i18n';
import { displayPath } from './display-path';
import { projectHttp } from './engine-http';
import { entries, record } from './engine-values';
import { MailboxUnread } from './MailboxUnread';
import { isLive, type Project, sessionStatus, sessionTitle, sortSessions } from './model';
import { ProjectBreadcrumb } from './ProjectBreadcrumb';
import type { KanbanFocus } from './ProjectKanban';
import { ProjectToolsMenu } from './ProjectToolsMenu';
import {
  projectFormDraftStorage,
  requirementDraftStorage,
  requirementRecordDraftStorage,
} from './platform';
import { RuntimeGate } from './RuntimeGate';
import { Metric } from './SessionCard';
import { Button } from './ui';
import type { DesktopController } from './useDesktop';
import { useProjectEngine } from './useEngine';
import './project-overview.css';

const AutomationWorkspace = lazy(() =>
  import('./AutomationWorkspace').then((module) => ({ default: module.AutomationWorkspace })),
);
const ProjectKit = lazy(() =>
  import('./ProjectKit').then((module) => ({ default: module.ProjectKit })),
);
const ProjectGitHub = lazy(() =>
  import('./ProjectGitHub').then((module) => ({ default: module.ProjectGitHub })),
);
const ProjectDeadCode = lazy(() =>
  import('./ProjectDeadCode').then((module) => ({ default: module.ProjectDeadCode })),
);
const ProjectDesignStudio = lazy(() =>
  import('./ProjectDesignStudio').then((module) => ({ default: module.ProjectDesignStudio })),
);
const ProjectChimera = lazy(() =>
  import('./ProjectChimera').then((module) => ({ default: module.ProjectChimera })),
);
const ProjectSessionHistory = lazy(() =>
  import('./ProjectSessionHistory').then((module) => ({ default: module.ProjectSessionHistory })),
);
const ProjectTechStack = lazy(() =>
  import('./ProjectTechStack').then((module) => ({ default: module.ProjectTechStack })),
);
// Every page is its own chunk. One workspace chunk carried all of them, so opening any
// project page parsed and evaluated the code of the other twenty-five first.
const FileWorkspace = lazy(() =>
  import('./FileWorkspace').then((module) => ({ default: module.FileWorkspace })),
);
const ProjectAdr = lazy(() =>
  import('./ProjectAdr').then((module) => ({ default: module.ProjectAdr })),
);
const ProjectAgentWorkspace = lazy(() =>
  import('./ProjectAgentWorkspace').then((module) => ({ default: module.ProjectAgentWorkspace })),
);
const ProjectAnalytics = lazy(() =>
  import('./ProjectAnalytics').then((module) => ({ default: module.ProjectAnalytics })),
);
const ProjectLoom = lazy(() =>
  import('./ProjectLoom').then((module) => ({ default: module.ProjectLoom })),
);
const ProjectAtlas = lazy(() =>
  import('./ProjectAtlas').then((module) => ({ default: module.ProjectAtlas })),
);
const ProjectChronicle = lazy(() =>
  import('./ProjectChronicle').then((module) => ({ default: module.ProjectChronicle })),
);
const ProjectDiagnostics = lazy(() =>
  import('./ProjectDiagnostics').then((module) => ({ default: module.ProjectDiagnostics })),
);
const ProjectGoals = lazy(() =>
  import('./ProjectGoals').then((module) => ({ default: module.ProjectGoals })),
);
const ProjectKanban = lazy(() =>
  import('./ProjectKanban').then((module) => ({ default: module.ProjectKanban })),
);
const ProjectMailbox = lazy(() =>
  import('./ProjectMailbox').then((module) => ({ default: module.ProjectMailbox })),
);
const ProjectOffice = lazy(() =>
  import('./ProjectOffice').then((module) => ({ default: module.ProjectOffice })),
);
const ProjectSage = lazy(() =>
  import('./ProjectSage').then((module) => ({ default: module.ProjectSage })),
);
const ProjectSdd = lazy(() =>
  import('./ProjectSdd').then((module) => ({ default: module.ProjectSdd })),
);
const ProjectWorktrees = lazy(() =>
  import('./ProjectWorktrees').then((module) => ({ default: module.ProjectWorktrees })),
);
const PromptWorkspace = lazy(() =>
  import('./PromptWorkspace').then((module) => ({ default: module.PromptWorkspace })),
);
const SkillLibrary = lazy(() =>
  import('./SkillLibrary').then((module) => ({ default: module.SkillLibrary })),
);

export function ProjectWorkspace({ project, vm }: { project: Project; vm: DesktopController }) {
  const [promptsOpen, setPromptsOpen] = useState(false);
  return (
    <div className="project-workspace">
      {/* The overview's own header names the project; a page under it gets the way back. */}
      {vm.projectPage !== 'overview' && (
        <div className="project-context-bar">
          <ProjectBreadcrumb project={project} vm={vm} />
        </div>
      )}
      <RuntimeGate scope="project" projectId={project.id}>
        <ProjectContent project={project} vm={vm} onOpenPrompts={() => setPromptsOpen(true)} />
      </RuntimeGate>
      {promptsOpen && (
        // Its own boundary: the prompt library loading must not hide the page behind it.
        <Suspense fallback={null}>
          <PromptWorkspace
            key={project.id}
            projectId={project.id}
            sessionId=""
            kind="library"
            onClose={() => setPromptsOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
function ProjectContent({
  project,
  vm,
  onOpenPrompts,
}: {
  project: Project;
  vm: DesktopController;
  /** Opens the project's prompt library, which needs no session. */
  onOpenPrompts: () => void;
}) {
  const { state, send, command } = useProjectEngine(project.id, vm.reportError);
  const { t } = useDesktopText();
  const projectSessions = vm.snapshot.sessions.filter((item) => item.projectId === project.id);
  const http = useMemo(() => projectHttp(project.id), [project.id]);
  const requirementDrafts = useMemo(() => requirementDraftStorage(project.id), [project.id]);
  const resourceInputStorage = useCallback(
    (formKey: string) => projectFormDraftStorage(project.id, formKey),
    [project.id],
  );
  const recordDraftStorage = useCallback(
    (id: string) => requirementRecordDraftStorage(project.id, id),
    [project.id],
  );
  // A line, when known, opens the file scrolled to and marking that source line.
  const [fileTarget, setFileTargetState] = useState({ path: '', line: 0, endLine: 0 }),
    [memoryTarget, setMemoryTarget] = useState('');
  // Cross-links between run mirror boards and the Goal/SDD views that own the runs.
  const [kanbanFocus, setKanbanFocus] = useState<KanbanFocus | null>(null),
    [goalTarget, setGoalTarget] = useState(''),
    [historyTarget, setHistoryTarget] = useState('');
  // A history focus applies to the visit it was made for.
  useEffect(() => {
    if (vm.projectPage !== 'history') setHistoryTarget('');
  }, [vm.projectPage]);
  const setFileTarget = (path: string, line = 0, endLine = 0) =>
    setFileTargetState({ path, line, endLine });
  useEffect(() => {
    if (vm.projectPage !== 'files' && vm.projectPage !== 'changes') setFileTarget('');
  }, [vm.projectPage]);
  // Every page shares one scroller; a page opened from far down the overview starts at its top.
  const pageContent = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (pageContent.current) pageContent.current.scrollTop = 0;
  }, [vm.projectPage, project.id]);
  if (!state.connected)
    return (
      <div className="runtime-state">
        <h2>{t('project.opening', { name: project.name })}</h2>
        <p>{t('project.gettingReady')}</p>
      </div>
    );
  return (
    <div className="project-page-content" ref={pageContent}>
      {/* Each page is its own chunk now; the wait for one reads like the runtime gate's. */}
      <Suspense fallback={<p role="status">{t('project.gettingReady')}</p>}>
        {vm.projectPage === 'files' || vm.projectPage === 'changes' ? (
          <FileWorkspace
            command={command}
            send={send}
            state={state}
            scopeKey={project.root}
            projectId={project.id}
            mode={vm.projectPage}
            initialPath={fileTarget.path}
            {...(fileTarget.line ? { initialLine: fileTarget.line } : {})}
            {...(fileTarget.endLine ? { initialEndLine: fileTarget.endLine } : {})}
          />
        ) : vm.projectPage === 'chronicle' ? (
          <ProjectChronicle
            command={command}
            onOpenFile={(path) => {
              setFileTarget(path);
              vm.setProjectPage('files');
            }}
            onOpenSession={(sessionId) => {
              setHistoryTarget(sessionId);
              vm.setProjectPage('history');
            }}
          />
        ) : vm.projectPage === 'mailbox' ? (
          <ProjectMailbox key={project.id} command={command} projectId={project.id} state={state} />
        ) : vm.projectPage === 'worktrees' ? (
          <ProjectWorktrees key={project.id} state={state} send={send} />
        ) : vm.projectPage === 'office' ? (
          <ProjectOffice
            project={project}
            sessions={projectSessions}
            http={http}
            navigation={{
              openWorkspace: (destination) => {
                if (destination === 'providers' || destination === 'tools')
                  vm.openWrongStackSettings();
                else vm.setProjectPage(destination);
              },
              openFile: (path, line, endLine) => {
                setFileTarget(path, line, endLine);
                vm.setProjectPage('files');
              },
            }}
          />
        ) : vm.projectPage === 'diagnostics' ? (
          <ProjectDiagnostics
            projectId={project.id}
            http={http}
            sessions={projectSessions}
            layout={vm.snapshot.layout}
            draftDiagnostics={vm.draftDiagnostics}
          />
        ) : vm.projectPage === 'analytics' ? (
          <ProjectAnalytics projectId={project.id} http={http} />
        ) : vm.projectPage === 'roster' || vm.projectPage === 'live-fleet' ? (
          <ProjectAgentWorkspace
            project={project}
            vm={vm}
            command={command}
            http={http}
            events={state.results}
            nativeSessions={projectSessions}
            carrierId={state.sessionId}
            tab={vm.projectPage === 'live-fleet' ? 'live' : 'roster'}
            onTab={(tab) => vm.setProjectPage(tab === 'live' ? 'live-fleet' : 'roster')}
            onOpenFile={(path) => {
              setFileTarget(path);
              vm.setProjectPage('files');
            }}
          />
        ) : vm.projectPage === 'techstack' ? (
          <Suspense
            fallback={
              <p role="status">{t('project.openingPage', { page: t('pages.techstack') })}</p>
            }
          >
            <ProjectTechStack
              key={project.id}
              http={http}
              projectId={project.id}
              events={state.results}
              onOpenFile={(path) => {
                setFileTarget(path);
                vm.setProjectPage('files');
              }}
            />
          </Suspense>
        ) : vm.projectPage === 'deadcode' ? (
          <Suspense
            fallback={
              <p role="status">{t('project.openingPage', { page: t('pages.deadcode') })}</p>
            }
          >
            <ProjectDeadCode
              key={project.id}
              http={http}
              projectId={project.id}
              sessions={projectSessions}
              onPrepare={(id, text) => vm.prepareProjectRequest(project.id, id, text)}
              onNewSession={() => vm.newSession(project.id)}
              onOpenFile={(path, line, endLine) => {
                setFileTarget(path, line, endLine);
                vm.setProjectPage('files');
              }}
            />
          </Suspense>
        ) : vm.projectPage === 'design' ? (
          <Suspense
            fallback={<p role="status">{t('project.openingPage', { page: t('pages.design') })}</p>}
          >
            <ProjectDesignStudio
              key={project.id}
              projectId={project.id}
              command={command}
              sessions={projectSessions}
              onPrepare={(id, text) => vm.prepareProjectRequest(project.id, id, text)}
              onNewSession={() => vm.newSession(project.id)}
              onOpenFile={(path) => {
                setFileTarget(path);
                vm.setProjectPage('files');
              }}
            />
          </Suspense>
        ) : vm.projectPage === 'history' ? (
          <Suspense
            fallback={<p role="status">{t('project.openingPage', { page: t('pages.history') })}</p>}
          >
            <ProjectSessionHistory
              key={`${project.id}:${historyTarget}`}
              focusSessionId={historyTarget}
              projectId={project.id}
              carrierId={state.sessionId}
              command={command}
              sessions={projectSessions}
              onOpen={vm.jumpToSession}
              onPrepare={(id, text) => vm.prepareProjectRequest(project.id, id, text)}
              onNewSession={() => vm.newSession(project.id)}
              onOpenFile={(path) => {
                setFileTarget(path);
                vm.setProjectPage('files');
              }}
            />
          </Suspense>
        ) : vm.projectPage === 'reviews' ? (
          <Suspense
            fallback={<p role="status">{t('project.openingPage', { page: t('pages.reviews') })}</p>}
          >
            <ProjectChimera
              key={project.id}
              focusReportId={
                vm.projectReportTarget?.projectId === project.id
                  ? vm.projectReportTarget.reportId
                  : ''
              }
              command={command}
              projectId={project.id}
              events={state.results}
              sessions={projectSessions}
              onPrepare={(id, text) => vm.prepareProjectRequest(project.id, id, text)}
              onNewSession={() => vm.newSession(project.id)}
              onOpenFile={(path, line) => {
                setFileTarget(path, line);
                vm.setProjectPage('files');
              }}
            />
          </Suspense>
        ) : vm.projectPage === 'github' ? (
          <Suspense
            fallback={<p role="status">{t('project.openingPage', { page: t('pages.github') })}</p>}
          >
            <ProjectGitHub
              key={project.id}
              projectId={project.id}
              http={http}
              sessions={projectSessions}
              onPrepare={(id, text) => vm.prepareProjectRequest(project.id, id, text)}
              onNewSession={() => vm.newSession(project.id)}
            />
          </Suspense>
        ) : vm.projectPage === 'kit' ? (
          <Suspense
            fallback={<p role="status">{t('project.openingPage', { page: t('pages.kit') })}</p>}
          >
            <ProjectKit
              key={project.id}
              projectId={project.id}
              http={http}
              sessions={projectSessions}
              onPrepare={(id, text) => vm.prepareProjectRequest(project.id, id, text)}
              onNewSession={() => vm.newSession(project.id)}
              onOpenFile={(path) => {
                setFileTarget(path);
                vm.setProjectPage('files');
              }}
            />
          </Suspense>
        ) : vm.projectPage === 'skills' ? (
          <SkillLibrary
            command={command}
            scope="project"
            projectId={project.id}
            onOpenFile={(path) => {
              setFileTarget(path);
              vm.setProjectPage('files');
            }}
          />
        ) : vm.projectPage === 'memory' ? (
          <ProjectSage projectId={project.id} http={http} initialMemoryId={memoryTarget} />
        ) : vm.projectPage === 'kanban' ? (
          <ProjectKanban
            projectId={project.id}
            http={http}
            command={command}
            focus={kanbanFocus}
            onOpenSource={(source) => {
              if (source.system === 'goal') setGoalTarget(source.runId);
              vm.setProjectPage(source.system === 'goal' ? 'goals' : 'sdd');
            }}
          />
        ) : vm.projectPage === 'goals' ? (
          <ProjectGoals
            state={state}
            send={send}
            initialGoalId={goalTarget}
            onKanban={(focus) => {
              setKanbanFocus(focus ? { ...focus, nonce: Date.now() } : null);
              vm.setProjectPage('kanban');
            }}
          />
        ) : vm.projectPage === 'sdd' ? (
          <ProjectSdd
            state={state}
            send={send}
            command={command}
            http={http}
            draftStorage={requirementDrafts}
            recordDraftStorage={recordDraftStorage}
            resourceInputStorage={resourceInputStorage}
            onKanban={(focus) => {
              setKanbanFocus({ ...focus, nonce: Date.now() });
              vm.setProjectPage('kanban');
            }}
          />
        ) : vm.projectPage === 'loom' ? (
          <ProjectLoom projectId={project.id} http={http} />
        ) : vm.projectPage === 'atlas' ? (
          <ProjectAtlas
            projectId={project.id}
            projectRoot={project.root}
            http={http}
            send={send}
            state={state}
            command={command}
            onOpenFile={(path) => {
              setFileTarget(path);
              vm.setProjectPage('files');
            }}
            onOpenMemory={(id) => {
              setMemoryTarget(id);
              vm.setProjectPage('memory');
            }}
          />
        ) : vm.projectPage === 'adr' ? (
          <ProjectAdr key={project.id} projectId={project.id} http={http} command={command} />
        ) : vm.projectPage === 'automations' ? (
          <section className="project-automations">
            <header className="studio-heading">
              <div>
                <h1>{t('pages.automations')}</h1>
                <p>{t('project.automations', { name: project.name })}</p>
              </div>
            </header>
            <Suspense
              fallback={
                <p role="status">{t('project.openingPage', { page: t('pages.automations') })}</p>
              }
            >
              <AutomationWorkspace key={project.id} projectId={project.id} http={http} />
            </Suspense>
          </section>
        ) : (
          <ProjectOverview
            project={project}
            vm={vm}
            command={command}
            http={http}
            mailboxActivity={state.results['mailbox.event']}
            onOpenPrompts={onOpenPrompts}
          />
        )}
      </Suspense>
    </div>
  );
}
function ProjectOverview({
  project,
  vm,
  command,
  http,
  mailboxActivity,
  onOpenPrompts,
}: {
  project: Project;
  vm: DesktopController;
  command: ReturnType<typeof useProjectEngine>['command'];
  http: ReturnType<typeof projectHttp>;
  /** The latest mailbox event; a change re-reads the unread count. */
  mailboxActivity: unknown;
  onOpenPrompts: () => void;
}) {
  const { t } = useDesktopText();
  const [memories, setMemories] = useState<number | null>(null),
    [boards, setBoards] = useState<Record<string, unknown>[]>([]),
    [packages, setPackages] = useState<number | null>(null);
  useEffect(() => {
    let current = true;
    void Promise.allSettled([
      command('memory.sage.listPage', { statuses: ['active'], limit: 1 }, [
        'memory.sage.listPage',
      ]).then((data) => {
        if (current) setMemories(Number(data['total'] ?? entries(data['memories']).length));
      }),
      command('kanban.list', {}, ['kanban.list']).then((data) => {
        if (current)
          setBoards(
            entries(data['data']).filter(
              (board) => board['kind'] !== 'session_mirror' && board['kind'] !== 'archive',
            ),
          );
      }),
      http('/api/codemap/packages').then((data) => {
        if (current) setPackages(entries(record(data)['nodes']).length);
      }),
    ]);
    return () => {
      current = false;
    };
  }, [command, http]);
  const sessions = vm.snapshot.sessions.filter((session) => session.projectId === project.id);
  const tasks = boards.reduce((sum, board) => sum + Number(board['taskCount'] ?? 0), 0);
  const live = sessions.filter(isLive).length;
  return (
    <section className="project-overview">
      <header className="overview-identity">
        <div>
          <h1>{project.name}</h1>
          <span>
            <Folder size={14} aria-hidden="true" />
            <code>{displayPath(project.root)}</code>
          </span>
        </div>
        <div className="overview-actions">
          <Button variant="secondary" size="sm" onClick={onOpenPrompts}>
            <BookOpen size={14} aria-hidden="true" /> {t('composer.library')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={vm.pending}
            onClick={() => vm.newSession(project.id)}
          >
            <Plus size={14} aria-hidden="true" /> {t('fleetView.newSession')}
          </Button>
        </div>
      </header>
      <div className="metrics-strip fleet-kpis project-kpis">
        <Metric
          icon={<Activity size={14} />}
          label={t('overview.kpi.live')}
          value={live}
          live={live > 0}
          note={t('overview.kpi.sessions', { count: sessions.length })}
        />
        <Metric
          icon={<Brain size={14} />}
          label={t('pages.memory')}
          value={memories ?? '—'}
          tone="violet"
          note={t('overview.kpi.memories')}
          description={t('overview.memory.body')}
          onOpen={() => vm.setProjectPage('memory')}
        />
        <Metric
          icon={<KanbanSquare size={14} />}
          label={t('pages.kanban')}
          value={tasks}
          tone="warning"
          note={t('overview.kpi.boards', { count: boards.length })}
          description={t('overview.kanban.body')}
          onOpen={() => vm.setProjectPage('kanban')}
        />
        <Metric
          icon={<Network size={14} />}
          label={t('pages.atlas')}
          value={packages ?? '—'}
          tone="info"
          note={t('overview.kpi.packages')}
          description={t('overview.atlas.body')}
          onOpen={() => vm.setProjectPage('atlas')}
        />
      </div>
      <section className="project-session-summary">
        <header>
          <div>
            <h2>{t('overview.sessions.title')}</h2>
            <p>{t('overview.sessions.active', { count: sessions.filter(isLive).length })}</p>
          </div>
          <Button
            variant="secondary"
            size="xs"
            onClick={() => vm.newSession(project.id, 'terminal')}
          >
            <Terminal size={13} />
            {t('overview.sessions.terminal')}
          </Button>
        </header>
        {sessions.length ? (
          <div className="project-session-rows">
            {sortSessions(sessions, [])
              .slice(0, 8)
              .map((session) => (
                <button type="button" key={session.id} onClick={() => vm.jumpToSession(session)}>
                  {session.kind === 'terminal' ? (
                    <Terminal size={16} aria-hidden="true" />
                  ) : (
                    <Workflow size={16} aria-hidden="true" />
                  )}
                  <strong>{sessionTitle(session, t('workbench.untitled'))}</strong>
                  <span className="overview-session-state">
                    <i className={`status-dot ${session.status}`} aria-hidden="true" />
                    {t(`fleetView.status.${sessionStatus(session)}`)}
                  </span>
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              ))}
          </div>
        ) : (
          <div className="project-no-sessions">
            <Workflow size={20} />
            <span>{t('overview.sessions.empty')}</span>
            <button type="button" onClick={() => vm.newSession(project.id)}>
              {t('overview.sessions.start')}
              <ArrowRight size={13} />
            </button>
          </div>
        )}
      </section>
      <ProjectToolsMenu
        page={vm.projectPage}
        onOpen={(id) => vm.setProjectPage(id)}
        variant="overview"
        badges={{
          mailbox: <MailboxUnread command={command} trigger={mailboxActivity} />,
          adr: <AdrPending command={command} />,
        }}
        after={
          <section className="project-tools-group">
            <div className="project-tools-items">
              <button
                type="button"
                className="project-tool"
                onClick={() => vm.openWrongStackSettings()}
              >
                <span className="project-tool-icon" aria-hidden="true">
                  <Settings size={18} />
                </span>
                <div className="project-tool-copy">
                  <strong>{t('rail.settings')}</strong>
                  <span>{t('overview.links.settings')}</span>
                </div>
                <ArrowRight size={15} className="project-tool-arrow" />
              </button>
            </div>
          </section>
        }
      />
    </section>
  );
}
