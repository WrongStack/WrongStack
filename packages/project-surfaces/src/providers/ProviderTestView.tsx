import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  CircleStop,
  FlaskConical,
  Loader2,
  Play,
  RotateCcw,
  Search,
  Settings,
  Star,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppTranslation } from '../lib/i18n';
import { isModelDisabled, isModelInFavorites, isProviderDisabled } from '../lib/model-filter';
import { cn, safeId } from '../lib/utils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { PageMotif } from '../ui/PageMotif';
import { useProviderHost } from './feed';
import {
  ProviderTestDisableDialog,
  ProviderTestProviderStep,
  ProviderTestSteps,
} from './ProviderTestSections';
import type { CatalogModel, SavedProvider, Step, TestResult } from './provider-test-model.js';
import { compactNumber, diagnosisLabel, matchesModelRef } from './provider-test-model.js';

/**
 * `heading` lets a host title the page as its navigation does; `providerNames` (id → name) lets
 * it show account names instead of provider ids.
 */
export function ProviderTestView({
  heading,
  providerNames,
}: {
  heading?: string | undefined;
  providerNames?: Readonly<Record<string, string>> | undefined;
} = {}): React.ReactElement {
  const { t } = useAppTranslation();
  const host = useProviderHost();
  const client = host.useClient();
  const { provider: activeProvider, model: activeModel } = host.useActiveModel();
  const localPrefs = host.useModelPrefs();
  const [step, setStep] = useState<Step>('provider');
  const [providers, setProviders] = useState<SavedProvider[]>([]);
  const [providerId, setProviderId] = useState('');
  const [models, setModels] = useState<CatalogModel[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [loadingModels, setLoadingModels] = useState(false);
  const [running, setRunning] = useState(false);
  const [requestId, setRequestId] = useState('');
  const requestIdRef = useRef('');
  const retryRequestIdRef = useRef('');
  const [retryingModel, setRetryingModel] = useState('');
  const [results, setResults] = useState<TestResult[]>([]);
  const [runError, setRunError] = useState('');
  const [disableTargets, setDisableTargets] = useState<TestResult[]>([]);

  useEffect(() => {
    if (!client) return;
    const offSaved = client.on('providers.saved', (message) => {
      if (message.type !== 'providers.saved') return;
      setProviders(message.payload.providers as SavedProvider[]);
    });
    const offModels = client.on('provider.models', (message) => {
      if (message.type !== 'provider.models' || message.payload.provider !== providerId) return;
      const next = message.payload.models as CatalogModel[];
      setModels(next);
      setSelected(
        new Set(
          next
            .filter(
              (model) =>
                !isProviderDisabled(providerId, localPrefs.disabledProviders) &&
                !isModelDisabled(providerId, model.id, localPrefs.disabledModels),
            )
            .map((model) => model.id),
        ),
      );
      setLoadingModels(false);
    });
    const offStarted = client.on('provider.test.started', (message) => {
      if (message.type !== 'provider.test.started') return;
      if (message.payload.requestId === requestIdRef.current) setRunning(true);
    });
    const offResult = client.on('provider.test.result', (message) => {
      if (
        message.type !== 'provider.test.result' ||
        (message.payload.requestId !== requestIdRef.current &&
          message.payload.requestId !== retryRequestIdRef.current)
      )
        return;
      setResults((current) => {
        const existing = current.findIndex((result) => result.modelId === message.payload.modelId);
        if (existing < 0) return [...current, message.payload];
        return current.map((result, index) => (index === existing ? message.payload : result));
      });
    });
    const offComplete = client.on('provider.test.complete', (message) => {
      if (message.type !== 'provider.test.complete') return;
      if (message.payload.requestId === requestIdRef.current) {
        setRunning(false);
        setRunError(message.payload.error ?? '');
      }
      if (message.payload.requestId === retryRequestIdRef.current) {
        retryRequestIdRef.current = '';
        setRetryingModel('');
      }
    });
    client.send({ type: 'providers.saved' });
    return () => {
      offSaved();
      offModels();
      offStarted();
      offResult();
      offComplete();
    };
  }, [client, localPrefs.disabledModels, providerId]);

  const visibleModels = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return models;
    return models.filter(
      (model) =>
        model.id.toLowerCase().includes(normalized) ||
        model.name.toLowerCase().includes(normalized) ||
        model.description?.toLowerCase().includes(normalized),
    );
  }, [models, query]);

  const tested = results.length;
  const passed = results.filter((result) => result.status === 'passed').length;
  const failed = results.filter((result) => result.status === 'failed').length;
  const disableCandidates = results.filter(
    (result) =>
      result.status === 'failed' &&
      !isProviderDisabled(providerId, localPrefs.disabledProviders) &&
      !isModelDisabled(providerId, result.modelId, localPrefs.disabledModels),
  );

  const openModels = () => {
    if (!providerId) return;
    setLoadingModels(true);
    setModels([]);
    setSelected(new Set());
    setStep('models');
    client?.send({
      type: 'provider.models',
      payload: { providerId, includeDisabled: true },
    });
  };

  const runTests = () => {
    if (!client || selected.size === 0) return;
    const nextRequestId = safeId();
    requestIdRef.current = nextRequestId;
    setRequestId(nextRequestId);
    setResults([]);
    setRunError('');
    setRunning(true);
    setStep('results');
    client.send({
      type: 'provider.test.run',
      payload: {
        requestId: nextRequestId,
        providerId,
        modelIds: [...selected],
        timeoutMs: 45_000,
        maxTokens: 32,
      },
    });
  };

  const cancel = () => {
    if (!requestId) return;
    client?.send({ type: 'provider.test.cancel', payload: { requestId } });
  };

  const retryModel = (modelId: string) => {
    if (!client || running || retryingModel) return;
    const nextRequestId = safeId();
    retryRequestIdRef.current = nextRequestId;
    setRetryingModel(modelId);
    client.send({
      type: 'provider.test.run',
      payload: {
        requestId: nextRequestId,
        providerId,
        modelIds: [modelId],
        timeoutMs: 45_000,
        maxTokens: 32,
      },
    });
  };

  const toggleFavorite = (modelId: string) => {
    const ref = `${providerId}/${modelId}`;
    const exists = isModelInFavorites(providerId, modelId, localPrefs.favoriteModels);
    const favoriteModels = exists
      ? localPrefs.favoriteModels.filter(
          (candidate) => !isModelInFavorites(providerId, modelId, [candidate]),
        )
      : [...localPrefs.favoriteModels, ref];
    localPrefs.update({ favoriteModels });
  };

  const enableModel = (modelId: string) => {
    const disabledModels = localPrefs.disabledModels.filter(
      (candidate) => !matchesModelRef(candidate, providerId, modelId, activeProvider),
    );
    localPrefs.update({ disabledModels });
  };

  const confirmDisable = () => {
    if (disableTargets.length === 0) return;
    const modelIds = new Set(disableTargets.map((target) => target.modelId));
    const disabledModels = [...localPrefs.disabledModels];
    for (const modelId of modelIds) {
      if (!isModelDisabled(providerId, modelId, disabledModels)) {
        disabledModels.push(`${providerId}/${modelId}`);
      }
    }
    const keep = (candidate: string) =>
      ![...modelIds].some((modelId) =>
        matchesModelRef(candidate, providerId, modelId, activeProvider),
      );
    const favoriteModels = localPrefs.favoriteModels.filter(keep);
    const fallbackModels = localPrefs.fallbackModels.filter(keep);
    const fallbackProfiles = Object.fromEntries(
      Object.entries(localPrefs.fallbackProfiles).map(([name, chain]) => [
        name,
        chain.filter(keep),
      ]),
    );
    const patch = { disabledModels, favoriteModels, fallbackModels, fallbackProfiles };
    localPrefs.update(patch);
    setSelected((current) => {
      const next = new Set(current);
      for (const modelId of modelIds) next.delete(modelId);
      return next;
    });
    setDisableTargets([]);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <header className="ws-page-header flex shrink-0 items-center gap-3 border-b border-border/70">
        <PageMotif kind="scan" />
        <span className="ws-page-icon flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <FlaskConical className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="">{heading ?? t('activity:providerTest.title')}</h1>
          <p className="truncate text-xs text-muted-foreground">
            {t('activity:providerTest.tagline')}
          </p>
        </div>
        {host.openSettings && (
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0"
            aria-label={t('activity:providerTest.settings')}
            onClick={host.openSettings}
          >
            <Settings className="h-4 w-4 sm:mr-1.5" />{' '}
            <span className="hidden sm:inline">{t('activity:providerTest.settings')}</span>
          </Button>
        )}
        {host.back && (
          <Button
            variant="ghost"
            size="icon"
            onClick={host.back}
            aria-label={t('activity:providerTest.close')}
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6">
          <ProviderTestSteps step={step} />

          {step === 'provider' && (
            <ProviderTestProviderStep
              providers={providers}
              providerNames={providerNames}
              providerId={providerId}
              setProviderId={setProviderId}
              openModels={openModels}
            />
          )}

          {step === 'models' && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold">
                    {t('activity:providerTest.chooseModels')}
                  </h2>
                  <p className="wrap-anywhere text-sm text-muted-foreground">{providerId}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="pointer-coarse:min-h-11"
                    onClick={() =>
                      setSelected(
                        new Set(
                          models
                            .filter(
                              (model) =>
                                !isModelDisabled(providerId, model.id, localPrefs.disabledModels),
                            )
                            .map((model) => model.id),
                        ),
                      )
                    }
                  >
                    {t('activity:providerTest.selectAll')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="pointer-coarse:min-h-11"
                    onClick={() => setSelected(new Set(models.map((model) => model.id)))}
                  >
                    {t('activity:providerTest.withDisabledModels')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="pointer-coarse:min-h-11"
                    onClick={() => setSelected(new Set())}
                  >
                    {t('activity:providerTest.clear')}
                  </Button>
                </div>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className="pl-9 pointer-coarse:min-h-11"
                  aria-label={t('activity:providerTest.filterModels')}
                  placeholder={t('activity:providerTest.filterModels')}
                />
              </div>
              {loadingModels ? (
                <div className="flex justify-center p-12">
                  <Loader2 className="h-6 w-6 animate-spin" />
                </div>
              ) : (
                <div className="overflow-hidden rounded-xl border">
                  {visibleModels.map((model) => (
                    <label
                      key={model.id}
                      className="flex cursor-pointer items-start gap-3 border-b p-3 last:border-b-0 hover:bg-accent/40"
                    >
                      <input
                        type="checkbox"
                        className="mt-1 h-4 w-4 shrink-0 accent-primary"
                        checked={selected.has(model.id)}
                        onChange={() =>
                          setSelected((current) => {
                            const next = new Set(current);
                            if (next.has(model.id)) next.delete(model.id);
                            else next.add(model.id);
                            return next;
                          })
                        }
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="min-w-0 wrap-anywhere font-mono text-sm">
                            {model.id}
                          </span>
                          {isModelDisabled(providerId, model.id, localPrefs.disabledModels) && (
                            <span className="rounded bg-destructive/10 px-1.5 py-0.5 text-[10px] font-medium text-destructive">
                              {t('activity:providerTest.disabled')}
                            </span>
                          )}
                        </div>
                        {model.description && (
                          <p className="mt-1 line-clamp-2 wrap-anywhere text-xs text-muted-foreground">
                            {model.description}
                          </p>
                        )}
                      </div>
                      <div className="shrink-0 text-right text-xs text-muted-foreground">
                        <div>
                          {t('activity:providerTest.ctxShort', {
                            value: compactNumber(model.contextWindow),
                          })}
                        </div>
                        <div>
                          {t('activity:providerTest.outShort', {
                            value: compactNumber(model.maxOutput),
                          })}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  variant="ghost"
                  className="pointer-coarse:min-h-11"
                  onClick={() => setStep('provider')}
                >
                  <ArrowLeft className="mr-1.5 h-4 w-4" /> {t('activity:providerTest.back')}
                </Button>
                <Button
                  className="pointer-coarse:min-h-11"
                  disabled={selected.size === 0 || loadingModels}
                  onClick={runTests}
                >
                  <Play className="mr-1.5 h-4 w-4" />{' '}
                  {t('activity:providerTest.testModels', { count: selected.size })}
                </Button>
              </div>
            </section>
          )}

          {step === 'results' && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold">
                    {t('activity:providerTest.testResults')}
                  </h2>
                  <p className="wrap-anywhere text-sm text-muted-foreground">
                    {t('activity:providerTest.resultsSummary', {
                      provider: providerId,
                      tested,
                      selected: selected.size,
                    })}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {running ? (
                    <Button
                      variant="destructive"
                      size="sm"
                      className="pointer-coarse:min-h-11"
                      onClick={cancel}
                    >
                      <CircleStop className="mr-1.5 h-4 w-4" /> {t('activity:providerTest.stop')}
                    </Button>
                  ) : (
                    <>
                      {disableCandidates.length > 1 && (
                        <Button
                          variant="destructive"
                          size="sm"
                          className="pointer-coarse:min-h-11"
                          onClick={() => setDisableTargets(disableCandidates)}
                        >
                          <Ban className="mr-1.5 h-4 w-4" />{' '}
                          {t('activity:providerTest.disableAllFailed', {
                            count: disableCandidates.length,
                          })}
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        className="pointer-coarse:min-h-11"
                        onClick={() => setStep('models')}
                      >
                        <RotateCcw className="mr-1.5 h-4 w-4" />{' '}
                        {t('activity:providerTest.testAgain')}
                      </Button>
                    </>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 sm:gap-3">
                <div className="min-w-0 rounded-xl border p-2.5 sm:p-4">
                  <div className="text-2xl font-semibold tabular-nums">{tested}</div>
                  <div className="wrap-anywhere text-xs text-muted-foreground">
                    {t('activity:providerTest.completed')}
                  </div>
                </div>
                <div className="min-w-0 rounded-xl border border-success/30 bg-success/5 p-2.5 sm:p-4">
                  <div className="text-2xl font-semibold text-success tabular-nums">{passed}</div>
                  <div className="wrap-anywhere text-xs text-muted-foreground">
                    {t('activity:providerTest.working')}
                  </div>
                </div>
                <div className="min-w-0 rounded-xl border border-destructive/30 bg-destructive/5 p-2.5 sm:p-4">
                  <div className="text-2xl font-semibold text-destructive tabular-nums">
                    {failed}
                  </div>
                  <div className="wrap-anywhere text-xs text-muted-foreground">
                    {t('activity:providerTest.failed')}
                  </div>
                </div>
              </div>
              {runError && (
                <div className="wrap-anywhere rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                  {runError}
                </div>
              )}
              <section
                aria-label={t('activity:providerTest.testResults')}
                className="overflow-x-auto rounded-xl border focus-visible:outline-ring"
                // biome-ignore lint/a11y/noNoninteractiveTabindex: the horizontally scrolling results need keyboard access.
                tabIndex={0}
              >
                <table className="w-full min-w-[900px] text-left text-sm">
                  <thead className="bg-muted/50 text-xs text-muted-foreground">
                    <tr>
                      <th className="p-3">{t('activity:providerTest.colModel')}</th>
                      <th className="p-3">{t('activity:providerTest.colStatus')}</th>
                      <th className="p-3">{t('activity:providerTest.colFamily')}</th>
                      <th className="p-3">{t('activity:providerTest.colLimits')}</th>
                      <th className="p-3">{t('activity:providerTest.colLatency')}</th>
                      <th className="p-3">{t('activity:providerTest.colUsage')}</th>
                      <th className="p-3">{t('activity:providerTest.colDetail')}</th>
                      <th className="p-3">{t('activity:providerTest.colActions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((result) => (
                      <tr key={result.modelId} className="border-t align-top">
                        <td className="p-3 font-mono text-xs">
                          <div className="max-w-60 wrap-anywhere">{result.modelId}</div>
                        </td>
                        <td className="p-3">
                          {result.status === 'passed' ? (
                            <span className="inline-flex items-center gap-1 text-success">
                              <CheckCircle2 className="h-4 w-4" />{' '}
                              {t('activity:providerTest.working')}
                            </span>
                          ) : result.status === 'cancelled' ? (
                            <span className="text-muted-foreground">
                              {t('activity:providerTest.cancelled')}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-destructive">
                              <XCircle className="h-4 w-4" /> {t('activity:providerTest.failed')}
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-xs">
                          <div>{result.family ?? '—'}</div>
                          <div className="text-muted-foreground">{result.wire ?? '—'}</div>
                        </td>
                        <td className="p-3 text-xs">
                          <div>
                            {t('activity:providerTest.ctxShort', {
                              value: compactNumber(result.maxContext),
                            })}
                          </div>
                          <div>
                            {t('activity:providerTest.outShort', {
                              value: compactNumber(result.maxOutput),
                            })}
                          </div>
                          {(result.inputCost !== undefined || result.outputCost !== undefined) && (
                            <div className="text-muted-foreground">
                              ${result.inputCost ?? '—'} / ${result.outputCost ?? '—'}
                            </div>
                          )}
                        </td>
                        <td className="p-3 tabular-nums">{result.latencyMs} ms</td>
                        <td className="p-3 text-xs tabular-nums">
                          {result.usage
                            ? t('activity:providerTest.usageSummary', {
                                input: result.usage.input,
                                output: result.usage.output,
                              })
                            : '—'}
                        </td>
                        <td className="max-w-sm p-3 text-xs">
                          <div
                            className={
                              result.status === 'failed' ? 'font-medium text-destructive' : ''
                            }
                          >
                            {result.status === 'passed'
                              ? result.stopReason
                              : diagnosisLabel(result.diagnosis, t)}
                          </div>
                          {result.error && (
                            <div className="mt-1 wrap-anywhere text-muted-foreground">
                              {result.httpStatus ? `HTTP ${result.httpStatus} · ` : ''}
                              {result.error}
                            </div>
                          )}
                        </td>
                        <td className="p-3">
                          <div className="flex flex-wrap gap-2">
                            {result.status === 'failed' && (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={running || Boolean(retryingModel)}
                                onClick={() => retryModel(result.modelId)}
                              >
                                {retryingModel === result.modelId ? (
                                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                                )}
                                {t('activity:providerTest.retry')}
                              </Button>
                            )}
                            {result.status === 'passed' ? (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => toggleFavorite(result.modelId)}
                              >
                                <Star
                                  className={cn(
                                    'mr-1.5 h-3.5 w-3.5',
                                    isModelInFavorites(
                                      providerId,
                                      result.modelId,
                                      localPrefs.favoriteModels,
                                    ) && 'fill-current text-warning',
                                  )}
                                />
                                {isModelInFavorites(
                                  providerId,
                                  result.modelId,
                                  localPrefs.favoriteModels,
                                )
                                  ? t('activity:providerTest.unfavorite')
                                  : t('activity:providerTest.favorite')}
                              </Button>
                            ) : result.status === 'failed' ? (
                              isModelDisabled(
                                providerId,
                                result.modelId,
                                localPrefs.disabledModels,
                              ) ? (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => enableModel(result.modelId)}
                                >
                                  {t('activity:providerTest.enable')}
                                </Button>
                              ) : (
                                <Button
                                  variant="destructive"
                                  size="sm"
                                  onClick={() => setDisableTargets([result])}
                                >
                                  <Ban className="mr-1.5 h-3.5 w-3.5" />{' '}
                                  {t('activity:providerTest.disable')}
                                </Button>
                              )
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {running && tested < selected.size && (
                      <tr className="border-t">
                        <td colSpan={8} className="p-4 text-center text-sm text-muted-foreground">
                          <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
                          {t('activity:providerTest.testingNext')}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </section>
            </section>
          )}
        </div>
      </div>
      <ProviderTestDisableDialog
        disableTargets={disableTargets}
        setDisableTargets={setDisableTargets}
        providerId={providerId}
        activeProvider={activeProvider}
        activeModel={activeModel}
        confirmDisable={confirmDisable}
      />
    </div>
  );
}
