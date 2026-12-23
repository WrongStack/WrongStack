import { AcpClientsPage, AcpDoctorPage } from '@wrongstack/project-surfaces/acp';
import { ArrowLeft, Check, CircleCheck, PencilLine, Save, Search, X } from 'lucide-react';
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AvailabilitySettings } from './AvailabilitySettings';
import { unavailableAutonomyModes } from './autonomy-model';
import { availabilityIssue } from './availability-model';
import { availabilityWords } from './availability-words';
import { BrainPolicySettings } from './BrainPolicySettings';
import { ExecutionPolicySettings } from './ExecutionPolicySettings';
import { profileHttp } from './engine-http';
import { prepareExecutionPolicyPatch } from './execution-policy-model';
import { FleetPolicySettings } from './FleetPolicySettings';
import { fleetPolicyIssue } from './fleet-policy-model';
import { IntegrationSettings } from './IntegrationSettings';
import { KanbanCompanionSettings } from './KanbanCompanionSettings';
import { PluginInstaller } from './PluginInstaller';
import { PluginToggles } from './PluginToggles';
import { ProjectSyncSettings } from './ProjectSyncSettings';
import { openExternal } from './platform';
import { RefinementPolicySettings } from './RefinementPolicySettings';
import { prepareRefinementPolicyPatch } from './refinement-policy-model';
import { SettingsSectionSelect } from './SettingsSectionSelect';
import { settingsGuide } from './settings-guide';
import { ToolAccessSettings } from './ToolAccessSettings';
import { type InstructionDraft, UserInstructionsSettings } from './UserInstructionsSettings';
import './settings-management.css';
import { FallbackPolicySettings, RoutingPolicySettings } from './ModelPolicySettings';
import { LimitsPolicySettings, TierPolicySettings } from './ResourcePolicySettings';
import { prepareSettingsPatch, sameSetting } from './settings-save-model';
import { settingsSearchWords } from './settings-search-words';
import './settings-policy.css';
import { BackgroundServices } from './BackgroundServices';
import { BrainDecisions } from './BrainDecisions';
import { BrowserNetworkPolicy } from './BrowserNetworkPolicy';
import { ConfigDoctor } from './ConfigDoctor';
import { JevSettings } from './JevSettings';
import { ModelCatalogSettings } from './ModelCatalogSettings';
import { ModelVisibilitySettings } from './ModelVisibilitySettings';
import { ProviderDiagnostics } from './ProviderDiagnostics';
import { ProviderHealth } from './ProviderHealth';
import { ProviderSettings } from './ProviderSettings';
import { ProviderSurfaces } from './ProviderSurfaces';
import { request } from './platform';
import { ReviewPolicySettings } from './ReviewPolicySettings';
import { RuntimeGate } from './RuntimeGate';
import { reviewPolicyIssue } from './review-policy-model';
import { SystemPromptPresets } from './SystemPromptPresets';
import './review-policy.css';
import { localizedText, useDesktopText } from './desktop-i18n';
import { modelReferences } from './model-visibility';
import { SettingRow } from './SettingRow';
import { SkillLibrary } from './SkillLibrary';
import {
  changedSettings,
  type SettingField,
  settingChange,
  settingsSections,
  settingValue,
  writeOnlySettings,
} from './settings-fields';
import { useInitialSettingsSection } from './settings-initial-section';
import { SETTINGS_GROUP_KEY, settingsNavigation } from './settings-navigation';
import { useReportSettingsSection, useRequestedSettingsSection } from './settings-section-request';
import { Button } from './ui';
import type { DesktopController } from './useDesktop';
import { useProfileEngine } from './useEngine';

export function WrongStackSettings({ vm }: { vm: DesktopController }) {
  return (
    <RuntimeGate scope="profile">
      <ProfileSettings vm={vm} />
    </RuntimeGate>
  );
}
function ProfileSettings({ vm }: { vm: DesktopController }) {
  const { state, send, command } = useProfileEngine(vm.reportError);
  const [search, setSearch] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const operation = useRef(false);
  const detail = useRef<HTMLElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const navigation = useRef<'focus' | 'scroll' | null>(null);
  const { t, i18n } = useDesktopText();
  const searchWords = settingsSearchWords(i18n.resolvedLanguage ?? i18n.language ?? 'en');
  const [modelsOpened, setModelsOpened] = useState(false);
  const [brainOpened, setBrainOpened] = useState(false);
  const [instructionDraft, setInstructionDraft] = useState<InstructionDraft>({
    document: null,
    text: '',
  });
  const [section, setSection] = useInitialSettingsSection(state),
    [base, setBase] = useState<Record<string, unknown>>({}),
    [draft, setDraft] = useState<Record<string, unknown>>({}),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  useRequestedSettingsSection((wanted) => {
    openSection(wanted, true);
  });
  useReportSettingsSection(section);
  useLayoutEffect(() => {
    const target = detail.current;
    if (!target || !navigation.current) return;
    const scroll = target.closest('.main-content');
    if (scroll) scroll.scrollTop = 0;
    if (navigation.current === 'focus') target.focus({ preventScroll: true });
    navigation.current = null;
  }, [section, state.connected]);
  useEffect(() => {
    if (!state.connected || loaded) return;
    let active = true;
    void command('prefs.get', {}, ['prefs.updated'])
      .then((prefs) => {
        if (active) {
          const { requestId: _requestId, sessionId: _sessionId, ...values } = prefs;
          setBase(values);
          setDraft(values);
          setLoaded(true);
        }
      })
      .catch((error: unknown) => {
        if (active) setError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [state.connected, command, loaded, loadAttempt]);
  const dirty = changedSettings(base, draft);
  const fields = settingsSections.find((item) => item.id === section);
  const advanced: Record<string, { title: string; description: string }> = {
    refinement: {
      title: 'Prompt refinement',
      description:
        'Choose who rewrites a request and in which language. Try a sample with your saved settings before using it in a chat.',
    },
    execution: {
      title: 'Execution & permissions',
      description:
        'Standard approvals, YOLO, YOLO+, destructive operation confirmations, disk wipe, publish, trusted state and credential binding.',
    },
    brain: {
      title: 'Brain policy',
      description:
        'Risk ceiling, escalation, decision cache, heuristics, model quality, monitor, stall, error storm, file churn, cooldown, council, ledger and replay trace path/capacity.',
    },
    fleet: {
      title: 'Fleet & companions',
      description:
        'Set team size and choose helpers for research, memory and skills. The Kanban Companion switch applies to this project.',
    },
    'model-visibility': {
      title: 'Model visibility',
      description:
        'Pin favorites and hide models you don’t use. Check your backup choices before removing a model.',
    },
    reviews: {
      title: 'Review policy',
      description:
        'Set up a second pair of eyes. Choose review models, how often they check changes and what happens when they find an issue.',
    },
    'model-routing': {
      title: 'Model routing',
      description:
        'Assign a model and thinking effort to each job, from a quick first draft to a detailed review.',
    },
    'cost-tiers': {
      title: 'Cost tiers',
      description:
        'Give routine work a smaller budget and reserve a higher tier for complex checks. Decide when the assistant can switch.',
    },
    'resource-limits': {
      title: 'Resource limits',
      description:
        'Set limits for conversation history, reply length and the time each assistant can spend on a task.',
    },
    availability: {
      title: 'Model availability',
      description:
        'Set working hours by model or provider. For an overnight shift, choose an end time on the following day.',
    },
    instructions: {
      title: 'Global instructions',
      description: 'User rules and AGENTS.md across projects and profiles.',
    },
    'tool-access': {
      title: 'Tool availability',
      description: 'Registered tool catalog, permission metadata, enable and disable tools.',
    },
    'project-sync': {
      title: 'Project Sync',
      description:
        'Private repository connection, device identity, scheduling and synchronization status.',
    },
  };
  const sections = settingsNavigation.map((item) => ({
    ...item,
    english: item.title,
    groupKey: SETTINGS_GROUP_KEY[item.group],
    guide: settingsGuide(item.id, i18n.resolvedLanguage ?? i18n.language),
    title: t(`settings.section.${item.id}`, { defaultValue: item.title }),
    group: t(`settings.groups.${SETTINGS_GROUP_KEY[item.group]}`),
  }));
  const needle = search.trim().toLocaleLowerCase();
  const shown = sections.filter((item) => {
    if (!needle) return true;
    const registered = settingsSections.find((entry) => entry.id === item.id);
    const words =
      registered?.fields.map(
        (field) =>
          `${field.label} ${field.description} ${t(`fields.${field.key}.label`, { defaultValue: '' })} ${t(`fields.${field.key}.description`, { defaultValue: '' })}`,
      ) ?? [];
    const description = advanced[item.id]?.description ?? '';
    return [
      item.title,
      item.english,
      item.guide,
      item.group,
      registered?.description,
      description,
      t(`advanced.${item.id}`, { defaultValue: '' }),
      ...words,
    ]
      .join(' ')
      .toLocaleLowerCase()
      .includes(needle);
  });
  const currentSection = sections.find((item) => item.id === section) ?? sections[0]!;
  const pickerSections = sections.filter((item) => item.id === section || shown.includes(item));
  const heading = fields ?? advanced[section];
  // Registry sections and the hand-built ones name their words under different catalog keys.
  const headingText = heading && {
    title: t(fields ? `sectionInfo.${section}.title` : `settings.section.${section}`, {
      defaultValue: heading.title,
    }),
    description:
      i18n.resolvedLanguage === 'en'
        ? heading.description
        : t(fields ? `sectionInfo.${section}.description` : `advanced.${section}`, {
            defaultValue: heading.description,
          }),
  };
  const change = (key: string, value: unknown) => {
    setDraft((draft) => ({ ...draft, [key]: value }));
    setNotice('');
  };
  const save = async () => {
    if (operation.current || !Object.keys(dirty).length) return;
    operation.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const live = await command('prefs.get', {}, ['prefs.updated']);
      const executionPatch = prepareExecutionPolicyPatch(
        base,
        draft,
        live,
        prepareSettingsPatch(base, draft, live),
      );
      const patch = prepareRefinementPolicyPatch(base, draft, live, executionPatch);
      if (!Object.keys(patch).length) {
        const { requestId: _requestId, sessionId: _sessionId, ...values } = live;
        setBase(values);
        setDraft(values);
        setNotice('Profile settings already match saved values.');
        return;
      }
      const fleetIssue = fleetPolicyIssue(patch);
      if (fleetIssue) throw Error(fleetIssue);
      const reviewIssue = reviewPolicyIssue(patch);
      if (reviewIssue) throw Error(reviewIssue);
      if (Object.hasOwn(patch, 'modelAvailabilitySchedule')) {
        const issue = availabilityIssue(patch['modelAvailabilitySchedule'], availabilityWords(t));
        if (issue) throw Error(issue);
      }
      const profiles =
        draft['fallbackProfiles'] && typeof draft['fallbackProfiles'] === 'object'
          ? (draft['fallbackProfiles'] as Record<string, unknown>)
          : {};
      for (const [name, chain] of Object.entries({
        'Default fallback chain': draft['fallbackModels'],
        ...profiles,
      })) {
        if (
          Array.isArray(chain) &&
          chain.some((model) => typeof model !== 'string' || !model.trim())
        )
          throw Error(`Every model in “${name}” needs a non-empty reference.`);
      }
      await command('prefs.update', patch, ['key.operation_result']);
      const result = await command('prefs.get', {}, ['prefs.updated']);
      for (const [key, value] of Object.entries(patch)) {
        if (!writeOnlySettings.has(key) && !sameSetting(result[key], value))
          throw new Error('The saved settings could not be verified. Reload before retrying.');
      }
      const { requestId: _requestId, sessionId: _sessionId, ...values } = result;
      setBase(values);
      setDraft(values);
      setNotice('WrongStack settings saved to your active profile.');
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      operation.current = false;
      setBusy(false);
    }
  };
  const reload = async () => {
    if (operation.current) return;
    if (!loaded) {
      setLoading(true);
      setError('');
      setLoadAttempt((attempt) => attempt + 1);
      return;
    }
    operation.current = true;
    setBusy(true);
    try {
      const {
        requestId: _requestId,
        sessionId: _sessionId,
        ...saved
      } = await command('prefs.get', {}, ['prefs.updated']);
      setBase(saved);
      setDraft(saved);
      setError('');
      setNotice('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      operation.current = false;
      setBusy(false);
    }
  };
  const configured = (provider: string, model: string, startSession = false) => {
    const session = vm.snapshot.sessions.find((session) => session.id === vm.settingsReturnSession);
    if (!session) {
      if (startSession) {
        vm.showFleet();
        if (vm.snapshot.projects.length) vm.newSession();
        else vm.setSection('projects');
      }
      return;
    }
    void vm.run(async () => {
      await request('engine.send', {
        id: session.id,
        message: {
          type: 'model.switch',
          payload: { provider, model, requestId: crypto.randomUUID() },
        },
      });
      vm.setSettingsReturnSession(null);
      vm.jumpToSession(session);
    });
  };
  if (!state.connected)
    return (
      <div className="runtime-state">
        <h2>{t('settings.loading')}</h2>
      </div>
    );
  function openSection(id: string, focusContent = false) {
    if (id === section) {
      if (focusContent) detail.current?.focus();
      return;
    }
    navigation.current = focusContent ? 'focus' : 'scroll';
    if (id === 'models') setModelsOpened(true);
    if (id === 'brain') setBrainOpened(true);
    setSection(id);
  }
  const clearSearch = () => {
    setSearch('');
    searchInput.current?.focus();
  };
  const feedback = (
    <>
      {error && (
        <div className="session-error settings-feedback-error" role="alert">
          <span>{localizedText(error, 'settingsMessage', t)}</span>
          <Button
            variant="secondary"
            size="xs"
            disabled={busy || (!loaded && loading)}
            onClick={() => void reload()}
          >
            {loaded ? t('settings.saveBar.reloadSaved') : t('gate.retry')}
          </Button>
        </div>
      )}
      <div className={notice ? 'studio-notice settings-notice' : 'settings-notice'} role="status">
        {notice && (
          <>
            <Check size={13} aria-hidden="true" />
            {localizedText(notice, 'settingsMessage', t)}
          </>
        )}
      </div>
    </>
  );
  return (
    <section className="wrongstack-settings" aria-label={t('rail.settings')}>
      {/* The header row already names this page; only the way back gets a row of its own. */}
      {vm.settingsReturnSession && (
        <header className="wrongstack-settings-heading">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              const session = vm.snapshot.sessions.find(
                (session) => session.id === vm.settingsReturnSession,
              );
              vm.setSettingsReturnSession(null);
              if (session) vm.jumpToSession(session);
            }}
          >
            <ArrowLeft size={14} />
            {t('settings.back')}
          </Button>
        </header>
      )}
      <div className="settings-workspace">
        <nav className="settings-navigation" aria-label={t('settings.sections')}>
          <div className="settings-search">
            <Search size={15} aria-hidden="true" />
            <input
              ref={searchInput}
              aria-label={t('settings.search')}
              placeholder={t('settings.find')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && search) {
                  e.stopPropagation();
                  clearSearch();
                }
              }}
            />
            {search && (
              <button type="button" aria-label={searchWords.clear} onClick={clearSearch}>
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </div>
          <SettingsSectionSelect
            sections={pickerSections}
            section={section}
            onSelect={openSection}
          />
          <p className="settings-search-status" role="status">
            {!shown.length && searchWords.empty}
          </p>
          {shown.map(({ id, title, Icon, group, guide, groupKey }, index) => (
            <Fragment key={id}>
              {shown[index - 1]?.group !== group && (
                <small className="settings-nav-group" data-settings-group={groupKey}>
                  {group}
                </small>
              )}
              <button
                type="button"
                aria-current={section === id ? 'page' : undefined}
                data-settings-group={groupKey}
                data-section={id}
                title={guide ?? title}
                onClick={() => openSection(id, true)}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{title}</span>
              </button>
            </Fragment>
          ))}
        </nav>
        <section
          className="settings-detail"
          data-settings-group={currentSection.groupKey}
          aria-label={currentSection.title}
          tabIndex={-1}
          ref={detail}
        >
          <div className="settings-category">
            <span className="settings-slip" aria-hidden="true">
              <currentSection.Icon size={24} />
            </span>
            <div>
              <span>{currentSection.group}</span>
              {currentSection.guide && <p>{currentSection.guide}</p>}
            </div>
          </div>
          {(!loaded || !heading || section === 'brain') && feedback}
          {!heading && Object.keys(dirty).length > 0 && (
            <p className="settings-draft-note">
              {t('settings.saveBar.unsaved', { count: Object.keys(dirty).length })}
            </p>
          )}
          {loaded && modelsOpened && (
            <div hidden={section !== 'models'}>
              <ModelCatalogSettings command={command} />
            </div>
          )}
          {loaded && brainOpened && (
            <div hidden={section !== 'brain'}>
              <BrainPolicySettings command={command} />
              <BrainDecisions command={command} />
              <JevSettings command={command} />
            </div>
          )}
          {!loaded ? (
            loading && (
              <p className="quiet-state" role="status">
                {t('settings.loading')}
              </p>
            )
          ) : section === 'providers' ? (
            <ProviderSettings
              state={state}
              send={send}
              command={command}
              onError={vm.reportError}
              onConfigured={configured}
            />
          ) : section === 'models' || section === 'brain' ? null : section === 'skills' ? (
            <SkillLibrary command={command} scope="profile" />
          ) : section === 'integrations' ? (
            <IntegrationSettings
              command={command}
              capabilities={
                Array.isArray(state.results['session.start']?.['protocolCapabilities'])
                  ? (state.results['session.start']['protocolCapabilities'] as unknown[])
                  : []
              }
            />
          ) : section === 'project-sync' ? (
            <ProjectSyncSettings
              key={vm.currentProject?.id ?? ''}
              projectId={vm.currentProject?.id ?? ''}
            />
          ) : section === 'setup' || section === 'quota' || section === 'model-tests' ? (
            <ProviderSurfaces
              page={section === 'model-tests' ? 'tests' : section === 'quota' ? 'quota' : 'setup'}
              state={state}
              command={command}
              send={send}
              onConfigured={(provider, model) => configured(provider, model, true)}
              onOtherSignIns={() => openSection('providers', true)}
              onBack={
                state.needsSetup
                  ? () => {
                      const session = vm.snapshot.sessions.find(
                        (item) => item.id === vm.settingsReturnSession,
                      );
                      vm.setSettingsReturnSession(null);
                      if (session) vm.jumpToSession(session);
                      else vm.showFleet();
                    }
                  : undefined
              }
              updatePrefs={(patch) =>
                void command('prefs.update', { ...patch }, ['key.operation_result']).catch(
                  vm.reportError,
                )
              }
            />
          ) : section === 'acp-clients' ? (
            <>
              <AcpClientsPage
                http={profileHttp()}
                onOpenExternal={openExternal}
                onNavigate={(page) => openSection(page, true)}
                visibility={{
                  disabledModels: modelReferences(draft['disabledModels']),
                  disabledProviders: modelReferences(draft['disabledProviders']),
                  busy,
                  onChange: (refs) => change('disabledModels', refs),
                }}
              />
              {Object.hasOwn(dirty, 'disabledModels') && (
                <div className="settings-save-bar">
                  <Button variant="primary" disabled={busy} onClick={() => void save()}>
                    <Save size={14} aria-hidden="true" />
                    {busy ? t('settings.saveBar.saving') : t('settings.saveBar.save')}
                  </Button>
                </div>
              )}
            </>
          ) : section === 'acp-doctor' ? (
            <AcpDoctorPage
              http={profileHttp()}
              onOpenExternal={openExternal}
              onNavigate={(page) => openSection(page, true)}
            />
          ) : section === 'health' ? (
            <>
              <ProviderHealth state={state} command={command} />
              <ProviderDiagnostics state={state} send={send} />
              <BackgroundServices command={command} autoHeals={state.serviceHealing} />
              <ConfigDoctor
                command={command}
                onApplied={() =>
                  setNotice(
                    'The profile configuration was repaired. Open settings forms still show the values read before; reload them before saving.',
                  )
                }
              />
            </>
          ) : section === 'instructions' ? (
            <>
              <UserInstructionsSettings
                command={command}
                value={instructionDraft}
                onChange={setInstructionDraft}
              />
              <SystemPromptPresets command={command} />
            </>
          ) : section === 'tool-access' ? (
            <>
              <ToolAccessSettings command={command} />
              <BrowserNetworkPolicy command={command} />
            </>
          ) : heading ? (
            <>
              <header className="settings-section-heading">
                <div>
                  <h2>{headingText?.title}</h2>
                  <p>{headingText?.description}</p>
                </div>
              </header>
              <div className="settings-defaults-note">{t('settings.defaultsNote')}</div>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void save();
                }}
              >
                <fieldset className="settings-form-fields" disabled={busy}>
                  {(fields?.fields as readonly SettingField[] | undefined)
                    ?.filter((field) => !field.when || settingValue(draft, field.when) === true)
                    .map((field) => (
                      <SettingRow
                        key={field.key}
                        field={field}
                        changed={
                          !sameSetting(
                            settingValue(base, field.key),
                            settingValue(draft, field.key),
                          )
                        }
                        value={settingValue(draft, field.key)}
                        onChange={(value) => change(...settingChange(draft, field.key, value))}
                        unavailableOptions={
                          field.key === 'autonomy'
                            ? unavailableAutonomyModes(
                                state.results['session.start'],
                                t('autonomyControl.eternalUnavailable'),
                              )
                            : undefined
                        }
                      />
                    ))}
                  {section === 'routing' && (
                    <FallbackPolicySettings draft={draft} change={change} command={command} />
                  )}
                  {section === 'capabilities' && <PluginToggles draft={draft} change={change} />}
                  {section === 'refinement' && (
                    <RefinementPolicySettings
                      draft={draft}
                      saved={base}
                      change={change}
                      command={command}
                    />
                  )}
                  {section === 'execution' && (
                    <ExecutionPolicySettings draft={draft} change={change} />
                  )}
                  {section === 'fleet' && <FleetPolicySettings draft={draft} change={change} />}
                  {section === 'model-routing' && (
                    <RoutingPolicySettings draft={draft} change={change} command={command} />
                  )}
                  {section === 'cost-tiers' && (
                    <TierPolicySettings draft={draft} change={change} command={command} />
                  )}
                  {section === 'resource-limits' && (
                    <LimitsPolicySettings draft={draft} change={change} />
                  )}
                  {section === 'reviews' && (
                    <ReviewPolicySettings
                      draft={draft}
                      saved={base}
                      change={change}
                      command={command}
                    />
                  )}
                  {section === 'availability' && (
                    <AvailabilitySettings draft={draft} change={change} command={command} />
                  )}
                  {section === 'model-visibility' && (
                    <ModelVisibilitySettings
                      draft={draft}
                      change={change}
                      command={command}
                      defaultProvider={state.provider}
                    />
                  )}
                </fieldset>
                <div className="settings-save-bar">
                  <div className="settings-save-feedback">{feedback}</div>
                  <span
                    className="settings-save-summary"
                    data-dirty={Object.keys(dirty).length > 0}
                  >
                    {Object.keys(dirty).length ? (
                      <PencilLine size={16} aria-hidden="true" />
                    ) : (
                      <CircleCheck size={16} aria-hidden="true" />
                    )}
                    {Object.keys(dirty).length
                      ? t('settings.saveBar.unsaved', { count: Object.keys(dirty).length })
                      : t('settings.saveBar.allSaved')}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy || !Object.keys(dirty).length}
                    onClick={() => {
                      setDraft(base);
                      setError('');
                      setNotice('');
                    }}
                  >
                    {t('settings.saveBar.discard')}
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    aria-disabled={busy || !Object.keys(dirty).length}
                  >
                    <Save size={14} aria-hidden="true" />
                    {busy ? t('settings.saveBar.saving') : t('settings.saveBar.save')}
                  </Button>
                </div>
              </form>
              {section === 'capabilities' && <PluginInstaller command={command} />}
              {section === 'fleet' && (
                <KanbanCompanionSettings projectId={vm.currentProject?.id ?? ''} />
              )}
            </>
          ) : null}
        </section>
      </div>
    </section>
  );
}
