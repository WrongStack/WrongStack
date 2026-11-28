import type { AcpClientInventory } from '@wrongstack/contracts/types/acp-runtime';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CopyButton } from './CopyButton';
import { useDesktopText } from './desktop-i18n';
import { profileHttp } from './engine-http';
import { openExternal } from './platform';

export function InstalledAcpClients() {
  const { t } = useDesktopText();
  const [attempt, setAttempt] = useState(0);
  const [inventory, setInventory] = useState<AcpClientInventory | null>(null);
  const [error, setError] = useState(false);
  const [linkError, setLinkError] = useState(false);
  useEffect(() => {
    let active = true;
    void profileHttp()('/api/desktop/acp-clients')
      .then((result) => {
        const report = result as AcpClientInventory;
        if (!Array.isArray(report?.clients)) throw new Error('Invalid ACP client inventory');
        if (active) setInventory(report);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  const loading = inventory === null && !error;

  return (
    <section className="installed-acp-clients" aria-label={t('providerSettings.acpClients.title')}>
      <header>
        <h3>{t('providerSettings.acpClients.title')}</h3>
        <button
          type="button"
          className="button secondary small"
          disabled={loading}
          onClick={() => {
            setInventory(null);
            setError(false);
            setLinkError(false);
            setAttempt((value) => value + 1);
          }}
        >
          <RefreshCw size={14} />
          {t('providerSettings.acpClients.refresh')}
        </button>
      </header>
      {loading && <p role="status">{t('providerSettings.acpClients.scanning')}</p>}
      {error && <p role="status">{t('providerSettings.acpClients.failed')}</p>}
      {inventory && (
        <>
          {inventory.command === null && <p>{t('providerSettings.acpClients.installCli')}</p>}
          {inventory.clients.length === 0 && <p>{t('providerSettings.acpClients.empty')}</p>}
          {inventory.clients.map((client) => (
            <details key={client.id}>
              <summary>
                <strong>{client.name}</strong>
                <span>{t(`providerSettings.acpClients.status.${client.status}`)}</span>
              </summary>
              <p>{t(`providerSettings.acpClients.steps.${client.setup}`)}</p>
              {client.config && (
                <div className="installed-acp-config">
                  <pre>{client.config}</pre>
                  <CopyButton
                    text={client.config}
                    label={t('providerSettings.acpClients.copy', { client: client.name })}
                  />
                </div>
              )}
              <button
                type="button"
                className="button secondary small"
                onClick={() => {
                  setLinkError(false);
                  void openExternal(client.guide).catch(() => setLinkError(true));
                }}
              >
                {t('providerSettings.acpClients.guide')}
                <ExternalLink size={13} />
              </button>
            </details>
          ))}
          <p>{t('providerSettings.acpClients.generic')}</p>
        </>
      )}
      {linkError && <p role="alert">{t('providerSettings.acpClients.linkFailed')}</p>}
    </section>
  );
}
