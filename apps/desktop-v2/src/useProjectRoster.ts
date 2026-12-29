import { rosterGroup, rosterRequirements } from '@wrongstack/webui-protocol';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useDesktopText } from './desktop-i18n';
import type { EngineCommand } from './engine-operations';
import { entries, record } from './engine-values';
import { markdownTarget } from './markdown-target';
import type { Session } from './model';
import { openExternal, projectFormDraftStorage } from './platform';
import type { RosterDocumentKind } from './RosterDocument';
import { string } from './roster-display';
import { rosterInputDraft } from './roster-document-store';
import { rosterInputsToKeep } from './roster-input-draft';
import { type RosterRecord, rosterCatalog } from './roster-model';
import { usePersistedFields } from './usePersistedFields';

type Section = 'overview' | 'learning' | 'skills';
const chrome = new Map<
  string,
  { selected: string; section: Section; query: string; filter: string }
>();
type RoleInputs = {
  teach: string;
  improve: string;
  instruction: string;
  capture?: string;
  captureResult?: RosterRecord;
};
const inputDrafts = new Map<string, Record<string, RoleInputs>>();
const createDefaults = { name: '', role: '', purpose: '', taskTypes: '', baseRole: 'generic' };
export function useProjectRoster({
  command,
  projectId,
  projectName,
  events,
  sessions,
  onPrepare,
  onNewSession,
  onOpenFile,
}: {
  command: EngineCommand;
  projectId: string;
  projectName: string;
  events: Record<string, RosterRecord>;
  sessions: Session[];
  onPrepare: (id: string, text: string) => void;
  onNewSession: () => void;
  onOpenFile: (path: string) => void;
}) {
  const { t } = useDesktopText();
  const cached = chrome.get(projectId);
  const [catalog, setCatalog] = useState<RosterRecord[]>([]),
    [loaded, setLoaded] = useState(false);
  const [selected, setSelected] = useState(cached?.selected ?? ''),
    [section, setSection] = useState<Section>(cached?.section ?? 'overview');
  const [group, setGroup] = useState('all');
  const [query, setQuery] = useState(cached?.query ?? ''),
    [filter, setFilter] = useState(cached?.filter ?? 'all');
  const [tools, setTools] = useState<string[]>([]),
    [skills, setSkills] = useState<string[]>([]);
  const [detail, setDetail] = useState<RosterRecord>({}),
    [detailLoading, setDetailLoading] = useState(false),
    [detailError, setDetailError] = useState('');
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0);
  const [create, setCreate] = useState(false);
  // The unsent role-creation form is kept per project until a role is created or cleared.
  const createStorage = useMemo(
    () => projectFormDraftStorage(projectId, 'roster-create'),
    [projectId],
  );
  const createInput = usePersistedFields(createStorage, 'roster-create', createDefaults);
  const createDraft = createInput.fields;
  const setCreateDraft = (value: typeof createDefaults) => createInput.set(value);
  const [runtime, setRuntime] = useState(false),
    [document, setDocument] = useState<{ kind: RosterDocumentKind; skill?: string } | null>(null);
  const [confirmation, setConfirmation] = useState<{
      action: 'reset' | 'clear-consolidated' | 'clear-skill' | 'optimize';
      role: string;
      skill?: string;
    } | null>(null),
    [confirmText, setConfirmText] = useState('');
  const [inputs, setInputs] = useState<Record<string, RoleInputs>>(
    inputDrafts.get(projectId) ?? {},
  );
  const [targetSession, setTargetSession] = useState('');
  const roleInput = inputs[selected] ?? { teach: '', improve: '', instruction: '' };
  const { teach, improve, instruction } = roleInput;
  const capture = roleInput.capture ?? '';
  const [overlap, setOverlap] = useState<RosterRecord[] | null>(null);
  const updateInput = (patch: Partial<RoleInputs> | ((value: RoleInputs) => Partial<RoleInputs>)) =>
    setInputs((current) => {
      const previous = { teach: '', improve: '', instruction: '', ...current[selected] };
      return {
        ...current,
        [selected]: { ...previous, ...(typeof patch === 'function' ? patch(previous) : patch) },
      };
    });
  const setTeach = (text: string) => updateInput({ teach: text });
  const setImprove = (text: string) => updateInput({ improve: text });
  const setInstruction = (text: string) => updateInput({ instruction: text });
  const [graph, setGraph] = useState(false),
    [visible, setVisible] = useState(100),
    [directiveQuery, setDirectiveQuery] = useState('');
  const mounted = useRef(true),
    catalogSequence = useRef(0),
    detailSequence = useRef(0),
    busyRef = useRef(false),
    missedUpdate = useRef(false);
  useEffect(() => {
    chrome.set(projectId, { selected, section, query, filter });
  }, [projectId, selected, section, query, filter]);
  useEffect(() => {
    inputDrafts.set(projectId, inputs);
  }, [projectId, inputs]);
  // Unsent role text is also kept on this device; typed text already in this window wins.
  const inputStore = useMemo(() => rosterInputDraft(projectId), [projectId]);
  const inputState = useSyncExternalStore(inputStore.subscribe, inputStore.snapshot);
  const [inputsHydrated, setInputsHydrated] = useState(false);
  useEffect(() => {
    let active = true;
    void inputStore.load().then(() => {
      if (!active) return;
      const saved = inputStore.snapshot().value;
      if (saved)
        setInputs((current) => {
          const merged = { ...current };
          for (const [role, value] of Object.entries(saved))
            if (!rosterInputsToKeep({ [role]: current[role] ?? {} })) merged[role] = { ...value };
          return merged;
        });
      setInputsHydrated(true);
    });
    return () => {
      active = false;
    };
  }, [inputStore]);
  useEffect(() => {
    if (!inputsHydrated || !inputState.ready || inputState.review) return;
    const next = rosterInputsToKeep(inputs);
    if (JSON.stringify(next) === JSON.stringify(inputStore.snapshot().value)) return;
    inputStore.edit(next);
  }, [inputs, inputsHydrated, inputState.ready, inputState.review, inputStore]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      catalogSequence.current++;
      detailSequence.current++;
    };
  }, []);
  const load = useCallback(async () => {
    const version = ++catalogSequence.current;
    missedUpdate.current = false;
    const reply = await command('agent-roster.list', {}, ['agent-roster.list']);
    if (!mounted.current || catalogSequence.current !== version) return;
    setCatalog(rosterCatalog(reply));
    setLoaded(true);
  }, [command]);
  const refresh = useCallback(async () => {
    await load();
    if (mounted.current) setRevision((value) => value + 1);
  }, [load]);
  useEffect(() => {
    void load().catch((error) => {
      if (mounted.current) setError(String(error));
    });
    void Promise.allSettled([
      command('tools.list', {}, ['tools.list']),
      command('skills.list', {}, ['skills.list']),
    ]).then((results) => {
      if (!mounted.current) return;
      if (results[0].status === 'fulfilled')
        setTools(
          entries(results[0].value['tools'])
            .map((entry) => string(entry['name']))
            .filter(Boolean),
        );
      if (results[1].status === 'fulfilled')
        setSkills(
          entries(results[1].value['skills'])
            .map((entry) => string(entry['name']))
            .filter(Boolean),
        );
    });
  }, [command, load]);
  const changed = events['agent-roster.updated'];
  useEffect(() => {
    if (!changed) return;
    const timer = setTimeout(() => {
      if (busyRef.current) missedUpdate.current = true;
      else void refresh().catch((error) => setError(String(error)));
    }, 300);
    return () => clearTimeout(timer);
  }, [changed, refresh]);
  useEffect(() => {
    const version = ++detailSequence.current;
    setDetail({});
    setDetailError('');
    setDirectiveQuery('');
    if (!selected) return;
    setDetailLoading(true);
    const requests: Array<[string, Record<string, unknown>]> = [
      ['agent-roster.read-customization', { role: selected, includeDocuments: false }],
      ['agent-roster.stats', { role: selected }],
    ];
    if (section === 'learning')
      requests.push(
        ['agent-roster.read-learned', { role: selected }],
        ['agent-roster.read-consolidated', { role: selected }],
        ['agent-roster.quarantine', { role: selected }],
        ['agent-roster.auto-optimize-status', { role: selected }],
      );
    if (section === 'skills') requests.push(['agent-roster.skills', { role: selected }]);
    void Promise.allSettled(
      requests.map(
        async ([type, payload]) => [type, await command(type, payload, [type])] as const,
      ),
    ).then((results) => {
      if (!mounted.current || detailSequence.current !== version) return;
      const data: RosterRecord = {},
        failures: string[] = [];
      for (const result of results) {
        if (result.status === 'fulfilled') data[result.value[0]] = result.value[1];
        else failures.push(String(result.reason));
      }
      setDetail(data);
      setDetailError(failures.join(' · '));
      setDetailLoading(false);
    });
    return () => {
      detailSequence.current++;
    };
  }, [command, selected, section, revision]);
  const row = catalog.find((entry) => entry['role'] === selected);
  const stats = record(detail['agent-roster.stats'] ?? row?.['stats']);
  const customization = record(detail['agent-roster.read-customization']);
  const effective = record(row?.['effective']);
  const run = async (fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
    } catch (error) {
      if (mounted.current) setError(error instanceof Error ? error.message : String(error));
    } finally {
      busyRef.current = false;
      if (mounted.current) {
        setBusy(false);
        // An update that arrived during the action, unless the action read the roster after it.
        if (missedUpdate.current) void refresh().catch((error) => setError(String(error)));
      }
    }
  };
  const link = (url: string) => {
    const target = markdownTarget(url);
    if (target?.kind === 'file') onOpenFile(target.value);
    else if (target?.kind === 'external')
      void openExternal(target.value).catch((error) => setError(String(error)));
  };
  const normalizedQuery = query.trim().toLowerCase();
  const shown = catalog.filter(
    (entry) =>
      (group === 'all' || rosterGroup(entry['placement']) === group) &&
      `${rosterRequirements(entry['requiredSkills']).join(' ')} ${entry['role']} ${entry['name']} ${entry['summary']} ${(Array.isArray(entry['taskTypes']) ? entry['taskTypes'] : []).join(' ')}`
        .toLowerCase()
        .includes(normalizedQuery) &&
      (filter !== 'custom' || entry['custom'] === true) &&
      (filter !== 'builtin' || entry['systemProtected'] === true) &&
      (filter !== 'modified' || record(entry['stats'])['exists'] === true),
  );
  const confirm = async () => {
    if (!confirmation) return;
    const action = confirmation;
    if (action.action === 'reset') {
      if (confirmText !== (action.role === '*' ? projectName : action.role))
        throw Error(t('roster.typeName'));
      const reply = await command('agent-roster.reset', { role: action.role }, [
        'agent-roster.reset',
      ]);
      await refresh();
      setNotice(
        t('roster.removed', {
          count: Array.isArray(reply['removed']) ? reply['removed'].length : 0,
        }),
      );
      if (action.role === '*' || action.role === selected) setSelected('');
    } else if (action.action === 'clear-consolidated') {
      await command('agent-roster.clear-consolidated', { role: action.role }, [
        'agent-roster.clear-consolidated',
      ]);
      const readback = await command('agent-roster.read-consolidated', { role: action.role }, [
        'agent-roster.read-consolidated',
      ]);
      if (readback['content']) throw Error(t('roster.consolidatedStill'));
      await refresh();
      setNotice(t('roster.consolidatedCleared'));
    } else if (action.action === 'clear-skill') {
      await command('agent-roster.clear-skill', { role: action.role, skill: action.skill }, [
        'agent-roster.clear-skill',
      ]);
      const readback = await command(
        'agent-roster.read-skill',
        { role: action.role, skill: action.skill },
        ['agent-roster.read-skill'],
      );
      if (readback['content']) throw Error(t('roster.addendumStill'));
      await refresh();
      setNotice(t('roster.addendumCleared'));
    } else {
      const reply = await command('agent-roster.consolidate', { role: action.role }, [
        'agent-roster.consolidate',
      ]);
      await refresh();
      if (reply['consolidated'] === true)
        setNotice(
          t('roster.optimized', {
            count: Number(reply['rawEntryCount'] ?? 0),
            model: String(reply['model'] ?? t('roster.configuredModel')),
            skills: Array.isArray(reply['skills']) ? reply['skills'].length : 0,
            archived: reply['pruned'] === true ? t('roster.archived') : '',
          }),
        );
      else if (typeof reply['instruction'] === 'string') {
        setInstruction(reply['instruction']);
        setNotice(t('roster.instructionReady'));
      } else
        setNotice(
          reply['emptySynthesis'] === true
            ? t('roster.emptySynthesis')
            : t('roster.nothingPending'),
        );
    }
    setConfirmation(null);
    setConfirmText('');
  };
  return {
    command,
    projectId,
    projectName,
    sessions,
    onPrepare,
    onNewSession,
    t,
    catalog,
    loaded,
    selected,
    setSelected,
    section,
    setSection,
    query,
    setQuery,
    filter,
    setFilter,
    group,
    setGroup,
    tools,
    skills,
    detail,
    detailLoading,
    detailError,
    error,
    setError,
    notice,
    setNotice,
    busy,
    create,
    setCreate,
    createInput,
    createDraft,
    setCreateDraft,
    runtime,
    setRuntime,
    document,
    setDocument,
    confirmation,
    setConfirmation,
    confirmText,
    setConfirmText,
    setInputs,
    targetSession,
    setTargetSession,
    roleInput,
    teach,
    improve,
    instruction,
    capture,
    overlap,
    setOverlap,
    updateInput,
    setTeach,
    setImprove,
    setInstruction,
    graph,
    setGraph,
    visible,
    setVisible,
    directiveQuery,
    setDirectiveQuery,
    inputStore,
    inputState,
    refresh,
    row,
    stats,
    customization,
    effective,
    run,
    link,
    shown,
    confirm,
  };
}
export type RosterState = ReturnType<typeof useProjectRoster>;
export type { Section };
