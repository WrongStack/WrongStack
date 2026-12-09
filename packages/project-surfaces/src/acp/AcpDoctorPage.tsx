import { toErrorMessage } from '@wrongstack/core/utils/error';
import {
  Activity,
  AlertTriangle,
  Bot,
  Check,
  Copy,
  Download,
  KeyRound,
  LoaderCircle,
  RefreshCw,
  Stethoscope,
  Terminal,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useAppTranslation } from '../lib/i18n';
import './acp-pages.css';
import type {
  AcpDoctorAgentEntry,
  AcpDoctorReport,
  AcpInstallResponse,
  AcpPageProps,
} from './types.js';

function buildPlainReport(report: AcpDoctorReport): string {
  const launchers = (['npx', 'npm', 'uvx', 'uv', 'bun'] as const)
    .map((k) => `${report.environment.launchers[k] ? '✓' : '✗'} ${k}`)
    .join('  ');
  const lines = [
    `WrongStack ACP Doctor (${report.checkedAt})`,
    `Launchers: ${launchers}`,
    `Registry : ${report.environment.registry.synced ? `synced (${report.environment.registry.agentCount} agents)` : 'offline'}`,
    `Summary  : ${report.summary.installed} installed (${report.summary.ready} ready, ${report.summary.needsLogin} needs login, ${report.summary.errors} errors)`,
    '',
    ...report.agents
      .filter((a) => a.installed)
      .map(
        (a) =>
          `- ${a.id}: health=${a.health}, auth=${a.authStatus}, probe=${a.probe ? (a.probe.ok ? `ok(${a.probe.ms}ms)` : `fail(${a.probe.error ?? 'err'})`) : 'not-probed'}`,
      ),
  ];
  return lines.join('\n');
}

export function AcpDoctorPage({ http, onNavigate }: AcpPageProps) {
  const { t } = useAppTranslation();
  const [report, setReport] = useState<AcpDoctorReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [probingAll, setProbingAll] = useState(false);
  const [probingId, setProbingId] = useState<string | null>(null);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [loggingInId, setLoggingInId] = useState<string | null>(null);
  const [awaitingLoginFocus, setAwaitingLoginFocus] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const runDoctor = useCallback(
    async (opts: { probe?: boolean; sync?: boolean } = {}) => {
      if (opts.probe) setProbingAll(true);
      else setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams();
        if (opts.probe) params.set('probe', '1');
        if (opts.sync) params.set('sync', '1');
        const qs = params.toString();
        const data = (await http(
          qs ? `/api/desktop/acp-doctor?${qs}` : '/api/desktop/acp-doctor',
        )) as AcpDoctorReport;
        if (!Array.isArray(data?.agents)) throw new Error('Invalid ACP doctor report');
        setReport(data);
        if (opts.probe) {
          setBanner({
            ok: data.summary.errors === 0,
            text: t('activity:acpDoctor.probeFinished', {
              probed: data.summary.probed,
              errors: data.summary.errors,
              defaultValue: `Live handshake probe finished: ${data.summary.probed} agent(s) tested, ${data.summary.errors} error(s).`,
            }),
          });
        }
      } catch (err) {
        setError(toErrorMessage(err));
      } finally {
        setLoading(false);
        setProbingAll(false);
      }
    },
    [http, t],
  );

  useEffect(() => {
    void runDoctor();
  }, [runDoctor]);

  useEffect(() => {
    if (!awaitingLoginFocus || typeof window === 'undefined') return;
    const onFocus = () => {
      setAwaitingLoginFocus(false);
      void runDoctor();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [awaitingLoginFocus, runDoctor]);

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
            t('activity:acpDoctor.loginOpened', {
              name: agent.displayName,
              defaultValue: `Opened terminal for ${agent.displayName} login. Doctor will refresh when you return.`,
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

  const probeOne = async (agent: AcpDoctorAgentEntry) => {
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
                defaultValue: `${agent.displayName}: ACP JSON-RPC handshake OK (${updated.probe.ms}ms)`,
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
          text: t('activity:acpDoctor.installedBanner', {
            name: agent.displayName,
            defaultValue: `Installed ${agent.displayName}. Re-running doctor…`,
          }),
        });
        await runDoctor();
      } else {
        setBanner({
          ok: false,
          text:
            res.error ||
            t('activity:acpDoctor.installFailed', {
              name: agent.displayName,
              defaultValue: `Install failed for ${agent.displayName}`,
            }),
        });
      }
    } catch (err) {
      setBanner({ ok: false, text: toErrorMessage(err) });
    } finally {
      setInstallingId(null);
    }
  };

  const visibleAgents = (report?.agents ?? []).filter((a) => (showAll ? true : a.installed));

  return (
    <div className="ws-acp-page">
      <div className="ws-acp-hero">
        <div className="ws-acp-hero-copy">
          <h2 className="ws-acp-hero-title">
            <Stethoscope size={20} />{' '}
            {t('activity:acpDoctor.title', { defaultValue: 'ACP Doctor' })}
          </h2>
          <p className="ws-acp-hero-desc">
            {t('activity:acpDoctor.description', {
              defaultValue:
                'End-to-end health diagnostics for ACP launchers, official registry sync, local CLI binaries, login state, session continuity (`load` / `resume` / `fork` / `steer`), and live JSON-RPC handshakes.',
            })}
          </p>
        </div>
        <div className="ws-acp-actions">
          {onNavigate && (
            <button type="button" className="ws-acp-btn" onClick={() => onNavigate('acp-clients')}>
              <Bot size={14} />{' '}
              {t('activity:acpDoctor.manageClients', { defaultValue: 'Manage ACP Clients' })}
            </button>
          )}
          <button
            type="button"
            className="ws-acp-btn"
            disabled={loading || probingAll}
            onClick={() => void runDoctor({ sync: true })}
          >
            <RefreshCw size={14} className={loading ? 'ws-acp-spin' : undefined} />{' '}
            {t('activity:acpDoctor.quickCheckSync', { defaultValue: 'Quick Check & Sync' })}
          </button>
          <button
            type="button"
            className="ws-acp-btn primary"
            disabled={loading || probingAll}
            onClick={() => void runDoctor({ probe: true, sync: true })}
          >
            {probingAll ? (
              <LoaderCircle size={14} className="ws-acp-spin" />
            ) : (
              <Activity size={14} />
            )}
            {probingAll
              ? t('activity:acpDoctor.probingAll', { defaultValue: 'Probing All…' })
              : t('activity:acpDoctor.probeAll', { defaultValue: 'Probe All Handshakes' })}
          </button>
          {report && (
            <button
              type="button"
              className="ws-acp-btn"
              onClick={() => copyText('report', buildPlainReport(report))}
            >
              {copiedKey === 'report' ? <Check size={14} /> : <Copy size={14} />}
              {copiedKey === 'report'
                ? t('activity:acpDoctor.copiedReport', { defaultValue: 'Copied Report' })
                : t('activity:acpDoctor.copyReport', { defaultValue: 'Copy Report' })}
            </button>
          )}
        </div>
      </div>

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

      {loading && !report ? (
        <p role="status">
          <LoaderCircle size={15} className="ws-acp-spin" />{' '}
          {t('activity:acpDoctor.runningDiagnostics', {
            defaultValue: 'Running ACP Doctor diagnostics…',
          })}
        </p>
      ) : (
        report && (
          <>
            {/* Environment & Registry */}
            <section
              className="ws-acp-section"
              aria-label={t('activity:acpDoctor.envSectionLabel', {
                defaultValue: 'Environment & Registry Health',
              })}
            >
              <h3>
                <Terminal size={16} />{' '}
                {t('activity:acpDoctor.envHeading', {
                  defaultValue: 'Environment & Official ACP Registry',
                })}
              </h3>
              <div className="ws-acp-chips">
                {(['npx', 'npm', 'uvx', 'uv', 'bun'] as const).map((name) => {
                  const found = report.environment.launchers[name];
                  return (
                    <span
                      key={name}
                      title={
                        found ??
                        t('activity:acpDoctor.notFoundOnPath', {
                          defaultValue: 'Not found on PATH',
                        })
                      }
                      className={`ws-acp-pill ${found ? 'ok' : 'warn'}`}
                    >
                      {found ? <Check size={12} /> : <AlertTriangle size={12} />} {name}
                    </span>
                  );
                })}
                <span
                  className={`ws-acp-pill ${
                    report.environment.registry.synced && !report.environment.registry.stale
                      ? 'ok'
                      : 'warn'
                  }`}
                >
                  {t('activity:acpDoctor.registryPrefix', { defaultValue: 'Registry:' })}{' '}
                  {report.environment.registry.synced
                    ? report.environment.registry.ageHours !== undefined
                      ? t('activity:acpDoctor.registrySyncedWithAge', {
                          count: report.environment.registry.agentCount,
                          hours: report.environment.registry.ageHours,
                          defaultValue: `${report.environment.registry.agentCount} agents (${report.environment.registry.ageHours}h ago)`,
                        })
                      : t('activity:acpDoctor.registrySynced', {
                          count: report.environment.registry.agentCount,
                          defaultValue: `${report.environment.registry.agentCount} agents`,
                        })
                    : t('activity:acpDoctor.offlineCatalog', { defaultValue: 'Offline catalog' })}
                </span>
              </div>
            </section>

            {/* Summary KPIs */}
            <div className="ws-acp-kpis">
              <div className="ws-acp-kpi">
                <span className="ws-acp-kpi-label">
                  {t('activity:acpDoctor.kpiInstalled', { defaultValue: 'Installed' })}
                </span>
                <span className="ws-acp-kpi-value">{report.summary.installed}</span>
              </div>
              <div className="ws-acp-kpi">
                <span className="ws-acp-kpi-label">
                  {t('activity:acpDoctor.kpiHealthy', { defaultValue: 'Healthy' })}
                </span>
                <span className="ws-acp-kpi-value ok">{report.summary.healthy}</span>
              </div>
              <div className="ws-acp-kpi">
                <span className="ws-acp-kpi-label">
                  {t('activity:acpDoctor.kpiWarnings', { defaultValue: 'Warnings / Login' })}
                </span>
                <span className="ws-acp-kpi-value warn">{report.summary.warnings}</span>
              </div>
              <div className="ws-acp-kpi">
                <span className="ws-acp-kpi-label">
                  {t('activity:acpDoctor.kpiErrors', { defaultValue: 'Errors' })}
                </span>
                <span className={`ws-acp-kpi-value ${report.summary.errors > 0 ? 'err' : 'ok'}`}>
                  {report.summary.errors}
                </span>
              </div>
              <div className="ws-acp-kpi">
                <span className="ws-acp-kpi-label">
                  {t('activity:acpDoctor.kpiLiveProbed', { defaultValue: 'Live Probed' })}
                </span>
                <span className="ws-acp-kpi-value">{report.summary.probed}</span>
              </div>
            </div>

            <div className="ws-acp-toolbar">
              <div className="ws-acp-tabs">
                <button
                  type="button"
                  className={`ws-acp-tab${!showAll ? ' active' : ''}`}
                  onClick={() => setShowAll(false)}
                >
                  {t('activity:acpDoctor.tabInstalled', {
                    count: report.summary.installed,
                    defaultValue: `Installed (${report.summary.installed})`,
                  })}
                </button>
                <button
                  type="button"
                  className={`ws-acp-tab${showAll ? ' active' : ''}`}
                  onClick={() => setShowAll(true)}
                >
                  {t('activity:acpDoctor.tabAllKnown', {
                    count: report.summary.total,
                    defaultValue: `All Known (${report.summary.total})`,
                  })}
                </button>
              </div>
            </div>

            {/* Per-Agent Diagnostic Cards */}
            <div className="ws-acp-grid">
              {visibleAgents.map((agent) => {
                const isProbing = probingId === agent.id;
                const isInstalling = installingId === agent.id;
                const canAutoInstall = Boolean(
                  !agent.installed && agent.install && agent.install.method !== 'manual',
                );
                return (
                  <article
                    key={agent.id}
                    className={`ws-acp-card ${
                      agent.health === 'error'
                        ? 'error'
                        : agent.health === 'healthy'
                          ? 'ready'
                          : agent.health === 'warning'
                            ? 'needs-login'
                            : ''
                    }`}
                  >
                    <div className="ws-acp-card-head">
                      <div className="ws-acp-card-title">
                        <strong>{agent.displayName}</strong>
                        <code>
                          {agent.id} · MCP: {agent.profile.mcpInjection}
                        </code>
                      </div>
                      <span
                        className={`ws-acp-pill ${
                          agent.health === 'healthy'
                            ? 'ok'
                            : agent.health === 'warning'
                              ? 'warn'
                              : agent.health === 'error'
                                ? 'err'
                                : 'muted'
                        }`}
                      >
                        {agent.health === 'healthy' && <Check size={12} />}
                        {agent.health === 'warning' && <KeyRound size={12} />}
                        {agent.health === 'error' && <AlertTriangle size={12} />}
                        {agent.health}
                      </span>
                    </div>

                    {agent.probe && (
                      <div className="ws-acp-chips">
                        <span className={`ws-acp-pill ${agent.probe.ok ? 'ok' : 'err'}`}>
                          {agent.probe.ok
                            ? t('activity:acpDoctor.handshakeOkPill', {
                                ms: agent.probe.ms,
                                defaultValue: `Handshake: OK · ${agent.probe.ms}ms`,
                              })
                            : t('activity:acpDoctor.handshakeFailedPill', {
                                defaultValue: 'Handshake: FAILED',
                              })}
                        </span>
                        {agent.probe.capabilities.map((cap) => (
                          <span key={cap} className="ws-acp-chip">
                            {cap}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="ws-acp-checks">
                      {agent.checks.map((chk) => (
                        <div key={`${agent.id}-${chk.name}`} className="ws-acp-check-row">
                          <span>
                            {chk.severity === 'ok' ? '✓' : chk.severity === 'warn' ? '◐' : '✗'}
                          </span>
                          <strong>{chk.name}:</strong>
                          <span>{chk.message}</span>
                        </div>
                      ))}
                    </div>

                    {agent.nextAction?.command && (
                      <div className="ws-acp-cmd">
                        <span>{agent.nextAction.command}</span>
                        <button
                          type="button"
                          className="ws-acp-btn"
                          onClick={() => copyText(`fix:${agent.id}`, agent.nextAction!.command!)}
                        >
                          {copiedKey === `fix:${agent.id}` ? (
                            <Check size={12} />
                          ) : (
                            <Copy size={12} />
                          )}
                          {copiedKey === `fix:${agent.id}`
                            ? t('activity:acpDoctor.copied', { defaultValue: 'Copied' })
                            : t('activity:acpDoctor.copy', { defaultValue: 'Copy' })}
                        </button>
                      </div>
                    )}

                    <div className="ws-acp-actions">
                      {agent.installed && agent.status === 'needs-login' && agent.loginCommand && (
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
                      {agent.installed && (
                        <button
                          type="button"
                          className="ws-acp-btn"
                          disabled={probingId !== null || probingAll}
                          onClick={() => void probeOne(agent)}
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
                      )}
                      {canAutoInstall && (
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
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )
      )}
    </div>
  );
}
