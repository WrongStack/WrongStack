import {
  AcpClientsPage,
  AcpDoctorPage,
  type AcpHttpTransport,
} from '@wrongstack/project-surfaces/acp';
import {
  Bot,
  Brain,
  Bug,
  Cpu,
  FileText,
  Globe,
  Layers,
  ListPlus,
  Network,
  Palette,
  Puzzle,
  Radio,
  RotateCcw,
  Settings2,
  Shield,
  Stethoscope,
  Type,
  X,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { PageMotif } from '@/components/PageMotif';
import { isModelDisabled, isProviderDisabled } from '@/components/QuickModelSwitcher.filter';
import { toast } from '@/components/Toaster';
import { useProviderModels } from '@/hooks/useProviderModels';
import { useScrollPosition } from '@/hooks/useScrollPosition';
import { useWebSocket } from '@/hooks/useWebSocket';
import { i18n, useAppTranslation } from '@/i18n';
import { requestAuthOperation } from '@/lib/auth-operation';
import { openMainView, showPanel } from '@/lib/view-navigation';
import { useConfigStore, useUIStore } from '@/stores';
import { useLocalPrefs } from '@/stores/local-prefs';
import type { ProviderCustomModelWire, WSServerMessage } from '@/types';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { ScrollArea } from '../ui/scroll-area';
import { Tabs, TabsContent } from '../ui/tabs';
import { AgentSettingsTab } from './AgentSettingsTab';
import { AppearanceSettingsTab, ConnectionSettingsTab } from './BasicSettingsTabs';
import { ChimeraSettingsPanel } from './ChimeraSettingsPanel';
import { ContextSettingsTab } from './ContextSettingsTab';
import { DisplaySection } from './DisplaySection';
import { ExecutionSettingsTab } from './ExecutionSettingsTab';
import { FallbacksSection } from './FallbacksSection';
import { FleetSection } from './FleetSection';
import { FontSettingsTab } from './FontSettingsTab';
import { IntegrationsSection } from './IntegrationsSection';
import { JevSection } from './JevSection';
import { LogsSettingsTab } from './LogsSettingsTab';
import { ModelEffortSelect } from './ModelEffortSelect';
import { ModelSection } from './ModelSection';
import { ModelTiersSection } from './ModelTiersSection';
import {
  type CatalogProvider,
  ProviderSection,
  type ProviderTab,
  type SavedProvider,
} from './ProviderSection';
import { RoutingSection } from './RoutingSection';
import { SecuritySection } from './SecuritySection';
import { SettingsNavigation, type SettingsTab } from './SettingsNavigation';
import { SubagentModelsSection } from './SubagentModelsSection';
import { syncSettingsPreference } from './sync-settings-preference';

const webuiAcpHttp: AcpHttpTransport = async (resource, method = 'GET', body) => {
  const endpoint = resource.startsWith('/api/desktop/acp-')
    ? `/api/acp/${resource.slice('/api/desktop/acp-'.length)}`
    : resource;
  const res = await fetch(endpoint, {
    method,
    credentials: 'include',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data;
};

const TABS: SettingsTab[] = [
  {
    id: 'general',
    icon: <Palette className="h-3.5 w-3.5" />,
    labelKey: 'settings:tabs.general',
    descKey: 'settings:tabs.generalDesc',
  },
  {
    id: 'fonts',
    icon: <Type className="h-3.5 w-3.5" />,
    labelKey: 'settings:tabs.fonts',
    descKey: 'settings:tabs.fontsDesc',
  },
  {
    id: 'provider',
    icon: <Network className="h-3.5 w-3.5" />,
    labelKey: 'settings:tabs.provider',
    descKey: 'settings:tabs.providerDesc',
  },
  {
    id: 'acp-clients',
    icon: <Bot className="h-3.5 w-3.5" />,
    labelKey: 'settings:tabs.acpClients',
    descKey: 'settings:tabs.acpClientsDesc',
  },
  {
    id: 'acp-doctor',
    icon: <Stethoscope className="h-3.5 w-3.5" />,
    labelKey: 'settings:tabs.acpDoctor',
    descKey: 'settings:tabs.acpDoctorDesc',
  },
  {
    id: 'jev',
    icon: <Zap className="h-3.5 w-3.5" />,
    labelKey: 'settings:tabs.jev',
    descKey: 'settings:tabs.jevDesc',
  },
  {
    id: 'connection',
    icon: <Globe className="h-3.5 w-3.5" />,
    labelKey: 'settings:tabs.connection',
    descKey: 'settings:tabs.connectionDesc',
  },
  {
    id: 'agent',
    icon: <Bot className="h-3.5 w-3.5" />,
    labelKey: 'settings:tabs.agent',
    descKey: 'settings:tabs.agentDesc',
  },
  {
    id: 'execution',
    icon: <Zap className="h-3.5 w-3.5" />,
    labelKey: 'settings:tabs.execution',
    descKey: 'settings:tabs.executionDesc',
  },
  {
    id: 'fallbacks',
    icon: <Layers className="h-3.5 w-3.5" />,
    labelKey: 'settings:tabs.fallbacks',
    descKey: 'settings:tabs.fallbacksDesc',
  },
  {
    id: 'routing',
    icon: <ListPlus className="h-3.5 w-3.5" />,
    labelKey: 'settings:tabs.routing',
    descKey: 'settings:tabs.routingDesc',
  },
  {
    id: 'fleet',
    icon: <Radio className="h-3.5 w-3.5" />,
    labelKey: 'settings:tabs.fleet',
    descKey: 'settings:tabs.fleetDesc',
  },
  {
    id: 'integrations',
    icon: <Puzzle className="h-3.5 w-3.5" />,
    labelKey: 'settings:tabs.integrations',
    descKey: 'settings:tabs.integrationsDesc',
  },
  {
    id: 'chimera',
    icon: <Brain className="h-3.5 w-3.5" />,
    labelKey: 'settings:tabs.chimera',
    descKey: 'settings:tabs.chimeraDesc',
  },
  {
    id: 'context',
    icon: <FileText className="h-3.5 w-3.5" />,
    labelKey: 'settings:tabs.context',
    descKey: 'settings:tabs.contextDesc',
  },
  {
    id: 'logs',
    icon: <Bug className="h-3.5 w-3.5" />,
    labelKey: 'settings:tabs.logs',
    descKey: 'settings:tabs.logsDesc',
  },
  {
    id: 'security',
    icon: <Shield className="h-3.5 w-3.5" />,
    labelKey: 'settings:tabs.security',
    descKey: 'settings:tabs.securityDesc',
  },
  {
    id: 'display',
    icon: <Palette className="h-3.5 w-3.5" />,
    labelKey: 'settings:tabs.display',
    descKey: 'settings:tabs.displayDesc',
  },
];

interface CatalogModel {
  id: string;
  name: string;
  releaseDate?: string | undefined;
  contextWindow?: number | undefined;
  maxOutput?: number | undefined;
  inputCost?: number | undefined;
  outputCost?: number | undefined;
  capabilities: string[];
}

export function SettingsPanel() {
  const authOperations = useRef(new AbortController());
  useEffect(() => {
    authOperations.current = new AbortController();
    return () => authOperations.current.abort();
  }, []);
  const { settingsActiveTab, setSettingsActiveTab } = useUIStore(
    useShallow((s) => ({
      settingsActiveTab: s.settingsActiveTab,
      setSettingsActiveTab: s.setSettingsActiveTab,
    })),
  );
  const scrollAreaRef = useScrollPosition<HTMLDivElement>('settings');
  const modelSwitchingRef = useRef(false);
  const [modelSwitching, setModelSwitching] = useState(false);

  const {
    provider,
    model: activeModel,
    setProvider,
    setModel,
    wsConnected,
  } = useConfigStore(
    useShallow((s) => ({
      provider: s.provider,
      model: s.model,
      setProvider: s.setProvider,
      setModel: s.setModel,
      wsConnected: s.wsConnected,
    })),
  );
  const ws = useWebSocket();
  const wsClient = ws.client;
  const { updatePrefs, switchAutonomy, switchContextMode } = ws;
  const localPrefs = useLocalPrefs();
  const { t } = useAppTranslation();
  const fallbackCandidates = useProviderModels(true);

  const syncPref = useCallback(
    (key: string, value: unknown) => {
      syncSettingsPreference(localPrefs, updatePrefs, switchContextMode, key, value);
    },
    [localPrefs, updatePrefs, switchContextMode],
  );

  /**
   * Toggle one provider's disabled state. Mirrors the resolver's matching rule
   * (bare id, case-insensitive) so a casing difference can never leave a
   * provider half-on: the entry is replaced, not appended.
   */
  const toggleProviderDisabled = useCallback(
    (providerId: string) => {
      const key = providerId.trim().toLowerCase();
      const current = localPrefs.disabledProviders ?? [];
      const next = current.some((id) => id.trim().toLowerCase() === key)
        ? current.filter((id) => id.trim().toLowerCase() !== key)
        : [...current, providerId];
      syncPref('disabledProviders', next);
    },
    [localPrefs.disabledProviders, syncPref],
  );

  const [catalogProviders, setCatalogProviders] = useState<CatalogProvider[]>([]);
  const [catalogModels, setCatalogModels] = useState<Record<string, CatalogModel[]>>({});
  const [savedProviders, setSavedProviders] = useState<SavedProvider[]>([]);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(false);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [isLoadingSaved, setIsLoadingSaved] = useState(false);
  const [providerTab, setProviderTab] = useState<ProviderTab>('catalog');
  const [catalogQuery, setCatalogQuery] = useState('');
  const [resetOpen, setResetOpen] = useState(false);

  const resetConfirm = useCallback(() => {
    localPrefs.reset();
    setResetOpen(false);
    window.location.reload();
  }, [localPrefs]);
  const currentCatalogProvider = catalogProviders.find((p) => p.id === provider);
  const selectableCatalogModels = useMemo(
    () => ({
      ...catalogModels,
      [provider]: (catalogModels[provider] ?? []).filter(
        (candidate) =>
          !isProviderDisabled(provider, localPrefs.disabledProviders) &&
          !isModelDisabled(provider, candidate.id, localPrefs.disabledModels),
      ),
    }),
    [catalogModels, localPrefs.disabledModels, localPrefs.disabledProviders, provider],
  );
  const activeTabDef = TABS.find((tab) => tab.id === settingsActiveTab);
  const selectTab = useCallback(
    (tab: string) => {
      if (tab === settingsActiveTab) return;
      setSettingsActiveTab(tab);
      scrollAreaRef.current?.querySelector('[data-radix-scroll-area-viewport]')?.scrollTo(0, 0);
    },
    [scrollAreaRef, setSettingsActiveTab, settingsActiveTab],
  );

  useEffect(() => {
    const handleProviderCatalog = (msg: WSServerMessage) => {
      if (msg.type === 'provider.catalog') {
        const payload = msg.payload as { providers: CatalogProvider[] };
        setCatalogProviders(payload.providers.sort((a, b) => a.id.localeCompare(b.id)));
        setIsLoadingCatalog(false);
      }
    };

    const handleProviderModels = (msg: WSServerMessage) => {
      if (msg.type === 'provider.models') {
        const payload = msg.payload as { provider: string; models: CatalogModel[] };
        setCatalogModels((prev) => ({ ...prev, [payload.provider]: payload.models }));
        setIsLoadingModels(false);
      }
    };

    const handleSavedProviders = (msg: WSServerMessage) => {
      if (msg.type === 'providers.saved') {
        const payload = msg.payload as { providers: SavedProvider[] };
        const next = payload.providers.sort((a, b) => a.id.localeCompare(b.id));
        setSavedProviders(next);
        setIsLoadingSaved(false);
        if (next.length > 0) setProviderTab('saved');
      }
    };

    if (!wsConnected || !wsClient) return;

    const off1 = wsClient.on('provider.catalog', handleProviderCatalog);
    const off2 = wsClient.on('provider.models', handleProviderModels);
    const off3 = wsClient.on('providers.saved', handleSavedProviders);

    setIsLoadingCatalog(true);
    setIsLoadingSaved(true);
    wsClient.listProviders();
    wsClient.listSavedProviders();

    return () => {
      off1?.();
      off2?.();
      off3?.();
    };
  }, [wsConnected, wsClient]);

  const handleProviderSelect = useCallback(
    (providerId: string) => {
      setProvider(providerId);
      if (!catalogModels[providerId]) {
        setIsLoadingModels(true);
        ws.listProviderModels?.(providerId);
      }
    },
    [catalogModels, setProvider, ws],
  );

  const handleModelSelect = useCallback(
    async (modelId: string) => {
      if (modelSwitchingRef.current) return;
      const prevModel = useConfigStore.getState().model;
      const currentProvider = useConfigStore.getState().provider;
      if (!currentProvider || modelId === prevModel) return;
      modelSwitchingRef.current = true;
      setModelSwitching(true);
      setModel(modelId);
      try {
        toast.info(
          i18n.t('settings:toast.switchingTo', { provider: currentProvider, model: modelId }),
        );
        const result = await ws.switchModel?.(currentProvider, modelId);
        if (!result?.success) {
          setModel(prevModel);
          toast.error(result?.message ?? i18n.t('settings:toast.modelSwitchTimeout'));
        } else {
          toast.success(
            i18n.t(
              result.runActive
                ? 'settings:toast.modelSwitchedRunActive'
                : 'settings:toast.modelSwitchedNextRequest',
              { from: `${currentProvider} / ${prevModel}`, to: `${currentProvider} / ${modelId}` },
            ),
          );
        }
      } finally {
        modelSwitchingRef.current = false;
        setModelSwitching(false);
      }
    },
    [setModel, ws],
  );

  const handleAddKey = useCallback(
    (providerId: string, label: string, value: string) => {
      return requestAuthOperation(
        ws.client,
        {
          type: 'key.add',
          payload: { providerId, label, apiKey: value },
        },
        authOperations.current.signal,
        () => toast.error(t('settings:provider.operationTimeout')),
      );
    },
    [ws, t],
  );

  const handleDeleteKey = useCallback(
    (providerId: string, label: string) => {
      return requestAuthOperation(
        ws.client,
        {
          type: 'key.delete',
          payload: { providerId, label },
        },
        authOperations.current.signal,
        () => toast.error(t('settings:provider.operationTimeout')),
      );
    },
    [ws, t],
  );

  const handleSetActiveKey = useCallback(
    (providerId: string, label: string) => {
      return requestAuthOperation(
        ws.client,
        {
          type: 'key.set_active',
          payload: { providerId, label },
        },
        authOperations.current.signal,
        () => toast.error(t('settings:provider.operationTimeout')),
      );
    },
    [ws, t],
  );

  const handleAddProvider = useCallback(
    (
      id: string,
      family: string,
      baseUrl?: string | undefined,
      apiKey?: string,
      models?: string[] | undefined,
      customModels?: Record<string, ProviderCustomModelWire> | undefined,
      providerType?: string | undefined,
    ) => {
      return requestAuthOperation(
        ws.client,
        {
          type: 'provider.add',
          payload: {
            id,
            family,
            baseUrl,
            apiKey,
            models,
            customModels,
            ...(providerType ? { type: providerType } : {}),
          },
        },
        authOperations.current.signal,
        () => toast.error(t('settings:provider.operationTimeout')),
      );
    },
    [ws, t],
  );

  const handleRemoveProvider = useCallback(
    (providerId: string) => {
      return requestAuthOperation(
        ws.client,
        {
          type: 'provider.remove',
          payload: { providerId },
        },
        authOperations.current.signal,
        () => toast.error(t('settings:provider.operationTimeout')),
      );
    },
    [ws, t],
  );

  const handlePickProviderModel = useCallback(
    (providerId: string, modelId: string) => {
      ws.client.updateProvider({ id: providerId, models: [modelId] });
      if (providerId === useConfigStore.getState().provider) {
        setModel(modelId);
      }
    },
    [setModel, ws.client],
  );

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-gradient-to-b from-background/90 via-background/60 to-background/80">
      <header className="ws-page-header flex items-center justify-between gap-2 border-b border-border shrink-0">
        <PageMotif kind="system" />
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="ws-page-icon flex h-9 w-9 shrink-0 items-center justify-center border border-primary/20 bg-primary/10 text-primary">
            <Settings2 className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h1 className="text-foreground">{t('settings:title')}</h1>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {provider && activeModel ? `${provider} / ${activeModel}` : t('settings:subtitle')}
            </p>
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0 sm:w-auto sm:px-3"
          aria-label={t('settings:resetLabel')}
          onClick={() => setResetOpen(true)}
        >
          <RotateCcw className="h-4 w-4 sm:mr-2" />
          <span className="hidden sm:inline">{t('settings:resetLabel')}</span>
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0"
          aria-label={t('common:action.close')}
          onClick={() => showPanel('chat')}
        >
          <X className="h-4 w-4" />
        </Button>
      </header>

      <ScrollArea className="min-h-0 flex-1" ref={scrollAreaRef}>
        <div className="mx-auto max-w-7xl p-4 sm:p-6">
          <Tabs
            value={settingsActiveTab}
            onValueChange={selectTab}
            orientation="vertical"
            activationMode="manual"
            className="grid items-start gap-4 lg:grid-cols-[15.5rem_minmax(0,1fr)] lg:gap-6"
          >
            <SettingsNavigation tabs={TABS} activeTab={settingsActiveTab} onSelect={selectTab} />

            <div className="ws-settings-content min-w-0 space-y-0">
              {activeTabDef?.descKey && (
                <div className="ws-settings-section-title mb-5 flex items-start gap-3 border-b border-border/70 pb-4">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary">
                    {activeTabDef.icon}
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold tracking-tight">
                      {t(activeTabDef.labelKey)}
                    </h2>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      {t(activeTabDef.descKey)}
                    </p>
                  </div>
                </div>
              )}

              <TabsContent value="general" className="mt-0">
                <AppearanceSettingsTab />
              </TabsContent>

              <TabsContent value="fonts" className="mt-0">
                <FontSettingsTab />
              </TabsContent>

              <TabsContent value="provider" className="mt-0 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/25 bg-primary/5 p-4">
                  <div>
                    <p className="text-sm font-semibold">{t('settings:providerTest.title')}</p>
                    <p className="text-xs text-muted-foreground">
                      {t('settings:providerTest.description')}
                    </p>
                  </div>
                  <Button size="sm" onClick={() => openMainView('provider-test')}>
                    {t('settings:providerTest.open')}
                  </Button>
                </div>
                <ProviderSection
                  activeProvider={provider}
                  catalogProviders={catalogProviders}
                  isLoadingCatalog={isLoadingCatalog}
                  savedProviders={savedProviders}
                  isLoadingSaved={isLoadingSaved}
                  providerTab={providerTab}
                  setProviderTab={setProviderTab}
                  onSelectProvider={handleProviderSelect}
                  onAddKey={handleAddKey}
                  onDeleteKey={handleDeleteKey}
                  onSetActiveKey={handleSetActiveKey}
                  onAddProvider={handleAddProvider}
                  onRemoveProvider={handleRemoveProvider}
                  onPickProviderModel={handlePickProviderModel}
                  disabledProviders={localPrefs.disabledProviders}
                  onToggleProviderDisabled={toggleProviderDisabled}
                  ws={ws.client}
                  catalogQuery={catalogQuery}
                  setCatalogQuery={setCatalogQuery}
                />
                <div className="ws-panel rounded-xl border border-border/70 bg-card/80 p-5 shadow-sm">
                  <h3 className="text-sm font-semibold mb-4 flex items-center gap-2">
                    <Cpu className="h-4 w-4 text-muted-foreground" />
                    {t('settings:model.heading')}
                  </h3>
                  <ModelSection
                    provider={provider}
                    catalogModels={selectableCatalogModels}
                    currentCatalogProvider={currentCatalogProvider}
                    isLoadingModels={isLoadingModels}
                    setIsLoadingModels={setIsLoadingModels}
                    onModelSelect={handleModelSelect}
                    isSwitching={modelSwitching}
                    refreshModels={(pid) => ws.listProviderModels?.(pid)}
                  />
                  <ModelEffortSelect syncPref={syncPref} />
                </div>
              </TabsContent>

              <TabsContent value="connection" className="mt-0">
                <ConnectionSettingsTab />
              </TabsContent>

              <TabsContent value="agent" className="mt-0 space-y-6">
                <AgentSettingsTab syncPref={syncPref} switchAutonomy={switchAutonomy} />
              </TabsContent>

              <TabsContent value="execution" className="mt-0 space-y-6">
                <ExecutionSettingsTab syncPref={syncPref} fallbackCandidates={fallbackCandidates} />
              </TabsContent>

              <TabsContent value="fallbacks" className="mt-0">
                <FallbacksSection
                  syncPref={syncPref}
                  candidates={fallbackCandidates}
                  provider={provider}
                  activeModel={activeModel}
                  setProvider={setProvider}
                  setModel={setModel}
                  switchModel={ws.switchModel}
                />
              </TabsContent>

              <TabsContent value="routing" className="mt-0">
                <RoutingSection syncPref={syncPref} candidates={fallbackCandidates} />
                <div className="mt-6 border-t border-border pt-6">
                  <ModelTiersSection syncPref={syncPref} />
                </div>
                <div className="mt-6 border-t border-border pt-6">
                  <SubagentModelsSection syncPref={syncPref} candidates={fallbackCandidates} />
                </div>
              </TabsContent>

              <TabsContent value="fleet" className="mt-0">
                <FleetSection syncPref={syncPref} />
              </TabsContent>

              <TabsContent value="integrations" className="mt-0">
                <IntegrationsSection syncPref={syncPref} />
              </TabsContent>

              <TabsContent value="chimera" className="mt-0 space-y-6">
                <div className="ws-panel rounded-xl border border-border/70 bg-card/80 p-5 shadow-sm">
                  <ChimeraSettingsPanel
                    syncPref={syncPref}
                    sessionProvider={provider}
                    sessionModel={activeModel}
                  />
                </div>
              </TabsContent>

              <TabsContent value="context" className="mt-0 space-y-6">
                <ContextSettingsTab syncPref={syncPref} />
              </TabsContent>

              <TabsContent value="acp-clients" className="mt-0">
                <AcpClientsPage
                  http={webuiAcpHttp}
                  onNavigate={(page) => selectTab(page)}
                  visibility={{
                    disabledModels: localPrefs.disabledModels ?? [],
                    disabledProviders: localPrefs.disabledProviders,
                    onChange: (refs) => syncPref('disabledModels', refs),
                  }}
                />
              </TabsContent>

              <TabsContent value="acp-doctor" className="mt-0">
                <AcpDoctorPage http={webuiAcpHttp} onNavigate={(page) => selectTab(page)} />
              </TabsContent>

              <TabsContent value="jev" className="mt-0">
                <JevSection syncPref={syncPref} />
              </TabsContent>
              <TabsContent value="logs" className="mt-0 space-y-6">
                <LogsSettingsTab syncPref={syncPref} />
              </TabsContent>

              <TabsContent value="security" className="mt-0">
                <SecuritySection />
              </TabsContent>

              <TabsContent value="display" className="mt-0">
                <DisplaySection syncPref={syncPref} />
              </TabsContent>
            </div>
          </Tabs>
        </div>
      </ScrollArea>

      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{t('settings:resetConfirmTitle')}</DialogTitle>
            <DialogDescription>{t('settings:resetConfirmBody')}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setResetOpen(false)}>
              {t('settings:cancel')}
            </Button>
            <Button variant="destructive" onClick={resetConfirm}>
              {t('settings:resetConfirmAction')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
