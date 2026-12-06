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
        setError(err instanceof Error ? err.message : String(err));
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
            `Opened terminal for ${agent.displayName} login. Status will refresh when you return.`,
        });
      } else {
        setBanner({
          ok: false,
          text: res.error || `Could not open login for ${agent.displayName}.`,
        });
      }
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : String(err) });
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
      if (updated && report) {
        setReport({
          ...report,
          agents: report.agents.map((item) => (item.id === updated.id ? updated : item)),
        });
        setBanner({
          ok: Boolean(updated.probe?.ok),
          text: updated.probe?.ok
            ? `${agent.displayName}: ACP handshake OK (${updated.probe.ms}ms)`
            : `${agent.displayName}: Handshake failed — ${updated.probe?.error ?? 'unknown error'}`,
        });
      }
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : String(err) });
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
            ? `${agent.displayName} installed. Sign in with: ${res.entry.loginCommand}`
            : `${agent.displayName} installed successfully.`,
        });
        await load();
      } else {
        setBanner({ ok: false, text: res.error || `Failed to install ${agent.displayName}` });
      }
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : String(err) });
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
        setBanner({ ok: false, text: res.error || 'Could not save ACP configuration.' });
        return false;
      }
      setConfig(res.acp ?? nextAcp);
      setBanner({ ok: true, text: successMessage });
      await load();
      return true;
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : String(err) });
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
    await persistConfig(nextAcp, `Saved ACP runtime configuration to profile "${profileName}".`);
  };

  const saveOverride = async (agentId: string) => {
    const cmd = editCmd.trim();
    if (!cmd) {
      setBanner({ ok: false, text: 'Command cannot be empty.' });
      return;
    }
    const args = editArgs.trim() ? editArgs.trim().split(/\s+/) : [];
    const nextAgents = {
      ...(config.agents ?? {}),
      [agentId]: { command: cmd, ...(args.length > 0 ? { args } : {}) },
    };
    const ok = await persistConfig(
      { ...config, agents: nextAgents },
      `Saved custom ACP launch command for "${agentId}".`,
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
    const ok = await persistConfig(nextConfig, `Removed custom override for "${agentId}".`);
    if (ok) setEditingId(null);
  };

  const addCustomAgent = async () => {
    const id = customId.trim().toLowerCase();
    const cmd = customCmd.trim();
    if (!id || !cmd) {
      setBanner({ ok: false, text: 'Enter both an agent ID and launch command.' });
      return;
    }
    const args = customArgs.trim() ? customArgs.trim().split(/\s+/) : [];
    const nextAgents = {
      ...(config.agents ?? {}),
      [id]: { command: cmd, ...(args.length > 0 ? { args } : {}) },
    };
    const ok = await persistConfig(
      { ...config, agents: nextAgents },
      `Added custom ACP agent "${id}".`,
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
            <Bot size={20} /> ACP Agents & Clients
          </h2>
          <p className="ws-acp-hero-desc">
            Manage external ACP coding agents (Claude Code, Codex, OpenCode, Antigravity, Pi, Kimi,
            MiniMax, Factory Droid, Command Code, …) that WrongStack drives, or connect WrongStack (
            <code>wstack acp</code>) inside external ACP clients like Zed, VS Code, JetBrains,
            Neovim, Emacs, Obsidian, and acpx.
          </p>
        </div>
        <div className="ws-acp-actions">
          {onNavigate && (
            <button type="button" className="ws-acp-btn" onClick={() => onNavigate('acp-doctor')}>
              <Stethoscope size={14} /> Open ACP Doctor
            </button>
          )}
          <button
            type="button"
            className="ws-acp-btn"
            disabled={loading}
            onClick={() => void load({ sync: true })}
          >
            <RefreshCw size={14} className={loading ? 'ws-acp-spin' : undefined} /> Sync Registry
          </button>
          <button
            type="button"
            className="ws-acp-btn primary"
            disabled={loading}
            onClick={() => void load({ probe: true })}
          >
            <Activity size={14} /> Probe All Installed
          </button>
        </div>
      </div>

      <div className="ws-acp-tabs" role="tablist" aria-label="ACP Direction">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'agents'}
          className={`ws-acp-tab${mode === 'agents' ? ' active' : ''}`}
          onClick={() => setMode('agents')}
        >
          ACP Agents ({report?.summary.installed ?? 0} installed)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'external-clients'}
          className={`ws-acp-tab${mode === 'external-clients' ? ' active' : ''}`}
          onClick={() => setMode('external-clients')}
        >
          Use WrongStack in Other Clients ({externalClients?.clients.length ?? 0} detected)
        </button>
      </div>

      {mode === 'external-clients' ? (
        <>
          <section className="ws-acp-section" aria-label="Detected ACP Clients on This Machine">
            <div className="ws-acp-card-head">
              <h3>Detected Editors & Tools on This Machine</h3>
              <button
                type="button"
                className="ws-acp-btn"
                onClick={() =>
                  openUrl('https://agentclientprotocol.com/get-started/clients', onOpenExternal)
                }
              >
                <ExternalLink size={13} /> Official ACP Clients Directory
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
                {copiedKey === 'wstack-cmd' ? 'Copied' : 'Copy command'}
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
                        <Check size={12} /> Detected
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
                          {copiedKey === `ext:${client.id}` ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    )}
                    <div className="ws-acp-actions">
                      <button
                        type="button"
                        className="ws-acp-btn"
                        onClick={() => openUrl(client.guide, onOpenExternal)}
                      >
                        <ExternalLink size={13} /> Setup Guide
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p className="ws-acp-hero-desc">
                No auto-detected ACP client editor found yet — use any ready-made config below to
                connect WrongStack (<code>wstack acp</code>) to your editor or workspace.
              </p>
            )}
          </section>

          <section className="ws-acp-section" aria-label="Setup Recipes for ACP Clients">
            <h3>Setup Snippets for Popular ACP Clients</h3>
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
                      {copiedKey === `recipe:${item.id}` ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <div className="ws-acp-actions">
                    <button
                      type="button"
                      className="ws-acp-btn"
                      onClick={() => openUrl(item.guide, onOpenExternal)}
                    >
                      <ExternalLink size={13} /> Docs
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
                <span className="ws-acp-kpi-label">Installed</span>
                <span className="ws-acp-kpi-value">{report.summary.installed}</span>
              </div>
              <div className="ws-acp-kpi">
                <span className="ws-acp-kpi-label">Logged In (Ready)</span>
                <span className="ws-acp-kpi-value ok">{report.summary.ready}</span>
              </div>
              <div className="ws-acp-kpi">
                <span className="ws-acp-kpi-label">Needs Login</span>
                <span className="ws-acp-kpi-value warn">{report.summary.needsLogin}</span>
              </div>
              <div className="ws-acp-kpi">
                <span className="ws-acp-kpi-label">Registry Catalog</span>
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
                  ['all', `All (${agents.filter((a) => a.status !== 'quarantined').length})`],
                  ['ready', `Ready (${report?.summary.ready ?? 0})`],
                  ['needs-login', `Needs Login (${report?.summary.needsLogin ?? 0})`],
                  ['available', `Installable (${report?.summary.notInstalled ?? 0})`],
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
                placeholder="Filter ACP clients…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          {loading && !report ? (
            <p role="status">
              <LoaderCircle size={15} className="ws-acp-spin" /> Scanning ACP clients and login
              status…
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
                          {agent.probe.ok ? `OK · ${agent.probe.ms}ms` : 'Probe failed'}
                        </span>
                      ) : agent.status === 'ready' ? (
                        <span className="ws-acp-pill ok">
                          <Check size={12} /> Logged in
                        </span>
                      ) : agent.status === 'needs-login' ? (
                        <span className="ws-acp-pill warn">
                          <KeyRound size={12} /> Needs login
                        </span>
                      ) : agent.installed ? (
                        <span className="ws-acp-pill muted">Installed</span>
                      ) : (
                        <span className="ws-acp-pill muted">Not installed</span>
                      )}
                    </div>

                    <div className="ws-acp-meta">
                      {agent.binaryPath && (
                        <div className="ws-acp-meta-line">
                          <span>Binary:</span>
                          <code>{agent.binaryPath}</code>
                        </div>
                      )}
                      {agent.launchCommand && (
                        <div className="ws-acp-meta-line">
                          <span>Launch:</span>
                          <code>{agent.launchCommand}</code>
                        </div>
                      )}
                      {agent.authSource && (
                        <div className="ws-acp-meta-line">
                          <span>Auth:</span>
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
                        <span>{agent.probe.error ?? 'ACP handshake failed'}</span>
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
                          {copiedKey === `login:${agent.id}` ? 'Copied' : 'Copy login'}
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
                          <label htmlFor={`acp-cmd-${agent.id}`}>Command</label>
                          <input
                            id={`acp-cmd-${agent.id}`}
                            value={editCmd}
                            onChange={(e) => setEditCmd(e.target.value)}
                            placeholder="e.g. npx or opencode"
                          />
                        </div>
                        <div className="ws-acp-field">
                          <label htmlFor={`acp-args-${agent.id}`}>Args (space-separated)</label>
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
                            <Save size={13} /> Save Override
                          </button>
                          {override && (
                            <button
                              type="button"
                              className="ws-acp-btn danger"
                              disabled={savingConfig}
                              onClick={() => void removeOverride(agent.id)}
                            >
                              <Trash2 size={13} /> Reset
                            </button>
                          )}
                          <button
                            type="button"
                            className="ws-acp-btn"
                            onClick={() => setEditingId(null)}
                          >
                            Cancel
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
                              {loggingInId === agent.id ? 'Opening…' : 'Sign in in Terminal'}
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
                            {isProbing ? 'Probing…' : 'Test Handshake'}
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
                            <Settings2 size={13} /> Config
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
                            {isInstalling ? 'Installing…' : 'Install'}
                          </button>
                        )
                      )}
                      {agent.docs && (
                        <button
                          type="button"
                          className="ws-acp-btn"
                          onClick={() => openUrl(agent.docs, onOpenExternal)}
                        >
                          <ExternalLink size={13} /> Docs
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Global ACP Configuration Section */}
          <section className="ws-acp-section" aria-label="ACP Runtime Configuration">
            <h3>
              <Settings2 size={16} /> ACP Runtime & Bridge Configuration (Profile: {profileName})
            </h3>
            <div className="ws-acp-form-grid">
              <div className="ws-acp-field">
                <label htmlFor="acp-side-model">
                  Leader Side Model (titles, summaries, refiner)
                </label>
                <input
                  id="acp-side-model"
                  value={sideModel}
                  onChange={(e) => setSideModel(e.target.value)}
                  placeholder="e.g. openai/gpt-4.1-mini (optional)"
                />
              </div>
              <div className="ws-acp-field">
                <label htmlFor="acp-index-surface">Codebase Index Surface</label>
                <select
                  id="acp-index-surface"
                  value={indexSurface}
                  onChange={(e) => setIndexSurface(e.target.value === 'cli' ? 'cli' : 'mcp')}
                >
                  <option value="mcp">MCP Server (default)</option>
                  <option value="cli">CLI (`wstack tools run codebase-*`)</option>
                </select>
              </div>
            </div>
            <div className="ws-acp-field">
              <span style={{ fontWeight: 600, opacity: 0.85 }}>WrongStack MCP Bridge Servers</span>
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
                Save ACP Config
              </button>
            </div>
          </section>

          {/* Add Custom ACP Agent */}
          <section className="ws-acp-section" aria-label="Add Custom ACP Agent">
            <h3>
              <Plus size={16} /> Register Custom ACP Agent
            </h3>
            <div className="ws-acp-form-grid">
              <div className="ws-acp-field">
                <label htmlFor="acp-custom-id">Agent ID</label>
                <input
                  id="acp-custom-id"
                  value={customId}
                  onChange={(e) => setCustomId(e.target.value)}
                  placeholder="e.g. my-agent"
                />
              </div>
              <div className="ws-acp-field">
                <label htmlFor="acp-custom-cmd">Command</label>
                <input
                  id="acp-custom-cmd"
                  value={customCmd}
                  onChange={(e) => setCustomCmd(e.target.value)}
                  placeholder="e.g. my-agent-cli"
                />
              </div>
              <div className="ws-acp-field">
                <label htmlFor="acp-custom-args">Args (space-separated)</label>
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
                <Plus size={13} /> Add Custom Agent
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
