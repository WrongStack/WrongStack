import {
  Activity,
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  LoaderCircle,
  Save,
  Search,
  Settings2,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useAppTranslation } from '../lib/i18n';
import { isModelDisabled, isProviderDisabled } from '../lib/model-filter';
import type {
  AcpClientVisibility,
  AcpConfigData,
  AcpDoctorAgentEntry,
  AcpDoctorReport,
} from './types.js';

type FilterTab = 'all' | 'ready' | 'needs-login' | 'available';

// Keep the filters alive when the external clients tab replaces the agent grid.
export function useAgentFilters() {
  const [tab, setTab] = useState<FilterTab>('all');
  const [search, setSearch] = useState('');
  return { tab, setTab, search, setSearch };
}

interface AgentListProps {
  filters: ReturnType<typeof useAgentFilters>;
  report: AcpDoctorReport | null;
  loading: boolean;
  config: AcpConfigData;
  copyText: (key: string, text: string) => void;
  copiedKey: string | null;
  savingConfig: boolean;
  loggingInId: string | null;
  probingId: string | null;
  installingId: string | null;
  editingId: string | null;
  setEditingId: (id: string | null) => void;
  editCmd: string;
  setEditCmd: (value: string) => void;
  editArgs: string;
  setEditArgs: (value: string) => void;
  saveOverride: (id: string) => Promise<void>;
  removeOverride: (id: string) => Promise<void>;
  launchLogin: (agent: AcpDoctorAgentEntry) => Promise<void>;
  probeAgent: (agent: AcpDoctorAgentEntry) => Promise<void>;
  installAgent: (agent: AcpDoctorAgentEntry) => Promise<void>;
  openUrl: (url: string) => void;
  visibility: AcpClientVisibility | undefined;
}

function ClientVisibility({
  agent,
  visibility,
}: {
  agent: AcpDoctorAgentEntry;
  visibility: AcpClientVisibility;
}) {
  const { t } = useAppTranslation();
  const { disabledModels, disabledProviders, busy, onChange } = visibility;
  const id = agent.id;
  const hidden = isModelDisabled('acp', id, disabledModels);
  if (!agent.installed && !agent.configured && !hidden) return null;
  // A bare rule also affects other providers. Only edit ACP-qualified rules here.
  if (
    isProviderDisabled('acp', disabledProviders) ||
    disabledModels.some((ref) => ref.trim().toLowerCase() === id.toLowerCase())
  )
    return (
      <span className="ws-acp-pill">
        {t('activity:acpClients.hiddenByRule', {
          defaultValue: 'Disabled in model visibility settings',
        })}
      </span>
    );
  const label = hidden
    ? t('activity:acpClients.enableClient', { defaultValue: 'Enable ACP client' })
    : t('activity:acpClients.disableClient', { defaultValue: 'Disable ACP client' });
  return (
    <button
      type="button"
      className="ws-acp-btn"
      disabled={busy}
      aria-label={label + ': ' + agent.displayName}
      onClick={() =>
        onChange(
          hidden
            ? disabledModels.filter((ref) => !isModelDisabled('acp', id, [ref]))
            : [...disabledModels, 'acp/' + id],
        )
      }
    >
      {label}
    </button>
  );
}

export function AcpAgentList({
  filters,
  report,
  loading,
  config,
  copyText,
  copiedKey,
  savingConfig,
  loggingInId,
  probingId,
  installingId,
  editingId,
  setEditingId,
  editCmd,
  setEditCmd,
  editArgs,
  setEditArgs,
  saveOverride,
  removeOverride,
  launchLogin,
  probeAgent,
  installAgent,
  openUrl,
  visibility,
}: AgentListProps) {
  const { t } = useAppTranslation();
  const { tab, setTab, search, setSearch } = filters;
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

  return (
    <>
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
                      <span>{t('activity:acpClients.metaAuth', { defaultValue: 'Auth:' })}</span>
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
                      {copiedKey === `login:${agent.id}` ? <Check size={12} /> : <Copy size={12} />}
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
                  {visibility && <ClientVisibility agent={agent} visibility={visibility} />}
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
                          setEditCmd(override?.command ?? agent.launchCommand?.split(' ')[0] ?? '');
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
                      onClick={() => openUrl(agent.docs)}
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
    </>
  );
}
