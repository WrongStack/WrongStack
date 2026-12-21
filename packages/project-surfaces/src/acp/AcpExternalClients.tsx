import { Check, Copy, ExternalLink } from 'lucide-react';
import { useMemo } from 'react';
import { useAppTranslation } from '../lib/i18n';
import type { AcpExternalClientsInventory } from './types.js';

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

export function AcpExternalClients({
  externalClients,
  copiedKey,
  copyText,
  openUrl,
}: {
  externalClients: AcpExternalClientsInventory | null;
  copiedKey: string | null;
  copyText: (key: string, text: string) => void;
  openUrl: (url: string) => void;
}) {
  const { t } = useAppTranslation();
  const manualClientRecipes = useMemo(
    () => buildManualClientRecipes(externalClients?.command ?? 'wstack'),
    [externalClients?.command],
  );
  return (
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
            onClick={() => openUrl('https://agentclientprotocol.com/get-started/clients')}
          >
            <ExternalLink size={13} />{' '}
            {t('activity:acpClients.officialDirectory', {
              defaultValue: 'Official ACP Clients Directory',
            })}
          </button>
        </div>
        <div className="ws-acp-cmd">
          <span>{externalClients?.command ? `${externalClients.command} acp` : 'wstack acp'}</span>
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
                      {copiedKey === `ext:${client.id}` ? <Check size={12} /> : <Copy size={12} />}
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
                    onClick={() => openUrl(client.guide)}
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
                <button type="button" className="ws-acp-btn" onClick={() => openUrl(item.guide)}>
                  <ExternalLink size={13} />{' '}
                  {t('activity:acpClients.docs', { defaultValue: 'Docs' })}
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
