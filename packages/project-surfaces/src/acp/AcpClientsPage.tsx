import { toErrorMessage } from '@wrongstack/core/utils/error';
import {
  Activity,
  Bot,
  LoaderCircle,
  Plus,
  RefreshCw,
  Save,
  Settings2,
  Stethoscope,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useAppTranslation } from '../lib/i18n';
import './acp-pages.css';

import { AcpAgentList, useAgentFilters } from './AcpAgentList.js';
import { AcpExternalClients } from './AcpExternalClients.js';
import type {
  AcpBridgeServer,
  AcpClientVisibility,
  AcpConfigData,
  AcpConfigResponse,
  AcpDoctorAgentEntry,
  AcpDoctorReport,
  AcpExternalClientsInventory,
  AcpInstallResponse,
  AcpPageProps,
} from './types.js';

type PageMode = 'agents' | 'external-clients';

const ALL_BRIDGE_SERVERS: readonly AcpBridgeServer[] = [
  'codebase-index',
  'sage',
  'mailbox',
  'kanban',
  'requirement-intake',
];

function openUrl(url: string, onOpenExternal?: (url: string) => void | Promise<void>) {
  if (onOpenExternal) {
    void Promise.resolve(onOpenExternal(url)).catch(() => undefined);
  } else if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export function AcpClientsPage({
  http,
  onOpenExternal,
  onNavigate,
  visibility,
}: AcpPageProps & { visibility?: AcpClientVisibility }) {
  const { t } = useAppTranslation();
  const [mode, setMode] = useState<PageMode>('agents');
  const filters = useAgentFilters();
  const [report, setReport] = useState<AcpDoctorReport | null>(null);
  const [externalClients, setExternalClients] = useState<AcpExternalClientsInventory | null>(null);
  const [config, setConfig] = useState<AcpConfigData>({});
  const [profileName, setProfileName] = useState('default');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const [installingId, setInstallingId] = useState<string | null>(null);
  const [probingId, setProbingId] = useState<string | null>(null);
  const [loggingInId, setLoggingInId] = useState<string | null>(null);
  const [awaitingLoginFocus, setAwaitingLoginFocus] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Override editor per card
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCmd, setEditCmd] = useState('');
  const [editArgs, setEditArgs] = useState('');

  // Global ACP config form
  const [sideModel, setSideModel] = useState('');
  const [bridgeServers, setBridgeServers] = useState<AcpBridgeServer[]>([
    'codebase-index',
    'sage',
    'mailbox',
    'kanban',
  ]);
  const [indexSurface, setIndexSurface] = useState<'mcp' | 'cli'>('mcp');
  const [savingConfig, setSavingConfig] = useState(false);

  // Add custom ACP agent form
  const [customId, setCustomId] = useState('');
  const [customCmd, setCustomCmd] = useState('');
  const [customArgs, setCustomArgs] = useState('');

  const load = useCallback(
    async (opts: { sync?: boolean; probe?: boolean } = {}) => {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams();
        if (opts.sync) params.set('sync', '1');
        if (opts.probe) params.set('probe', '1');
        const qs = params.toString();
        const [doctorRes, configRes, clientsRes] = await Promise.all([
          http(qs ? `/api/desktop/acp-doctor?${qs}` : '/api/desktop/acp-doctor'),
          http('/api/desktop/acp-config').catch(() => ({ profile: 'default', acp: {} })),
          http('/api/desktop/acp-clients').catch(() => null),
        ]);
        const doctor = doctorRes as AcpDoctorReport;
        const cfg = configRes as AcpConfigResponse;
        if (!Array.isArray(doctor?.agents)) throw new Error('Invalid ACP inventory response');
        setReport(doctor);
        if (clientsRes && Array.isArray((clientsRes as AcpExternalClientsInventory).clients)) {
          setExternalClients(clientsRes as AcpExternalClientsInventory);
        }
        setProfileName(cfg.profile || 'default');
        const acp = cfg.acp ?? {};
        setConfig(acp);
        setSideModel(acp.leader?.sideModel ?? '');
        setBridgeServers(acp.bridge?.servers ?? ['codebase-index', 'sage', 'mailbox', 'kanban']);
        setIndexSurface(acp.bridge?.indexSurface ?? 'mcp');
      } catch (err) {
        setError(toErrorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [http],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!awaitingLoginFocus || typeof window === 'undefined') return;
    const onFocus = () => {
      setAwaitingLoginFocus(false);
      void load();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [awaitingLoginFocus, load]);

  const launchLogin = async (agent: AcpDoctorAgentEntry) => {
    if (loggingInId) return;
    setLoggingInId(agent.id);
    setBanner(null);
    try {
      const res = (await http('/api/desktop/acp-agents/login', 'POST', { id: agent.id })) as {
        ok: boolean;
        message?: string;
        error?: string;
      };
      if (res.ok) {
        setAwaitingLoginFocus(true);
        setBanner({
          ok: true,
          text:
            res.message ||
            t('activity:acpClients.loginOpened', {
              name: agent.displayName,
              defaultValue: `Opened terminal for ${agent.displayName} login. Status will refresh when you return.`,
            }),
        });
      } else {
        setBanner({
          ok: false,
          text:
            res.error ||
            t('activity:acpDoctor.loginFailed', {
              name: agent.displayName,
              defaultValue: `Could not open login for ${agent.displayName}.`,
            }),
        });
      }
    } catch (err) {
      setBanner({ ok: false, text: toErrorMessage(err) });
    } finally {
      setLoggingInId(null);
    }
  };

  const copyText = (key: string, text: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text).then(() => {
        setCopiedKey(key);
        setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1600);
      });
    }
  };

  const probeAgent = async (agent: AcpDoctorAgentEntry) => {
    if (probingId) return;
    setProbingId(agent.id);
    setBanner(null);
    try {
      const res = (await http(
        `/api/desktop/acp-doctor?probe=1&agents=${encodeURIComponent(agent.id)}`,
      )) as AcpDoctorReport;
      const updated = res.agents[0];
      if (updated) {
        setReport((prev) =>
          prev
            ? {
                ...prev,
                agents: prev.agents.map((item) => (item.id === updated.id ? updated : item)),
              }
            : prev,
        );
        setBanner({
          ok: Boolean(updated.probe?.ok),
          text: updated.probe?.ok
            ? t('activity:acpDoctor.probeOk', {
                name: agent.displayName,
                ms: updated.probe.ms,
                defaultValue: `${agent.displayName}: ACP handshake OK (${updated.probe.ms}ms)`,
              })
            : t('activity:acpDoctor.probeFailed', {
                name: agent.displayName,
                error:
                  updated.probe?.error ??
                  t('activity:acpDoctor.unknownError', { defaultValue: 'unknown error' }),
                defaultValue: `${agent.displayName}: Handshake failed — ${updated.probe?.error ?? 'unknown error'}`,
              }),
        });
      }
    } catch (err) {
      setBanner({ ok: false, text: toErrorMessage(err) });
    } finally {
      setProbingId(null);
    }
  };

  const installAgent = async (agent: AcpDoctorAgentEntry) => {
    if (installingId) return;
    setInstallingId(agent.id);
    setBanner(null);
    try {
      const res = (await http('/api/desktop/acp-agents/install', 'POST', {
        id: agent.id,
      })) as AcpInstallResponse;
      if (res.ok) {
        setBanner({
          ok: true,
          text: res.entry?.loginCommand
            ? t('activity:acpClients.installedWithLogin', {
                name: agent.displayName,
                command: res.entry.loginCommand,
                defaultValue: `${agent.displayName} installed. Sign in with: ${res.entry.loginCommand}`,
              })
            : t('activity:acpClients.installedSuccess', {
                name: agent.displayName,
                defaultValue: `${agent.displayName} installed successfully.`,
              }),
        });
        await load();
      } else {
        setBanner({
          ok: false,
          text:
            res.error ||
            t('activity:acpDoctor.installFailed', {
              name: agent.displayName,
              defaultValue: `Failed to install ${agent.displayName}`,
            }),
        });
      }
    } catch (err) {
      setBanner({ ok: false, text: toErrorMessage(err) });
    } finally {
      setInstallingId(null);
    }
  };

  const persistConfig = async (nextAcp: AcpConfigData, successMessage: string) => {
    setSavingConfig(true);
    setBanner(null);
    try {
      const res = (await http('/api/desktop/acp-config', 'POST', { acp: nextAcp })) as {
        ok: boolean;
        error?: string;
        acp?: AcpConfigData;
      };
      if (!res.ok) {
        setBanner({
          ok: false,
          text:
            res.error ||
            t('activity:acpClients.saveConfigFailed', {
              defaultValue: 'Could not save ACP configuration.',
            }),
        });
        return false;
      }
      setConfig(res.acp ?? nextAcp);
      setBanner({ ok: true, text: successMessage });
      await load();
      return true;
    } catch (err) {
      setBanner({ ok: false, text: toErrorMessage(err) });
      return false;
    } finally {
      setSavingConfig(false);
    }
  };

  const saveGlobalConfig = async () => {
    const nextAcp: AcpConfigData = {
      ...(config.agents && Object.keys(config.agents).length > 0 ? { agents: config.agents } : {}),
      bridge: {
        ...(config.bridge?.agents ? { agents: config.bridge.agents } : {}),
        servers: bridgeServers,
        indexSurface,
      },
      ...(sideModel.trim() ? { leader: { sideModel: sideModel.trim() } } : {}),
    };
    await persistConfig(
      nextAcp,
      t('activity:acpClients.savedGlobalConfig', {
        profile: profileName,
        defaultValue: `Saved ACP runtime configuration to profile "${profileName}".`,
      }),
    );
  };

  const saveOverride = async (agentId: string) => {
    const cmd = editCmd.trim();
    if (!cmd) {
      setBanner({
        ok: false,
        text: t('activity:acpClients.commandEmpty', { defaultValue: 'Command cannot be empty.' }),
      });
      return;
    }
    const args = editArgs.trim() ? editArgs.trim().split(/\s+/) : [];
    const nextAgents = {
      ...(config.agents ?? {}),
      [agentId]: { command: cmd, ...(args.length > 0 ? { args } : {}) },
    };
    const ok = await persistConfig(
      { ...config, agents: nextAgents },
      t('activity:acpClients.savedOverride', {
        id: agentId,
        defaultValue: `Saved custom ACP launch command for "${agentId}".`,
      }),
    );
    if (ok) setEditingId(null);
  };

  const removeOverride = async (agentId: string) => {
    const nextAgents = { ...(config.agents ?? {}) };
    delete nextAgents[agentId];
    const nextConfig: AcpConfigData = { ...config };
    if (Object.keys(nextAgents).length > 0) {
      nextConfig.agents = nextAgents;
    } else {
      delete nextConfig.agents;
    }
    const ok = await persistConfig(
      nextConfig,
      t('activity:acpClients.removedOverride', {
        id: agentId,
        defaultValue: `Removed custom override for "${agentId}".`,
      }),
    );
    if (ok) setEditingId(null);
  };

  const addCustomAgent = async () => {
    const id = customId.trim().toLowerCase();
    const cmd = customCmd.trim();
    if (!id || !cmd) {
      setBanner({
        ok: false,
        text: t('activity:acpClients.enterIdAndCmd', {
          defaultValue: 'Enter both an agent ID and launch command.',
        }),
      });
      return;
    }
    const args = customArgs.trim() ? customArgs.trim().split(/\s+/) : [];
    const nextAgents = {
      ...(config.agents ?? {}),
      [id]: { command: cmd, ...(args.length > 0 ? { args } : {}) },
    };
    const ok = await persistConfig(
      { ...config, agents: nextAgents },
      t('activity:acpClients.addedCustomAgent', {
        id,
        defaultValue: `Added custom ACP agent "${id}".`,
      }),
    );
    if (ok) {
      setCustomId('');
      setCustomCmd('');
      setCustomArgs('');
    }
  };

  const toggleBridgeServer = (server: AcpBridgeServer) => {
    setBridgeServers((prev) =>
      prev.includes(server) ? prev.filter((item) => item !== server) : [...prev, server],
    );
  };

  return (
    <div className="ws-acp-page">
      <div className="ws-acp-hero">
        <div className="ws-acp-hero-copy">
          <h2 className="ws-acp-hero-title">
            <Bot size={20} />{' '}
            {t('activity:acpClients.title', { defaultValue: 'ACP Agents & Clients' })}
          </h2>
          <p className="ws-acp-hero-desc">
            {t('activity:acpClients.description', {
              defaultValue:
                'Manage external ACP coding agents (Claude Code, Codex, OpenCode, Antigravity, Pi, Kimi, MiniMax, Factory Droid, Command Code, …) that WrongStack drives, or connect WrongStack (`wstack acp`) inside external ACP clients like Zed, VS Code, JetBrains, Neovim, Emacs, Obsidian, and acpx.',
            })}
          </p>
        </div>
        <div className="ws-acp-actions">
          {onNavigate && (
            <button type="button" className="ws-acp-btn" onClick={() => onNavigate('acp-doctor')}>
              <Stethoscope size={14} />{' '}
              {t('activity:acpClients.openDoctor', { defaultValue: 'Open ACP Doctor' })}
            </button>
          )}
          <button
            type="button"
            className="ws-acp-btn"
            disabled={loading}
            onClick={() => void load({ sync: true })}
          >
            <RefreshCw size={14} className={loading ? 'ws-acp-spin' : undefined} />{' '}
            {t('activity:acpClients.syncRegistry', { defaultValue: 'Sync Registry' })}
          </button>
          <button
            type="button"
            className="ws-acp-btn primary"
            disabled={loading}
            onClick={() => void load({ probe: true })}
          >
            <Activity size={14} />{' '}
            {t('activity:acpClients.probeAllInstalled', { defaultValue: 'Probe All Installed' })}
          </button>
        </div>
      </div>

      <div
        className="ws-acp-tabs"
        role="tablist"
        aria-label={t('activity:acpClients.directionLabel', { defaultValue: 'ACP Direction' })}
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'agents'}
          className={`ws-acp-tab${mode === 'agents' ? ' active' : ''}`}
          onClick={() => setMode('agents')}
        >
          {t('activity:acpClients.tabAgents', {
            count: report?.summary.installed ?? 0,
            defaultValue: `ACP Agents (${report?.summary.installed ?? 0} installed)`,
          })}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'external-clients'}
          className={`ws-acp-tab${mode === 'external-clients' ? ' active' : ''}`}
          onClick={() => setMode('external-clients')}
        >
          {t('activity:acpClients.tabExternalClients', {
            count: externalClients?.clients.length ?? 0,
            defaultValue: `Use WrongStack in Other Clients (${externalClients?.clients.length ?? 0} detected)`,
          })}
        </button>
      </div>

      {mode === 'external-clients' ? (
        <AcpExternalClients
          externalClients={externalClients}
          copiedKey={copiedKey}
          copyText={copyText}
          openUrl={(url) => openUrl(url, onOpenExternal)}
        />
      ) : (
        <>
          {report && (
            <div className="ws-acp-kpis">
              <div className="ws-acp-kpi">
                <span className="ws-acp-kpi-label">
                  {t('activity:acpDoctor.kpiInstalled', { defaultValue: 'Installed' })}
                </span>
                <span className="ws-acp-kpi-value">{report.summary.installed}</span>
              </div>
              <div className="ws-acp-kpi">
                <span className="ws-acp-kpi-label">
                  {t('activity:acpClients.kpiLoggedInReady', {
                    defaultValue: 'Logged In (Ready)',
                  })}
                </span>
                <span className="ws-acp-kpi-value ok">{report.summary.ready}</span>
              </div>
              <div className="ws-acp-kpi">
                <span className="ws-acp-kpi-label">
                  {t('activity:acpClients.kpiNeedsLogin', { defaultValue: 'Needs Login' })}
                </span>
                <span className="ws-acp-kpi-value warn">{report.summary.needsLogin}</span>
              </div>
              <div className="ws-acp-kpi">
                <span className="ws-acp-kpi-label">
                  {t('activity:acpClients.kpiRegistryCatalog', {
                    defaultValue: 'Registry Catalog',
                  })}
                </span>
                <span className="ws-acp-kpi-value">
                  {report.environment.registry.synced
                    ? report.environment.registry.agentCount
                    : report.summary.total}
                </span>
              </div>
            </div>
          )}

          {error && (
            <div className="ws-acp-banner err" role="alert">
              <span>{error}</span>
            </div>
          )}
          {banner && (
            <div className={`ws-acp-banner ${banner.ok ? 'ok' : 'err'}`} role="status">
              <span>
                {banner.ok ? '✓ ' : '✗ '}
                {banner.text}
              </span>
            </div>
          )}

          <AcpAgentList
            filters={filters}
            report={report}
            loading={loading}
            config={config}
            copyText={copyText}
            copiedKey={copiedKey}
            savingConfig={savingConfig}
            loggingInId={loggingInId}
            probingId={probingId}
            installingId={installingId}
            editingId={editingId}
            setEditingId={setEditingId}
            editCmd={editCmd}
            setEditCmd={setEditCmd}
            editArgs={editArgs}
            setEditArgs={setEditArgs}
            saveOverride={saveOverride}
            removeOverride={removeOverride}
            launchLogin={launchLogin}
            probeAgent={probeAgent}
            installAgent={installAgent}
            openUrl={(url) => openUrl(url, onOpenExternal)}
            visibility={visibility}
          />

          {/* Global ACP Configuration Section */}
          <section
            className="ws-acp-section"
            aria-label={t('activity:acpClients.runtimeConfigSectionLabel', {
              defaultValue: 'ACP Runtime Configuration',
            })}
          >
            <h3>
              <Settings2 size={16} />{' '}
              {t('activity:acpClients.runtimeConfigHeading', {
                profile: profileName,
                defaultValue: `ACP Runtime & Bridge Configuration (Profile: ${profileName})`,
              })}
            </h3>
            <div className="ws-acp-form-grid">
              <div className="ws-acp-field">
                <label htmlFor="acp-side-model">
                  {t('activity:acpClients.labelSideModel', {
                    defaultValue: 'Leader Side Model (titles, summaries, refiner)',
                  })}
                </label>
                <input
                  id="acp-side-model"
                  value={sideModel}
                  onChange={(e) => setSideModel(e.target.value)}
                  placeholder="e.g. openai/gpt-4.1-mini (optional)"
                />
              </div>
              <div className="ws-acp-field">
                <label htmlFor="acp-index-surface">
                  {t('activity:acpClients.labelIndexSurface', {
                    defaultValue: 'Codebase Index Surface',
                  })}
                </label>
                <select
                  id="acp-index-surface"
                  value={indexSurface}
                  onChange={(e) => setIndexSurface(e.target.value === 'cli' ? 'cli' : 'mcp')}
                >
                  <option value="mcp">
                    {t('activity:acpClients.indexSurfaceMcp', {
                      defaultValue: 'MCP Server (default)',
                    })}
                  </option>
                  <option value="cli">CLI (`wstack tools run codebase-*`)</option>
                </select>
              </div>
            </div>
            <div className="ws-acp-field">
              <span style={{ fontWeight: 600, opacity: 0.85 }}>
                {t('activity:acpClients.bridgeServersLabel', {
                  defaultValue: 'WrongStack MCP Bridge Servers',
                })}
              </span>
              <div className="ws-acp-tabs">
                {ALL_BRIDGE_SERVERS.map((srv) => {
                  const active = bridgeServers.includes(srv);
                  return (
                    <button
                      key={srv}
                      type="button"
                      className={`ws-acp-tab${active ? ' active' : ''}`}
                      onClick={() => toggleBridgeServer(srv)}
                    >
                      {active ? '✓ ' : '+ '}
                      {srv}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="ws-acp-actions">
              <button
                type="button"
                className="ws-acp-btn primary"
                disabled={savingConfig}
                onClick={() => void saveGlobalConfig()}
              >
                {savingConfig ? (
                  <LoaderCircle size={13} className="ws-acp-spin" />
                ) : (
                  <Save size={13} />
                )}
                {t('activity:acpClients.saveConfig', { defaultValue: 'Save ACP Config' })}
              </button>
            </div>
          </section>

          {/* Add Custom ACP Agent */}
          <section
            className="ws-acp-section"
            aria-label={t('activity:acpClients.addCustomSectionLabel', {
              defaultValue: 'Add Custom ACP Agent',
            })}
          >
            <h3>
              <Plus size={16} />{' '}
              {t('activity:acpClients.addCustomHeading', {
                defaultValue: 'Register Custom ACP Agent',
              })}
            </h3>
            <div className="ws-acp-form-grid">
              <div className="ws-acp-field">
                <label htmlFor="acp-custom-id">
                  {t('activity:acpClients.labelAgentId', { defaultValue: 'Agent ID' })}
                </label>
                <input
                  id="acp-custom-id"
                  value={customId}
                  onChange={(e) => setCustomId(e.target.value)}
                  placeholder="e.g. my-agent"
                />
              </div>
              <div className="ws-acp-field">
                <label htmlFor="acp-custom-cmd">
                  {t('activity:acpClients.labelCommand', { defaultValue: 'Command' })}
                </label>
                <input
                  id="acp-custom-cmd"
                  value={customCmd}
                  onChange={(e) => setCustomCmd(e.target.value)}
                  placeholder="e.g. my-agent-cli"
                />
              </div>
              <div className="ws-acp-field">
                <label htmlFor="acp-custom-args">
                  {t('activity:acpClients.labelArgs', {
                    defaultValue: 'Args (space-separated)',
                  })}
                </label>
                <input
                  id="acp-custom-args"
                  value={customArgs}
                  onChange={(e) => setCustomArgs(e.target.value)}
                  placeholder="e.g. acp --stdio"
                />
              </div>
            </div>
            <div className="ws-acp-actions">
              <button
                type="button"
                className="ws-acp-btn primary"
                disabled={savingConfig}
                onClick={() => void addCustomAgent()}
              >
                <Plus size={13} />{' '}
                {t('activity:acpClients.addCustomButton', { defaultValue: 'Add Custom Agent' })}
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
