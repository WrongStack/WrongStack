import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ComposerAttachment } from './composer-attachments';
import { validateAttachments } from './composer-attachments';
import type { SubmitMode } from './composer-model';
import type { ComposerFileReference } from './composer-resources-model';
import { conversationDisplay } from './conversation-appearance';
import { DraftWriter } from './draft-storage';
import { HostPollFailures, watchHostTimeout } from './host-poll';
import type { InputDraft } from './input-form-model';
import { initialSnapshot, isLive, type Session, type Snapshot, visibleSessions } from './model';
import { acknowledgePendingLayout, pendingLayoutValue, stagePendingLayout } from './pending-layout';
import { getSnapshot, layoutKey, native, request } from './platform';
import { warmRuntimes } from './runtime-warmup';
import { type DraftRevisions, type SavedDraft, validateSavedDraft } from './saved-draft';
import { nextSessionAfterDetach, restoreSessionTabs } from './session-layout';
import {
  rememberedPromptVariant,
  rememberPromptVariant,
  type SessionPromptVariant,
  sessionOpenParams,
} from './session-open';
import { useAppearance } from './useAppearance';

type Section = 'fleet' | 'projects' | 'activity' | 'engine' | 'project' | 'wrongstack';
/** Every page a project can show; a saved page outside this list is ignored. */
export const PROJECT_PAGES = [
  'overview',
  'memory',
  'kanban',
  'loom',
  'goals',
  'sdd',
  'atlas',
  'automations',
  'chronicle',
  'mailbox',
  'worktrees',
  'adr',
  'kit',
  'github',
  'techstack',
  'design',
  'reviews',
  'history',
  'roster',
  'live-fleet',
  'office',
  'diagnostics',
  'analytics',
  'skills',
  'files',
  'changes',
] as const;
export type ProjectPage = (typeof PROJECT_PAGES)[number];
export function useDesktop() {
  useEffect(() => {
    // File drops belong to explicit workspaces; never navigate the shell away
    // from the application when a user misses the composer.
    const preventFileNavigation = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
    };
    window.addEventListener('dragover', preventFileNavigation);
    window.addEventListener('drop', preventFileNavigation);
    return () => {
      window.removeEventListener('dragover', preventFileNavigation);
      window.removeEventListener('drop', preventFileNavigation);
    };
  }, []);
  const [snapshot, setSnapshot] = useState<Snapshot>(initialSnapshot);
  const [project, setProject] = useState<string | null>(
    new URLSearchParams(location.search).get('project'),
  );
  const [selected, setSelected] = useState<string | null>(null);
  const [openSessionIds, setOpenSessionIds] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draftText = useRef(drafts);
  const cacheDraftText = useCallback((id: string, text: string) => {
    const next = { ...draftText.current, [id]: text };
    draftText.current = next;
    setDrafts(next);
  }, []);
  const [draftModes, setDraftModes] = useState<Record<string, SubmitMode>>({});
  const [draftErrors, setDraftErrors] = useState<Record<string, string>>({});
  const [draftConflicts, setDraftConflicts] = useState<Record<string, boolean>>({});
  const draftConflictRef = useRef<Record<string, boolean>>({});
  const [draftReviews, setDraftReviews] = useState<Record<string, SavedDraft>>({});
  const [draftReviewErrors, setDraftReviewErrors] = useState<Record<string, string>>({});
  const [draftReviewLoading, setDraftReviewLoading] = useState<Record<string, boolean>>({});
  const [draftRecovering, setDraftRecovering] = useState<Record<string, boolean>>({});
  const [draftRetry, setDraftRetry] = useState(0);
  const draftWriter = useMemo(
    () =>
      new DraftWriter((id, text, expectedRevision) =>
        request<{ revision: number }>('draft.save', { id, text, expectedRevision }).then(
          (result) => result.revision,
        ),
      ),
    [],
  );
  const referenceWriter = useMemo(
    () =>
      new DraftWriter((id, text, expectedRevision) =>
        request<{ revision: number }>('draft.save', {
          id,
          part: 'references',
          text,
          expectedRevision,
        }).then((result) => result.revision),
      ),
    [],
  );
  const attachmentWriter = useMemo(
    () =>
      new DraftWriter((id, text, expectedRevision) =>
        request<{ revision: number }>('draft.save', {
          id,
          part: 'attachments',
          text,
          expectedRevision,
        }).then((result) => result.revision),
      ),
    [],
  );
  const modeWriter = useMemo(
    () =>
      new DraftWriter((id, text, expectedRevision) =>
        request<{ revision: number }>('draft.save', {
          id,
          part: 'mode',
          text,
          expectedRevision,
        }).then((result) => result.revision),
      ),
    [],
  );
  const [composerAttachments, setComposerAttachments] = useState<
    Record<string, ComposerAttachment[]>
  >({});
  const [composerReferences, setComposerReferences] = useState<
    Record<string, ComposerFileReference[]>
  >({});
  const [inputDrafts, setInputDrafts] = useState<Record<string, InputDraft>>({});
  const setInputDraft = useCallback(
    (id: string, draft: InputDraft | null) =>
      setInputDrafts((current) => {
        if (draft) return { ...current, [id]: draft };
        if (!Object.hasOwn(current, id)) return current;
        const next = { ...current };
        delete next[id];
        return next;
      }),
    [],
  );
  const [section, setSection] = useState<Section>(
    new URLSearchParams(location.search).has('project') ? 'project' : 'fleet',
  );
  const [projectPage, setProjectPage] = useState<ProjectPage>('overview');
  const [settingsReturnSession, setSettingsReturnSession] = useState<string | null>(null);
  const [projectReportTarget, setProjectReportTarget] = useState<{
    projectId: string;
    reportId: string;
  } | null>(null);
  const openProjectPage = (id: string, page: ProjectPage = 'overview', reportId?: string) => {
    setProjectReportTarget(reportId ? { projectId: id, reportId } : null);
    setProject(id);
    setProjectPage(page);
    setSection('project');
    setSelected(null);
  };
  const openWrongStackSettings = (sessionId?: string) => {
    setSettingsReturnSession(sessionId ?? null);
    setSection('wrongstack');
  };
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [timeoutMessage, setTimeoutMessage] = useState('');
  useEffect(() => watchHostTimeout(setTimeoutMessage), []);
  const [connected, setConnected] = useState(false);
  const [restored, setRestored] = useState(false);
  const [dialog, setDialog] = useState<'session' | 'palette' | 'preview' | null>(null);
  const [pending, setPending] = useState(false);
  const [sessionProject, setSessionProject] = useState('');
  const [kind, setKind] = useState<'agent' | 'terminal'>('agent');
  const [title, setTitle] = useState('');
  const [workdir, setWorkdir] = useState('');
  const [promptVariant, setPromptVariant] = useState<SessionPromptVariant>(rememberedPromptVariant);
  const [preview, setPreview] = useState('http://localhost:3000');
  const restoredRef = useRef(false);
  useEffect(() => {
    if (restored && section === 'project' && !project) setSection('fleet');
  }, [restored, project, section]);
  const reportError = useCallback(
    (e: unknown) => setError(String(e instanceof Error ? e.message : e)),
    [],
  );
  const reportDraftFailure = useCallback(
    (id: string, error: unknown, message: string) => {
      if (String(error).includes('DRAFT_CONFLICT')) {
        draftConflictRef.current[id] = true;
        setDraftConflicts((current) => ({ ...current, [id]: true }));
      } else reportError(new Error(message));
    },
    [reportError],
  );
  const setAttachments = useCallback(
    (id: string, items: ComposerAttachment[]) => {
      setComposerAttachments((current) => ({ ...current, [id]: items }));
      if (draftConflictRef.current[id]) return Promise.resolve(false);
      return native
        ? attachmentWriter.write(id, JSON.stringify(items)).then(
            () => true,
            (error) => {
              reportDraftFailure(id, error, 'Could not save draft attachments for restart.');
              return false;
            },
          )
        : Promise.resolve(true);
    },
    [attachmentWriter, reportDraftFailure],
  );
  const setComposerRefs = useCallback(
    (id: string, refs: ComposerFileReference[]) => {
      setComposerReferences((current) => ({ ...current, [id]: refs }));
      if (draftConflictRef.current[id]) return Promise.resolve(false);
      return native
        ? referenceWriter.write(id, JSON.stringify(refs)).then(
            () => true,
            (error) => {
              reportDraftFailure(id, error, 'Could not save draft file references for restart.');
              return false;
            },
          )
        : Promise.resolve(true);
    },
    [referenceWriter, reportDraftFailure],
  );
  const appearance = useAppearance(snapshot.appearance, reportError);
  const setDraftMode = useCallback(
    (id: string, mode: SubmitMode) => {
      setDraftModes((current) => ({ ...current, [id]: mode }));
      if (draftConflictRef.current[id]) return;
      if (native)
        void modeWriter
          .write(id, mode)
          .catch((error) =>
            reportDraftFailure(id, error, 'Could not save delivery mode for restart.'),
          );
    },
    [modeWriter, reportDraftFailure],
  );
  const snapshotText = useRef('');
  // A poll can finish after the refresh that follows a menu change.
  const refreshSequence = useRef(0);
  const pollFailures = useRef(new HostPollFailures());
  const refresh = useCallback(
    async (background = false) => {
      const sequence = ++refreshSequence.current;
      try {
        const next = await getSnapshot();
        if (sequence !== refreshSequence.current) return;
        pollFailures.current.recovered();
        // Polled every second; an unchanged registry must not re-render the whole window.
        const text = JSON.stringify(next);
        if (text !== snapshotText.current) {
          snapshotText.current = text;
          setSnapshot(next);
          setOpenSessionIds((ids) => ids.filter((id) => next.sessions.some((s) => s.id === id)));
          setSelected((id) => (id && next.sessions.some((s) => s.id === id) ? id : null));
          setProject((id) => (id && next.projects.some((p) => p.id === id) ? id : null));
        }
        setConnected(true);
        if (!restoredRef.current) {
          restoredRef.current = true;
          try {
            const savedLayout = pendingLayoutValue(layoutKey) ?? next.layout;
            const layout: unknown = savedLayout ? JSON.parse(savedLayout) : null;
            if (layout && typeof layout === 'object') {
              const saved = layout as Record<string, unknown>;
              if (
                !location.search &&
                ['fleet', 'projects', 'activity', 'engine', 'project', 'wrongstack'].includes(
                  String(saved['section']),
                )
              )
                setSection(saved['section'] as Section);
              if ((PROJECT_PAGES as readonly string[]).includes(String(saved['projectPage'])))
                setProjectPage(saved['projectPage'] as ProjectPage);
              setOpenSessionIds(restoreSessionTabs(saved, next.sessions));
              if (
                !location.search &&
                typeof saved['project'] === 'string' &&
                next.projects.some((p) => p.id === saved['project'])
              )
                setProject(saved['project']);
              if (
                !location.search &&
                typeof saved['selected'] === 'string' &&
                next.sessions.some((s) => s.id === saved['selected'])
              )
                setSelected(saved['selected']);
            }
          } catch {
            /* Invalid saved UI layout never prevents registry recovery. */
          }
          if (native) warmRuntimes(next, pendingLayoutValue(layoutKey) ?? next.layout, request);
          setRestored(true);
        }
      } catch (e) {
        if (sequence !== refreshSequence.current) return;
        if (background && !pollFailures.current.shouldReport(e)) {
          if (pollFailures.current.persistent) setConnected(false);
          return;
        }
        setConnected(false);
        reportError(e);
      }
    },
    [reportError],
  );
  useEffect(() => {
    if (!native) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const failures = pollFailures.current;
    const poll = async () => {
      await refresh(true);
      if (!stopped) timer = setTimeout(poll, 1000);
    };
    void poll();
    return () => {
      stopped = true;
      refreshSequence.current++;
      failures.recovered();
      clearTimeout(timer);
    };
  }, [refresh]);
  useLayoutEffect(() => {
    if (!restored || !native) return;
    const value = JSON.stringify({ project, selected, openSessionIds, section, projectPage });
    // A reload can destroy the timer or its IPC reply; retain this window's visible layout.
    const token = stagePendingLayout(layoutKey, value);
    const timer = setTimeout(() => {
      void request('settings.save', { key: layoutKey, value }).then(
        () => acknowledgePendingLayout(layoutKey, token),
        reportError,
      );
    }, 400);
    return () => clearTimeout(timer);
  }, [project, selected, openSessionIds, section, projectPage, restored, reportError]);
  // Read by the key handler below, which is installed once.
  const shortcutActions = useRef({ newSession: () => {}, openTab: (_index: number) => {} });
  const shortcutsEnabled = useRef(true);
  shortcutsEnabled.current = conversationDisplay(appearance.appearance).keyboardShortcuts;
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (!shortcutsEnabled.current && event.key !== 'Escape') return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setDialog((d) => (d === 'palette' ? null : 'palette'));
      }
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'n') {
        event.preventDefault();
        shortcutActions.current.newSession();
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey && /^Digit[1-9]$/.test(event.code)) {
        event.preventDefault();
        shortcutActions.current.openTab(Number(event.code.slice(5)) - 1);
      }
      if (event.key === 'Escape') {
        setDialog(null);
        setSearch('');
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const run = async (action: () => Promise<unknown>, { background = false } = {}) => {
    if (!background) setPending(true);
    setError('');
    try {
      await action();
      await refresh();
    } catch (e) {
      reportError(e);
    } finally {
      if (!background) setPending(false);
    }
  };
  const newSession = (preferred?: string, sessionKind: 'agent' | 'terminal' = 'agent') => {
    setSessionProject(preferred ?? project ?? snapshot.projects[0]?.id ?? '');
    setKind(sessionKind);
    setTitle('');
    setWorkdir('');
    setPromptVariant(rememberedPromptVariant());
    setDialog('session');
  };
  const currentProject = snapshot.projects.find((p) => p.id === project);
  const active = snapshot.sessions.filter(isLive);
  const attention = snapshot.sessions.filter(
    (s) => s.status === 'error' || s.status === 'interrupted',
  );
  const sessions = useMemo(
    () => visibleSessions(snapshot, project, search, filter),
    [snapshot, project, search, filter],
  );
  const currentSession = snapshot.sessions.find((s) => s.id === selected);
  const sessionKind = currentSession?.kind;
  const warmJournal =
    native &&
    section === 'fleet' &&
    sessionKind === 'agent' &&
    selected !== null &&
    !Object.hasOwn(drafts, selected) &&
    !draftErrors[selected];
  useEffect(() => {
    if (!warmJournal || selected === null) return;
    let active = true;
    let stop: (() => void) | undefined;
    void import('./engine-stream')
      .then(({ backendStream }) => {
        if (active)
          stop = backendStream('engine', selected).subscribe({ changed() {}, onError() {} });
      })
      .catch((error) => {
        if (active) reportError(error);
      });
    return () => {
      active = false;
      stop?.();
    };
  }, [warmJournal, selected, reportError]);
  useEffect(() => {
    if (!selected || sessionKind !== 'agent' || Object.hasOwn(drafts, selected)) return;
    let active = true;
    void request<SavedDraft>('draft.get', { id: selected })
      .then((saved) => {
        if (!active || Object.hasOwn(draftText.current, selected)) return;
        const { text, references, attachments, mode, revisions } = validateSavedDraft(saved);
        draftWriter.initialize(selected, revisions?.text);
        referenceWriter.initialize(selected, revisions?.references);
        attachmentWriter.initialize(selected, revisions?.attachments);
        modeWriter.initialize(selected, revisions?.mode);
        setComposerReferences((current) => ({ ...current, [selected]: references }));
        setComposerAttachments((current) => ({ ...current, [selected]: attachments }));
        setDraftModes((current) => ({ ...current, [selected]: mode }));
        cacheDraftText(selected, text);
        setDraftErrors((current) => ({ ...current, [selected]: '' }));
        draftConflictRef.current[selected] = false;
        setDraftConflicts((current) => ({ ...current, [selected]: false }));
        setDraftRecovering((current) => ({ ...current, [selected]: false }));
      })
      .catch((error: unknown) => {
        if (active)
          setDraftErrors((current) => ({
            ...current,
            [selected]: error instanceof Error ? error.message : String(error),
          }));
      });
    return () => {
      active = false;
    };
  }, [
    selected,
    sessionKind,
    draftRetry,
    drafts,
    cacheDraftText,
    draftWriter,
    referenceWriter,
    attachmentWriter,
    modeWriter,
  ]);
  const jumpToSession = (s: Session) => {
    setOpenSessionIds((ids) => (ids.includes(s.id) ? ids : [...ids, s.id]));
    setSelected(s.id);
    setProject(s.projectId);
    setSection('fleet');
    setDialog(null);
  };
  shortcutActions.current = {
    newSession: () => newSession(),
    openTab: (index) => {
      const session = snapshot.sessions.find((s) => s.id === openSessionIds[index]);
      if (session) jumpToSession(session);
    },
  };
  const closeSessionTab = (id: string) => {
    const next = nextSessionAfterDetach(openSessionIds, selected, id);
    setOpenSessionIds((ids) => ids.filter((candidate) => candidate !== id));
    setSelected(next);
    const session = snapshot.sessions.find((s) => s.id === next);
    if (session) setProject(session.projectId);
  };
  const getDraft = (id: string) => drafts[id] ?? '';
  const setDraft = (id: string, text: string) => {
    cacheDraftText(id, text);
    if (draftConflictRef.current[id]) return Promise.resolve(false);
    return native
      ? draftWriter.write(id, text).then(
          () => true,
          (error) => {
            reportDraftFailure(
              id,
              error,
              'Could not save this draft for restart. Keep the application open or copy your text.',
            );
            return false;
          },
        )
      : Promise.resolve(true);
  };
  const projectRequestLock = useRef(false);
  const prepareProjectRequest = async (projectId: string, id: string, text: string) => {
    const target = snapshot.sessions.find(
      (item) => item.id === id && item.projectId === projectId && item.kind === 'agent',
    );
    if (!target || projectRequestLock.current)
      throw Error('Choose an available conversation in this project.');
    if (draftConflictRef.current[id]) return false;
    projectRequestLock.current = true;
    try {
      if (draftText.current[id] === undefined) {
        const saved = validateSavedDraft(await request<SavedDraft>('draft.get', { id }));
        if (draftText.current[id] === undefined) {
          draftWriter.initialize(id, saved.revisions.text);
          referenceWriter.initialize(id, saved.revisions.references);
          attachmentWriter.initialize(id, saved.revisions.attachments);
          modeWriter.initialize(id, saved.revisions.mode);
          setComposerReferences((all) => ({ ...all, [id]: saved.references }));
          setComposerAttachments((all) => ({ ...all, [id]: saved.attachments }));
          setDraftModes((all) => ({ ...all, [id]: saved.mode }));
          cacheDraftText(id, saved.text);
        }
      }
      if (!(await validateDraft(id))) return false;
      const current = draftText.current[id] ?? '';
      const saved = await setDraft(id, current.trim() ? `${current}\n\n${text}` : text);
      // Never send automatically. The user reviews the appended instruction in chat.
      jumpToSession(target);
      return saved;
    } finally {
      projectRequestLock.current = false;
    }
  };
  const prepareDraftReview = async (id: string) => {
    setDraftReviewLoading((current) => ({ ...current, [id]: true }));
    setDraftReviewErrors((current) => ({ ...current, [id]: '' }));
    try {
      await Promise.all([
        draftWriter.drain(id),
        referenceWriter.drain(id),
        attachmentWriter.drain(id),
        modeWriter.drain(id),
      ]);
      const saved = validateSavedDraft(await request<SavedDraft>('draft.get', { id }));
      setDraftReviews((current) => ({ ...current, [id]: saved }));
    } catch (error) {
      setDraftReviewErrors((current) => ({
        ...current,
        [id]: error instanceof Error ? error.message : String(error),
      }));
    } finally {
      setDraftReviewLoading((current) => ({ ...current, [id]: false }));
    }
  };
  const resolveDraftConflict = async (id: string, choice: 'local' | 'saved') => {
    const reviewed = draftReviews[id];
    if (!reviewed) return;
    const local = {
      text: drafts[id] ?? '',
      references: composerReferences[id] ?? [],
      attachments: composerAttachments[id] ?? [],
      mode: draftModes[id] ?? 'btw',
    };
    setDraftRecovering((current) => ({ ...current, [id]: true }));
    setDraftReviewErrors((current) => ({ ...current, [id]: '' }));
    try {
      await Promise.all([
        draftWriter.drain(id),
        referenceWriter.drain(id),
        attachmentWriter.drain(id),
        modeWriter.drain(id),
      ]);
      let next: SavedDraft;
      if (choice === 'saved') {
        next = validateSavedDraft(await request<SavedDraft>('draft.get', { id }));
        if (
          Object.keys(reviewed.revisions).some(
            (key) =>
              reviewed.revisions[key as keyof DraftRevisions] !==
              next.revisions[key as keyof DraftRevisions],
          )
        )
          throw Error('DRAFT_CONFLICT: The saved draft changed again. Review the latest version.');
      } else {
        validateAttachments(local.attachments);
        const revisions = await request<DraftRevisions>('draft.replace', {
          id,
          draft: local,
          expectedRevisions: reviewed.revisions,
        });
        next = validateSavedDraft({ ...local, revisions });
      }
      draftWriter.initialize(id, next.revisions.text);
      referenceWriter.initialize(id, next.revisions.references);
      attachmentWriter.initialize(id, next.revisions.attachments);
      modeWriter.initialize(id, next.revisions.mode);
      cacheDraftText(id, next.text);
      setComposerReferences((current) => ({ ...current, [id]: next.references }));
      setComposerAttachments((current) => ({ ...current, [id]: next.attachments }));
      setDraftModes((current) => ({ ...current, [id]: next.mode }));
      draftConflictRef.current[id] = false;
      setDraftConflicts((current) => ({ ...current, [id]: false }));
      setDraftReviews((current) => {
        const updated = { ...current };
        delete updated[id];
        return updated;
      });
    } catch (error) {
      setDraftReviewErrors((current) => ({
        ...current,
        [id]: String(error).includes('DRAFT_CONFLICT')
          ? 'The saved draft changed again. Review the latest version before choosing.'
          : error instanceof Error
            ? error.message
            : String(error),
      }));
    } finally {
      setDraftRecovering((current) => ({ ...current, [id]: false }));
    }
  };
  const validateDraft = async (id: string): Promise<boolean> => {
    if (!native) return true;
    await Promise.all([
      draftWriter.drain(id),
      referenceWriter.drain(id),
      attachmentWriter.drain(id),
      modeWriter.drain(id),
    ]);
    const saved = await request<Record<'text' | 'references' | 'attachments' | 'mode', number>>(
      'draft.revisions',
      { id },
    );
    const matches =
      saved.text === draftWriter.revision(id) &&
      saved.references === referenceWriter.revision(id) &&
      saved.attachments === attachmentWriter.revision(id) &&
      saved.mode === modeWriter.revision(id);
    if (!matches) setDraftConflicts((current) => ({ ...current, [id]: true }));
    if (!matches) draftConflictRef.current[id] = true;
    return matches;
  };
  const showFleet = () => {
    setSelected(null);
    setProject(null);
    setSection('fleet');
  };
  const createSession = () =>
    run(async () => {
      if (kind === 'agent') rememberPromptVariant(promptVariant);
      const opened = await request<Session>(
        'session.open',
        sessionOpenParams({
          projectId: sessionProject,
          kind,
          title,
          workdir,
          promptVariant,
        }),
      );
      jumpToSession(opened);
    });
  return {
    projectPage,
    setProjectPage,
    openProjectPage,
    projectReportTarget,
    draftDiagnostics: (id: string) => ({
      revisions: {
        text: draftWriter.revision(id),
        references: referenceWriter.revision(id),
        attachments: attachmentWriter.revision(id),
        mode: modeWriter.revision(id),
      },
      pending: [draftWriter, referenceWriter, attachmentWriter, modeWriter].some((writer) =>
        writer.isPending(id),
      ),
    }),
    openWrongStackSettings,
    settingsReturnSession,
    setSettingsReturnSession,
    ...appearance,
    snapshot,
    project,
    setProject,
    selected,
    openSessionIds,
    closeSessionTab,
    showFleet,
    drafts,
    draftModes,
    setDraftMode,
    getDraft,
    draftErrors,
    draftConflicts,
    draftRecovering,
    draftReviews,
    draftReviewErrors,
    draftReviewLoading,
    prepareDraftReview,
    resolveDraftConflict,
    validateDraft,
    retryDraft: () => setDraftRetry((value) => value + 1),
    composerReferences,
    composerAttachments,
    setAttachments,
    setComposerRefs,
    setDraft,
    prepareProjectRequest,
    inputDrafts,
    setInputDraft,
    setSelected,
    section,
    setSection,
    filter,
    setFilter,
    search,
    setSearch,
    error: error || timeoutMessage,
    setError: error || !timeoutMessage ? setError : setTimeoutMessage,
    connected,
    dialog,
    setDialog,
    pending,
    sessionProject,
    setSessionProject,
    kind,
    setKind,
    title,
    setTitle,
    workdir,
    setWorkdir,
    promptVariant,
    setPromptVariant,
    preview,
    setPreview,
    reportError,
    run,
    newSession,
    currentProject,
    active,
    attention,
    sessions,
    currentSession,
    jumpToSession,
    createSession,
  };
}
export type DesktopController = ReturnType<typeof useDesktop>;
