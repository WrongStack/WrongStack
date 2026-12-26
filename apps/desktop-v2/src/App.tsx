import { ExternalLink, Moon, Plus, Radio, Sun, X } from 'lucide-react';
import { type CSSProperties, lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Trans } from 'react-i18next';
import { DesktopStatusBar } from './DesktopStatusBar';
import { useDesktopText } from './desktop-i18n';
import { FleetPanel } from './FleetPanel';
import { HostBuildNotice } from './HostBuildNotice';
import { sessionTitle } from './model';
import { NotificationMenu } from './NotificationMenu';
import { useNotificationFeed } from './notification-feed';
import { OfficeShortcut } from './OfficeShortcut';
import { PaneLayoutDialog } from './PaneLayoutDialog';
import { ProjectViews } from './ProjectViews';
import { PaneLayoutProvider } from './pane-layout-context';
import { layoutKey, native, openProjectWindow } from './platform';
import { RenderErrorBoundary } from './RenderErrorBoundary';
import { RuntimeGate } from './RuntimeGate';
import { Sidebar } from './Sidebar';
import { SurfaceLanguageSync } from './SurfaceLanguageSync';
import { useShownSettingsSection } from './settings-section-request';
import { cachedLanguage, surfaceI18n } from './surface-i18n';
import { UpdateNotice } from './UpdateNotice';
import { Button, TooltipHint, TooltipProvider } from './ui';
import { useDesktop } from './useDesktop';
import { useProfileEngine } from './useEngine';
import { useWorkbenchExplorer } from './useWorkbenchExplorer';
import { WindowsTitleBar } from './WindowsTitleBar';
import { WorkbenchMenu } from './WorkbenchMenu';
import { HostedTerminal, TerminalDock } from './WorkbenchTerminals';
import { WorkspaceDialogs } from './WorkspaceDialogs';

const SessionWorkbench = lazy(() =>
  import('./SessionWorkbench').then((module) => ({ default: module.SessionWorkbench })),
);
const ProjectWorkspace = lazy(() =>
  import('./ProjectWorkspace').then((module) => ({ default: module.ProjectWorkspace })),
);
const WrongStackSettings = lazy(() =>
  import('./WrongStackSettings').then((module) => ({ default: module.WrongStackSettings })),
);
export function App() {
  const [layoutOpen, setLayoutOpen] = useState(false);
  return (
    <TooltipProvider delayDuration={320} skipDelayDuration={120}>
      <PaneLayoutProvider scope={layoutKey ?? 'layout'} showSettings={() => setLayoutOpen(true)}>
        <DesktopShell />
        {layoutOpen && <PaneLayoutDialog onClose={() => setLayoutOpen(false)} />}
      </PaneLayoutProvider>
    </TooltipProvider>
  );
}

function DesktopShell() {
  const vm = useDesktop();
  const { t } = useDesktopText();
  // Plan quota is a settings section with its own rail button: the title names it too.
  const settingsTitle = t(useShownSettingsSection() === 'quota' ? 'rail.quota' : 'rail.settings');
  // Use the remembered language (or English) at launch. Read the profile when settings opens,
  // rather than booting an entire settings engine just to learn its display language.
  const [readLanguage, setReadLanguage] = useState(() => native && cachedLanguage() === null);
  const [customCaption, setCustomCaption] = useState(false);
  const {
    snapshot,
    setProject,
    section,
    setSection,
    setFilter,
    error,
    setError,
    connected,
    pending,
    run,
    newSession,
    currentProject,
    attention,
    currentSession,
    setSelected,
  } = vm;
  const [checkSetup, setCheckSetup] = useState(() => native && layoutKey === 'layout');
  const atWorkspaceHome = section === 'fleet' && !vm.selected && !vm.project;
  useEffect(() => {
    if (connected && !atWorkspaceHome) setCheckSetup(false);
  }, [connected, atWorkspaceHome]);
  useNotificationFeed(error, snapshot.sessions);
  const focused = section === 'fleet' && currentSession !== undefined;
  const [dock, setDock] = useState<{ id: string; open: boolean }>();
  const [tabSlot, setTabSlot] = useState<HTMLDivElement | null>(null);
  const [dockSlot, setDockSlot] = useState<HTMLDivElement | null>(null);
  // Only explicit placement changes request focus; merely revisiting the project does not.
  const terminalFocus = useRef<{ id: string; placement: 'dock' | 'tab' } | null>(null);
  const focusTerminalControl = (
    button: HTMLButtonElement | null,
    id: string,
    placement: 'dock' | 'tab',
  ) => {
    if (
      button &&
      terminalFocus.current?.id === id &&
      terminalFocus.current.placement === placement
    ) {
      terminalFocus.current = null;
      button.focus({ preventScroll: true });
    }
  };
  const dockId = dock?.id;
  const dockAttached = dockId !== undefined && vm.openSessionIds?.includes(dockId);
  useEffect(() => {
    if (dockId && !dockAttached) setDock(undefined);
  }, [dockId, dockAttached]);
  const docked =
    dock &&
    snapshot.sessions.find(
      (session) =>
        session.kind === 'terminal' &&
        session.id === dock.id &&
        vm.openSessionIds.includes(session.id),
    );
  const tabTerminal = focused && currentSession?.kind === 'terminal' ? currentSession : undefined;
  const lastConversation = useRef<string | null>(null);
  const conversationId = focused && currentSession?.kind === 'agent' ? currentSession.id : null;
  useEffect(() => {
    if (conversationId) lastConversation.current = conversationId;
  }, [conversationId]);
  const dockTerminal = (terminal: NonNullable<typeof tabTerminal>) => {
    terminalFocus.current = { id: terminal.id, placement: 'dock' };
    setDock({ id: terminal.id, open: true });
    const previous = snapshot.sessions.find(
      (session) =>
        session.id === lastConversation.current &&
        session.kind === 'agent' &&
        session.projectId === terminal.projectId &&
        vm.openSessionIds.includes(session.id),
    );
    if (previous) vm.jumpToSession(previous);
    else vm.openProjectPage(terminal.projectId, 'files');
  };
  const dockVisible =
    docked && (focused || section === 'project') && currentProject?.id === docked.projectId;
  const terminals =
    docked && docked.id !== tabTerminal?.id
      ? tabTerminal
        ? [docked, tabTerminal]
        : [docked]
      : tabTerminal
        ? [tabTerminal]
        : [];
  const explorer = useWorkbenchExplorer(
    JSON.stringify([section, vm.project, vm.selected, vm.projectPage]),
  );
  return (
    <div
      className="app-shell"
      data-custom-caption={customCaption}
      style={{ '--explorer-width': `${explorer.width ?? 220}px` } as CSSProperties}
    >
      {checkSetup && connected && atWorkspaceHome && (
        <RuntimeGate scope="profile" background>
          <InitialSetupCheck
            onError={() => setCheckSetup(false)}
            onChecked={(needsSetup) => {
              setCheckSetup(false);
              if (needsSetup) vm.openWrongStackSettings();
            }}
          />
        </RuntimeGate>
      )}
      {readLanguage && section === 'wrongstack' && (
        <SurfaceLanguageSync onKnown={() => setReadLanguage(false)} />
      )}
      <WindowsTitleBar onActiveChange={setCustomCaption} />
      <Sidebar vm={vm} explorer={explorer} />
      <div
        className={`workspace-shell ${focused ? 'workspace-focused' : ''} ${section === 'project' ? 'project-focused' : ''} ${section === 'wrongstack' ? 'settings-focused' : ''}`}
      >
        <header className="topbar">
          <WorkbenchMenu vm={vm} explorer={explorer} />
          <span className="topbar-divider" aria-hidden="true" />
          <h1 className="topbar-title">
            {focused
              ? (currentProject?.name ?? t('rail.missionControl'))
              : section === 'wrongstack'
                ? settingsTitle
                : section === 'project' && currentProject
                  ? currentProject.name
                  : {
                      fleet: t('rail.missionControl'),
                      projects: t('rail.projects'),
                      activity: t('rail.activity'),
                      engine: t('rail.appearance'),
                      project: t('topbar.project'),
                      wrongstack: t('rail.settings'),
                    }[section]}
          </h1>
          {/* The open session, named after the project the title already gives. */}
          {focused && currentSession && (
            <span className="topbar-context">
              {sessionTitle(currentSession, t('workbench.untitled'))}
            </span>
          )}
          <div className="topbar-right flex items-center gap-1">
            {currentProject && !focused && section !== 'wrongstack' && (
              <TooltipHint label={t('topbar.openInWindow')}>
                <Button
                  variant="icon"
                  size="icon-sm"
                  aria-label={t('topbar.projectWindow')}
                  onClick={() => void run(() => openProjectWindow(currentProject.id))}
                >
                  <ExternalLink size={15} />
                </Button>
              </TooltipHint>
            )}
            {section !== 'wrongstack' && section !== 'engine' && (
              <TooltipHint label={t('topbar.newSession')} shortcut="Ctrl N">
                <Button
                  variant="secondary"
                  size="xs"
                  aria-label={t('topbar.newSession')}
                  disabled={!native || !snapshot.projects.length || pending}
                  onClick={() => newSession()}
                >
                  <Plus size={13.5} />
                  <span className="topbar-new-session-label">{t('topbar.newSession')}</span>
                </Button>
              </TooltipHint>
            )}
            <TooltipHint label={t(vm.mode === 'dark' ? 'topbar.toLight' : 'topbar.toDark')}>
              <Button
                variant="icon"
                size="icon-sm"
                aria-label={t(vm.mode === 'dark' ? 'topbar.toLight' : 'topbar.toDark')}
                onClick={() => vm.changeAppearance({ mode: vm.mode === 'dark' ? 'light' : 'dark' })}
              >
                {vm.mode === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
              </Button>
            </TooltipHint>
            <OfficeShortcut vm={vm} />
            <NotificationMenu
              attention={attention.length}
              onAttention={() => {
                setFilter('attention');
                setProject(null);
                setSection('fleet');
                setSelected(null);
              }}
            />
          </div>
        </header>
        {error && (
          <div
            className="error-banner mx-2 mb-1.5 flex items-center justify-between gap-3 rounded-ds-md border border-[color-mix(in_oklab,var(--danger)_34%,transparent)] bg-ds-danger-soft px-3 py-2 text-[12.5px] text-ds-danger"
            role="alert"
          >
            <span className="min-w-0 flex-1 leading-snug">{error}</span>
            <Button
              variant="ghost"
              size="icon-xs"
              className="text-ds-danger hover:bg-[color-mix(in_oklab,var(--danger)_16%,transparent)] hover:text-ds-danger"
              aria-label={t('topbar.dismissError')}
              onClick={() => setError('')}
            >
              <X size={14} />
            </Button>
          </div>
        )}
        <HostBuildNotice />
        <UpdateNotice />
        {!native && (
          <div className="preview-banner mx-2 mb-1.5 flex items-center gap-2 rounded-ds-md border border-ds-accent-border/70 bg-ds-accent-soft/55 px-3 py-1.5 text-[12px] text-ds-accent-ink">
            <Radio size={14} className="shrink-0" />{' '}
            <Trans
              i18n={surfaceI18n}
              ns="desktop"
              i18nKey="topbar.preview"
              components={{ code: <code className="font-ds-mono text-[11.5px]" /> }}
            />
          </div>
        )}
        {/* The working surface: one raised card on the tinted canvas the chrome sits on. */}
        <div className="workspace-card">
          <main className="main-content">
            <RenderErrorBoundary
              resetKey={`${section}:${vm.project ?? ''}:${currentSession?.id ?? ''}:${vm.projectPage}`}
              onHome={() => {
                setSection('fleet');
                setSelected(null);
                setProject(null);
              }}
            >
              <Suspense fallback={<div className="runtime-state">{t('topbar.opening')}</div>}>
                {section === 'fleet' &&
                  (focused ? (
                    <SessionWorkbench
                      vm={vm}
                      terminal={{
                        setSlot: setTabSlot,
                        dock: tabTerminal && !docked ? () => dockTerminal(tabTerminal) : undefined,
                        dockButtonRef: (button) => {
                          if (tabTerminal) focusTerminalControl(button, tabTerminal.id, 'tab');
                        },
                        docked: Boolean(docked && docked.id === tabTerminal?.id),
                      }}
                    />
                  ) : (
                    <FleetPanel vm={vm} />
                  ))}
                <ProjectViews vm={vm} />
                {section === 'project' && currentProject && (
                  <ProjectWorkspace key={currentProject.id} project={currentProject} vm={vm} />
                )}
                {section === 'wrongstack' && <WrongStackSettings vm={vm} />}
              </Suspense>
            </RenderErrorBoundary>
          </main>
          {dockVisible && (
            <TerminalDock
              session={docked}
              open={dock?.open === true}
              setSlot={setDockSlot}
              toggleButtonRef={(button) => focusTerminalControl(button, docked.id, 'dock')}
              toggle={() =>
                setDock((previous) => previous && { ...previous, open: !previous.open })
              }
              undock={() => {
                terminalFocus.current = { id: docked.id, placement: 'tab' };
                setDock(undefined);
                vm.jumpToSession(docked);
              }}
            />
          )}
        </div>
        {terminals.map((session) => (
          <HostedTerminal
            key={session.id}
            session={session}
            slot={session.id === docked?.id ? (dockVisible ? dockSlot : null) : tabSlot}
            onError={vm.reportError}
            autoFocus={session.id !== docked?.id}
          />
        ))}
      </div>
      <DesktopStatusBar
        project={section !== 'wrongstack' && section !== 'engine' ? currentProject : undefined}
        connected={connected}
        liveCount={vm.active.length}
        onShowLive={() => {
          setFilter('active');
          setProject(null);
          setSection('fleet');
          setSelected(null);
        }}
      />
      <WorkspaceDialogs vm={vm} />
    </div>
  );
}

function InitialSetupCheck({
  onChecked,
  onError,
}: {
  onChecked: (needsSetup: boolean) => void;
  onError: () => void;
}) {
  const { state } = useProfileEngine(onError);
  const { connected, synced, needsSetup } = state;
  useEffect(() => {
    if (connected && synced) onChecked(needsSetup);
  }, [connected, synced, needsSetup, onChecked]);
  return null;
}
