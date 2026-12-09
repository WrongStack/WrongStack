import { Download, FileText, ListChecks, PackagePlus, RefreshCw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppTranslation } from '@/i18n';
import { invokePortableCommand } from '@/lib/portable-command-rpc';

interface PluginUpdateItem {
  name: string;
  current: string;
  latest: string;
}

type UpdateCheck =
  | { status: 'idle' | 'checking' | 'error' }
  | { status: 'ready'; updates: PluginUpdateItem[]; manual: boolean };

/** A plugin an engine command can name: an official alias or a package name, never an option. */
const PLUGIN_SPEC = /^[@A-Za-z0-9][A-Za-z0-9@._/-]*$/;

/**
 * The plugin a field names, or undefined when it is not one. An option such as `--install`
 * would make `/plugin install` run a package manager, so a spec never starts with a dash and
 * never holds a space. The desktop's installer (`plugin-installer-model.ts`) checks the same.
 */
export function pluginSpec(input: string): string | undefined {
  const spec = input.trim();
  return PLUGIN_SPEC.test(spec) ? spec : undefined;
}

/**
 * Adds a plugin to the profile or removes one through the engine's `/plugin` command, which
 * writes the profile config (backing it up first) and applies the change to the running
 * engine. It never runs a package manager: installing by name only registers the plugin.
 * Plugin code loads when the engine starts; the command's own message says when a restart is
 * needed and is shown as it came.
 */
export function PluginInstaller() {
  const { t } = useAppTranslation();
  const [spec, setSpec] = useState('');
  const [busy, setBusy] = useState(false);
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');
  const [updateCheck, setUpdateCheck] = useState<UpdateCheck>({ status: 'idle' });
  const updateRequest = useRef<AbortController | null>(null);

  const checkUpdates = useCallback(async (manual: boolean) => {
    updateRequest.current?.abort();
    const request = new AbortController();
    updateRequest.current = request;
    if (manual) setUpdateCheck({ status: 'checking' });
    try {
      const resp = await fetch('/api/plugins/updates', {
        credentials: 'same-origin',
        signal: request.signal,
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const body = (await resp.json()) as { updates?: PluginUpdateItem[] };
      if (!Array.isArray(body.updates)) throw new Error('Missing plugin updates');
      if (!request.signal.aborted) {
        setUpdateCheck({ status: 'ready', updates: body.updates, manual });
      }
    } catch {
      if (manual && !request.signal.aborted) setUpdateCheck({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    void checkUpdates(false);
    return () => updateRequest.current?.abort();
  }, [checkUpdates]);

  const viewChangelog = async () => {
    const named = pluginSpec(spec);
    if (!named) {
      setError(t('settings:context.pluginInstaller.specInvalid'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const resp = await fetch(`/api/plugins/${encodeURIComponent(named)}/changelog`, {
        credentials: 'same-origin',
      });
      const body = (await resp.json()) as {
        plugin?: string;
        version?: string | null;
        excerpt?: string;
        error?: string;
      };
      if (!resp.ok) {
        setOutput('');
        setError(body.error ?? `HTTP ${resp.status}`);
      } else {
        const header = body.version ? `${body.plugin ?? named} (${body.version})` : named;
        setOutput(`${header}\n\n${body.excerpt ?? ''}`);
      }
    } catch (err) {
      setOutput('');
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const run = async (args: string) => {
    setBusy(true);
    setError('');
    const result = await invokePortableCommand('plugin', args, { timeoutMs: 20_000 });
    setBusy(false);
    if (result.error) {
      setOutput('');
      setError(result.error);
    } else setOutput(result.message ?? result.runText ?? '');
  };
  const act = (verb: 'install' | 'remove') => {
    const named = pluginSpec(spec);
    if (!named) {
      setError(t('settings:context.pluginInstaller.specInvalid'));
      return;
    }
    void run(`${verb} ${named}`);
  };
  const button =
    'inline-flex items-center gap-1.5 rounded-md border border-input px-3 py-2 text-sm focus-visible:outline-ring disabled:opacity-50 pointer-coarse:min-h-11';
  const checkingUpdates = updateCheck.status === 'checking';
  const updates = updateCheck.status === 'ready' ? updateCheck.updates : [];
  return (
    <section className="pt-2 border-t" aria-label={t('settings:context.pluginInstaller.title')}>
      <h3 className="text-sm font-semibold mb-3 mt-3 flex items-center gap-2">
        <PackagePlus className="h-4 w-4 text-muted-foreground" />
        {t('settings:context.pluginInstaller.title')}
      </h3>
      <p className="text-xs text-muted-foreground mb-2">
        {t('settings:context.pluginInstaller.intro')}
      </p>
      {updates.length > 0 && (
        <div className="mb-3 space-y-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="font-medium">
              {t('settings:context.pluginInstaller.updatesAvailable')}
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void run('update --all')}
              className="inline-flex items-center gap-1 rounded border border-warning/50 px-2 py-1 text-xs font-medium hover:bg-warning/20 focus-visible:outline-ring disabled:opacity-50 pointer-coarse:min-h-11"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {t('settings:context.pluginInstaller.updateAll')}
            </button>
          </div>
          <ul className="space-y-1">
            {updates.map(({ name, current, latest }) => (
              <li key={name} className="flex flex-wrap gap-x-2 gap-y-0.5 wrap-anywhere">
                <span className="min-w-0 font-medium">{name}</span>
                <span className="min-w-0 font-mono text-muted-foreground">
                  {current} → {latest}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={spec}
          placeholder={t('settings:context.pluginInstaller.placeholder')}
          aria-label={t('settings:context.pluginInstaller.placeholder')}
          onChange={(event) => setSpec(event.target.value)}
          className="min-w-[160px] flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm"
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => act('install')}
          className={`${button} bg-primary text-primary-foreground border-transparent`}
        >
          <Download className="h-4 w-4" /> {t('settings:context.pluginInstaller.install')}
        </button>
        <button type="button" disabled={busy} onClick={() => act('remove')} className={button}>
          <Trash2 className="h-4 w-4" /> {t('settings:context.pluginInstaller.remove')}
        </button>
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy} onClick={() => void run('list')} className={button}>
          <ListChecks className="h-4 w-4" /> {t('settings:context.pluginInstaller.showConfigured')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void run('official')}
          className={button}
        >
          {t('settings:context.pluginInstaller.showOfficial')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void viewChangelog()}
          className={button}
        >
          <FileText className="h-4 w-4" />
          {t('settings:context.pluginInstaller.changelog')}
        </button>
        <button
          type="button"
          disabled={busy}
          aria-disabled={checkingUpdates}
          onClick={() => {
            if (!checkingUpdates) void checkUpdates(true);
          }}
          className={`${button} aria-disabled:opacity-50`}
        >
          <RefreshCw className="h-4 w-4" />
          {t('settings:context.pluginInstaller.checkUpdates')}
        </button>
      </div>
      {checkingUpdates && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('settings:context.pluginInstaller.checkingUpdates')}
        </p>
      )}
      {updateCheck.status === 'ready' && updateCheck.manual && updates.length === 0 && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('settings:context.pluginInstaller.noUpdates')}
        </p>
      )}
      {updateCheck.status === 'error' && (
        <p role="alert" className="text-xs text-destructive">
          {t('settings:context.pluginInstaller.updateCheckFailed')}
        </p>
      )}
      {busy && (
        <p className="text-xs text-muted-foreground">
          {t('settings:context.pluginInstaller.working')}
        </p>
      )}
      {error && (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
      {output && (
        <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-md border bg-muted p-2 text-xs">
          {output}
        </pre>
      )}
    </section>
  );
}
