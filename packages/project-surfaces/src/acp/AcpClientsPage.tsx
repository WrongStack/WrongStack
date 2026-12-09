import { toErrorMessage } from '@wrongstack/core/utils/error';
import {
  Activity,
  AlertTriangle,
  Bot,
  Check,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  LoaderCircle,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Stethoscope,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppTranslation } from '../lib/i18n';
import './acp-pages.css';
import type {
  AcpBridgeServer,
  AcpConfigData,
  AcpConfigResponse,
  AcpDoctorAgentEntry,
  AcpDoctorReport,
  AcpExternalClientsInventory,
  AcpInstallResponse,
  AcpPageProps,
} from './types.js';

type PageMode = 'agents' | 'external-clients';
type FilterTab = 'all' | 'ready' | 'needs-login' | 'available';

const ALL_BRIDGE_SERVERS: readonly AcpBridgeServer[] = [
  'codebase-index',
  'sage',
  'mailbox',
  'kanban',
  'requirement-intake',
];

function buildManualClientRecipes(wstackCommand: string) {
  const cmd = wstackCommand || 'wstack';
  return [
    {
      id: 'zed-manual',
      name: 'Zed',
      category: 'Editor / IDE',
      guide: 'https://zed.dev/docs/ai/external-agents',
      note: 'Add under settings.json → agent_servers',
      config: JSON.stringify(
        { agent_servers: { WrongStack: { type: 'custom', command: cmd, args: ['acp'] } } },
        null,
        2,
      ),
    },
    {
      id: 'vscode-manual',
      name: 'VS Code / Cursor / Windsurf / Trae',
      category: 'Editor / IDE',
      guide: 'https://github.com/formulahendry/vscode-acp#quick-start',
      note: 'Install ACP Client (or ACP Pro on Open VSX) and add to settings.json',
      config: JSON.stringify(
        { 'acp.agents': { WrongStack: { command: cmd, args: ['acp'] } } },
        null,
        2,
      ),
    },
    {
      id: 'jetbrains-manual',
      name: 'JetBrains IDEs (IntelliJ, WebStorm, PyCharm, …)',
      category: 'Editor / IDE',
      guide: 'https://www.jetbrains.com/help/ai-assistant/acp.html',
      note: 'Configure in AI Assistant → ACP External Agents',
      config: JSON.stringify(
        { agent_servers: { WrongStack: { command: cmd, args: ['acp'] } } },
        null,
        2,
      ),
    },
    {
      id: 'neovim-manual',
      name: 'Neovim (CodeCompanion / avante.nvim / agentic.nvim)',
      category: 'Editor / IDE',
      guide: 'https://agentclientprotocol.com/get-started/clients',
      note: 'Register WrongStack as an ACP stdio server',
      config: `command = "${cmd}", args = { "acp" }`,
    },
    {
      id: 'emacs-manual',
      name: 'Emacs (agent-shell.el)',
      category: 'Editor / IDE',
      guide: 'https://agentclientprotocol.com/get-started/clients',
      note: 'Point agent-shell at WrongStack ACP stdio transport',
      config: `(setq agent-shell-acp-command '("${cmd}" "acp"))`,
    },
    {
      id: 'obsidian-manual',
      name: 'Obsidian (Agent Client)',
      category: 'Workspace',
      guide: 'https://agentclientprotocol.com/get-started/clients',
      note: 'Add a custom ACP agent in Obsidian Agent Client settings',
      config: JSON.stringify({ name: 'WrongStack', command: cmd, args: ['acp'] }, null, 2),
    },
    {
      id: 'acpx-manual',
      name: 'acpx (Scriptable ACP CLI)',
      category: 'Terminal',
      guide: 'https://github.com/openclaw/acpx/blob/main/docs/custom-agents.md',
      note: 'Add to acpx config',
      config: JSON.stringify({ agents: { wrongstack: { argv: [cmd, 'acp'] } } }, null, 2),
    },
    {
      id: 'generic-acp',
      name: 'Any ACP v1 Client (Stdio JSON-RPC)',
      category: 'Generic',
      guide: 'https://agentclientprotocol.com/get-started/clients',
      note: 'WrongStack speaks standard ACP v1 over stdio when launched with `acp`',
      config: `${cmd} acp`,
    },
  ];
}

function openUrl(url: string, onOpenExternal?: (url: string) => void | Promise<void>) {
  if (onOpenExternal) {
    void Promise.resolve(onOpenExternal(url)).catch(() => undefined);
  } else if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export function AcpClientsPage({ http, onOpenExternal, onNavigate }: AcpPageProps) {
  const { t } = useAppTranslation();
  const [mode, setMode] = useState<PageMode>('agents');
  const [report, setReport] = useState<AcpDoctorReport | null>(null);
  const [externalClients, setExternalClients] = useState<AcpExternalClientsInventory | null>(null);
  const [config, setConfig] = useState<AcpConfigData>({});
  const [profileName, setProfileName] = useState('default');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const [tab, setTab] = useState<FilterTab>('all');
  const [search, setSearch] = useState('');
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

  const agents = report?.agents ?? [];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return agents.filter((agent) => {
      if (agent.status === 'quarantined' && !agent.configured) return false;
      if (tab === 'ready' && agent.status !== 'ready') return false;
      if (tab === 'needs-login' && agent.status !== 'needs-login') return false;
      if (tab === 'available' && agent.installed) return false;
      if (q) {
        const hay = `${agent.id} ${agent.displayName} ${agent.vendor}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [agents, tab, search]);

  const manualClientRecipes = useMemo(
    () => buildManualClientRecipes(externalClients?.command ?? 'wstack'),
    [externalClients?.command],
  );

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
        <>
          <section
            className="ws-acp-section"
            aria-label={t('activity:acpClients.detectedSectionLabel', {
              defaultValue: 'Detected ACP Clients on This Machine',
            })}
          >
            <div className="ws-acp-card-head">
              <h3>
                {t('activity:acpClients.detectedHeading', {
                  defaultValue: 'Detected Editors & Tools on This Machine',
                })}
              </h3>
              <button
                type="button"
                className="ws-acp-btn"
                onClick={() =>
                  openUrl('https://agentclientprotocol.com/get-started/clients', onOpenExternal)
                }
              >
                <ExternalLink size={13} />{' '}
                {t('activity:acpClients.officialDirectory', {
                  defaultValue: 'Official ACP Clients Directory',
                })}
              </button>
            </div>
            <div className="ws-acp-cmd">
              <span>
                {externalClients?.command ? `${externalClients.command} acp` : 'wstack acp'}
              </span>
              <button
                type="button"
                className="ws-acp-btn"
                onClick={() =>
                  copyText(
                    'wstack-cmd',
                    externalClients?.command ? `${externalClients.command} acp` : 'wstack acp',
                  )
                }
              >
                {copiedKey === 'wstack-cmd' ? <Check size={12} /> : <Copy size={12} />}
                {copiedKey === 'wstack-cmd'
                  ? t('activity:acpDoctor.copied', { defaultValue: 'Copied' })
                  : t('activity:acpClients.copyCommand', { defaultValue: 'Copy command' })}
              </button>
            </div>
            {externalClients && externalClients.clients.length > 0 ? (
              <div className="ws-acp-grid">
                {externalClients.clients.map((client) => (
                  <article key={client.id} className="ws-acp-card ready">
                    <div className="ws-acp-card-head">
                      <div className="ws-acp-card-title">
                        <strong>{client.name}</strong>
                        <code>{client.status}</code>
                      </div>
                      <span className="ws-acp-pill ok">
                        <Check size={12} />{' '}
                        {t('activity:acpClients.detectedPill', { defaultValue: 'Detected' })}
                      </span>
                    </div>
                    {client.config && (
                      <div className="ws-acp-cmd">
                        <pre style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{client.config}</pre>
                        <button
                          type="button"
                          className="ws-acp-btn"
                          onClick={() => copyText(`ext:${client.id}`, client.config!)}
                        >
                          {copiedKey === `ext:${client.id}` ? (
                            <Check size={12} />
                          ) : (
                            <Copy size={12} />
                          )}
                          {copiedKey === `ext:${client.id}`
                            ? t('activity:acpDoctor.copied', { defaultValue: 'Copied' })
                            : t('activity:acpDoctor.copy', { defaultValue: 'Copy' })}
                        </button>
                      </div>
                    )}
                    <div className="ws-acp-actions">
                      <button
                        type="button"
                        className="ws-acp-btn"
                        onClick={() => openUrl(client.guide, onOpenExternal)}
                      >
                        <ExternalLink size={13} />{' '}
                        {t('activity:acpClients.setupGuide', { defaultValue: 'Setup Guide' })}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p className="ws-acp-hero-desc">
                {t('activity:acpClients.noDetectedClients', {
                  defaultValue:
                    'No auto-detected ACP client editor found yet — use any ready-made config below to connect WrongStack (`wstack acp`) to your editor or workspace.',
                })}
              </p>
            )}
          </section>

          <section
            className="ws-acp-section"
            aria-label={t('activity:acpClients.recipesSectionLabel', {
              defaultValue: 'Setup Recipes for ACP Clients',
            })}
          >
            <h3>
              {t('activity:acpClients.recipesHeading', {
                defaultValue: 'Setup Snippets for Popular ACP Clients',
              })}
            </h3>
            <div className="ws-acp-grid">
              {manualClientRecipes.map((item) => (
                <article key={item.id} className="ws-acp-card">
                  <div className="ws-acp-card-head">
                    <div className="ws-acp-card-title">
                      <strong>{item.name}</strong>
                      <code>{item.category}</code>
                    </div>
                  </div>
                  <p className="ws-acp-hero-desc">{item.note}</p>
                  <div className="ws-acp-cmd">
                    <pre style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{item.config}</pre>
                    <button
                      type="button"
                      className="ws-acp-btn"
                      onClick={() => copyText(`recipe:${item.id}`, item.config)}
                    >
                      {copiedKey === `recipe:${item.id}` ? <Check size={12} /> : <Copy size={12} />}
                      {copiedKey === `recipe:${item.id}`
                        ? t('activity:acpDoctor.copied', { defaultValue: 'Copied' })
                        : t('activity:acpDoctor.copy', { defaultValue: 'Copy' })}
                    </button>
                  </div>
                  <div className="ws-acp-actions">
                    <button
                      type="button"
                      className="ws-acp-btn"
                      onClick={() => openUrl(item.guide, onOpenExternal)}
                    >
                      <ExternalLink size={13} />{' '}
                      {t('activity:acpClients.docs', { defaultValue: 'Docs' })}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </>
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

          <div className="ws-acp-toolbar">
            <div className="ws-acp-tabs" role="tablist">
              {(
                [
                  [
                    'all',
                    t('activity:acpClients.filterAll', {
                      count: agents.filter((a) => a.status !== 'quarantined').length,
                      defaultValue: `All (${agents.filter((a) => a.status !== 'quarantined').length})`,
                    }),
                  ],
                  [
                    'ready',
                    t('activity:acpClients.filterReady', {
                      count: report?.summary.ready ?? 0,
                      defaultValue: `Ready (${report?.summary.ready ?? 0})`,
                    }),
                  ],
                  [
                    'needs-login',
                    t('activity:acpClients.filterNeedsLogin', {
                      count: report?.summary.needsLogin ?? 0,
                      defaultValue: `Needs Login (${report?.summary.needsLogin ?? 0})`,
                    }),
                  ],
                  [
                    'available',
                    t('activity:acpClients.filterInstallable', {
                      count: report?.summary.notInstalled ?? 0,
                      defaultValue: `Installable (${report?.summary.notInstalled ?? 0})`,
                    }),
                  ],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  className={`ws-acp-tab${tab === id ? ' active' : ''}`}
                  onClick={() => setTab(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="ws-acp-search">
              <Search size={14} />
              <input
                type="search"
                placeholder={t('activity:acpClients.filterPlaceholder', {
                  defaultValue: 'Filter ACP clients…',
                })}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          {loading && !report ? (
            <p role="status">
              <LoaderCircle size={15} className="ws-acp-spin" />{' '}
              {t('activity:acpClients.scanningStatus', {
                defaultValue: 'Scanning ACP clients and login status…',
              })}
            </p>
          ) : (
            <div className="ws-acp-grid">
              {filtered.map((agent) => {
                const isEditing = editingId === agent.id;
                const override = config.agents?.[agent.id];
                const canAutoInstall = Boolean(agent.install && agent.install.method !== 'manual');
                const isProbing = probingId === agent.id;
                const isInstalling = installingId === agent.id;
                const cardClass =
                  agent.health === 'error'
                    ? 'error'
                    : agent.status === 'ready'
                      ? 'ready'
                      : agent.status === 'needs-login'
                        ? 'needs-login'
                        : '';

                return (
                  <article key={agent.id} className={`ws-acp-card ${cardClass}`}>
                    <div className="ws-acp-card-head">
                      <div className="ws-acp-card-title">
                        <strong>{agent.displayName}</strong>
                        <code>
                          {agent.id}
                          {agent.registryVersion ? ` · v${agent.registryVersion}` : ''}
                          {agent.configured ? ' · custom override' : ''}
                        </code>
                      </div>
                      {agent.probe ? (
                        <span className={`ws-acp-pill ${agent.probe.ok ? 'ok' : 'err'}`}>
                          {agent.probe.ok ? <Check size={12} /> : <AlertTriangle size={12} />}
                          {agent.probe.ok
                            ? t('activity:acpClients.probeOkPill', {
                                ms: agent.probe.ms,
                                defaultValue: `OK · ${agent.probe.ms}ms`,
                              })
                            : t('activity:acpClients.probeFailedPill', {
                                defaultValue: 'Probe failed',
                              })}
                        </span>
                      ) : agent.status === 'ready' ? (
                        <span className="ws-acp-pill ok">
                          <Check size={12} />{' '}
                          {t('activity:acpClients.statusLoggedIn', { defaultValue: 'Logged in' })}
                        </span>
                      ) : agent.status === 'needs-login' ? (
                        <span className="ws-acp-pill warn">
                          <KeyRound size={12} />{' '}
                          {t('activity:acpClients.statusNeedsLogin', {
                            defaultValue: 'Needs login',
                          })}
                        </span>
                      ) : agent.installed ? (
                        <span className="ws-acp-pill muted">
                          {t('activity:acpDoctor.kpiInstalled', { defaultValue: 'Installed' })}
                        </span>
                      ) : (
                        <span className="ws-acp-pill muted">
                          {t('activity:acpClients.statusNotInstalled', {
                            defaultValue: 'Not installed',
                          })}
                        </span>
                      )}
                    </div>

                    <div className="ws-acp-meta">
                      {agent.binaryPath && (
                        <div className="ws-acp-meta-line">
                          <span>
                            {t('activity:acpClients.metaBinary', { defaultValue: 'Binary:' })}
                          </span>
                          <code>{agent.binaryPath}</code>
                        </div>
                      )}
                      {agent.launchCommand && (
                        <div className="ws-acp-meta-line">
                          <span>
                            {t('activity:acpClients.metaLaunch', { defaultValue: 'Launch:' })}
                          </span>
                          <code>{agent.launchCommand}</code>
                        </div>
                      )}
                      {agent.authSource && (
                        <div className="ws-acp-meta-line">
                          <span>
                            {t('activity:acpClients.metaAuth', { defaultValue: 'Auth:' })}
                          </span>
                          <span>{agent.authSource}</span>
                        </div>
                      )}
                    </div>

                    {agent.probe?.ok && agent.probe.capabilities.length > 0 && (
                      <div className="ws-acp-chips">
                        {agent.probe.capabilities.map((cap) => (
                          <span key={cap} className="ws-acp-chip">
                            {cap}
                          </span>
                        ))}
                      </div>
                    )}

                    {agent.probe && !agent.probe.ok && (
                      <div className="ws-acp-banner err">
                        <span>
                          {agent.probe.error ??
                            t('activity:acpClients.handshakeFailedFallback', {
                              defaultValue: 'ACP handshake failed',
                            })}
                        </span>
                      </div>
                    )}

                    {agent.status === 'needs-login' && agent.loginCommand && (
                      <div className="ws-acp-cmd">
                        <span>{agent.loginCommand}</span>
                        <button
                          type="button"
                          className="ws-acp-btn"
                          onClick={() => copyText(`login:${agent.id}`, agent.loginCommand!)}
                        >
                          {copiedKey === `login:${agent.id}` ? (
                            <Check size={12} />
                          ) : (
                            <Copy size={12} />
                          )}
                          {copiedKey === `login:${agent.id}`
                            ? t('activity:acpDoctor.copied', { defaultValue: 'Copied' })
                            : t('activity:acpClients.copyLogin', { defaultValue: 'Copy login' })}
                        </button>
                      </div>
                    )}

                    {!agent.installed && agent.install?.hint && (
                      <div className="ws-acp-cmd">
                        <span>{agent.install.hint}</span>
                        <button
                          type="button"
                          className="ws-acp-btn"
                          onClick={() => copyText(`install:${agent.id}`, agent.install!.hint)}
                        >
                          {copiedKey === `install:${agent.id}` ? (
                            <Check size={12} />
                          ) : (
                            <Copy size={12} />
                          )}
                        </button>
                      </div>
                    )}

                    {isEditing && (
                      <div className="ws-acp-section" style={{ padding: '0.75rem' }}>
                        <div className="ws-acp-field">
                          <label htmlFor={`acp-cmd-${agent.id}`}>
                            {t('activity:acpClients.labelCommand', { defaultValue: 'Command' })}
                          </label>
                          <input
                            id={`acp-cmd-${agent.id}`}
                            value={editCmd}
                            onChange={(e) => setEditCmd(e.target.value)}
                            placeholder="e.g. npx or opencode"
                          />
                        </div>
                        <div className="ws-acp-field">
                          <label htmlFor={`acp-args-${agent.id}`}>
                            {t('activity:acpClients.labelArgs', {
                              defaultValue: 'Args (space-separated)',
                            })}
                          </label>
                          <input
                            id={`acp-args-${agent.id}`}
                            value={editArgs}
                            onChange={(e) => setEditArgs(e.target.value)}
                            placeholder="e.g. acp"
                          />
                        </div>
                        <div className="ws-acp-actions">
                          <button
                            type="button"
                            className="ws-acp-btn primary"
                            disabled={savingConfig}
                            onClick={() => void saveOverride(agent.id)}
                          >
                            <Save size={13} />{' '}
                            {t('activity:acpClients.saveOverride', {
                              defaultValue: 'Save Override',
                            })}
                          </button>
                          {override && (
                            <button
                              type="button"
                              className="ws-acp-btn danger"
                              disabled={savingConfig}
                              onClick={() => void removeOverride(agent.id)}
                            >
                              <Trash2 size={13} />{' '}
                              {t('activity:acpClients.reset', { defaultValue: 'Reset' })}
                            </button>
                          )}
                          <button
                            type="button"
                            className="ws-acp-btn"
                            onClick={() => setEditingId(null)}
                          >
                            {t('activity:acpClients.cancel', { defaultValue: 'Cancel' })}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="ws-acp-actions">
                      {agent.installed ? (
                        <>
                          {agent.status === 'needs-login' && agent.loginCommand && (
                            <button
                              type="button"
                              className="ws-acp-btn primary"
                              disabled={loggingInId !== null}
                              onClick={() => void launchLogin(agent)}
                            >
                              {loggingInId === agent.id ? (
                                <LoaderCircle size={13} className="ws-acp-spin" />
                              ) : (
                                <KeyRound size={13} />
                              )}
                              {loggingInId === agent.id
                                ? t('activity:acpDoctor.opening', { defaultValue: 'Opening…' })
                                : t('activity:acpDoctor.signInTerminal', {
                                    defaultValue: 'Sign in in Terminal',
                                  })}
                            </button>
                          )}
                          <button
                            type="button"
                            className="ws-acp-btn"
                            disabled={probingId !== null}
                            onClick={() => void probeAgent(agent)}
                          >
                            {isProbing ? (
                              <LoaderCircle size={13} className="ws-acp-spin" />
                            ) : (
                              <Activity size={13} />
                            )}
                            {isProbing
                              ? t('activity:acpDoctor.probing', { defaultValue: 'Probing…' })
                              : t('activity:acpDoctor.testHandshake', {
                                  defaultValue: 'Test Handshake',
                                })}
                          </button>
                          <button
                            type="button"
                            className="ws-acp-btn"
                            onClick={() => {
                              setEditingId(isEditing ? null : agent.id);
                              setEditCmd(
                                override?.command ?? agent.launchCommand?.split(' ')[0] ?? '',
                              );
                              setEditArgs(
                                override?.args?.join(' ') ??
                                  agent.launchCommand?.split(' ').slice(1).join(' ') ??
                                  '',
                              );
                            }}
                          >
                            <Settings2 size={13} />{' '}
                            {t('activity:acpClients.config', { defaultValue: 'Config' })}
                          </button>
                        </>
                      ) : (
                        canAutoInstall && (
                          <button
                            type="button"
                            className="ws-acp-btn primary"
                            disabled={installingId !== null}
                            onClick={() => void installAgent(agent)}
                          >
                            {isInstalling ? (
                              <LoaderCircle size={13} className="ws-acp-spin" />
                            ) : (
                              <Download size={13} />
                            )}
                            {isInstalling
                              ? t('activity:acpDoctor.installing', { defaultValue: 'Installing…' })
                              : t('activity:acpDoctor.install', { defaultValue: 'Install' })}
                          </button>
                        )
                      )}
                      {agent.docs && (
                        <button
                          type="button"
                          className="ws-acp-btn"
                          onClick={() => openUrl(agent.docs, onOpenExternal)}
                        >
                          <ExternalLink size={13} />{' '}
                          {t('activity:acpClients.docs', { defaultValue: 'Docs' })}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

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
