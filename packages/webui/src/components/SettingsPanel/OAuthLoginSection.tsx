import { CheckCircle2, ExternalLink, Loader2, Plus, RefreshCw, User, XCircle } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CopyButton } from '@/components/MessageBubble/CopyButton';
import { ProviderLogo } from '@/components/ProviderLogo';
import { toast } from '@/components/Toaster';
import { i18n, useAppTranslation } from '@/i18n';
import type { WrongStackWebSocketClient } from '@/lib/ws-client';
import type { WSServerMessage } from '@/types';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

type OAuthKind = string;

type OAuthPhase =
  | 'idle'
  | 'starting'
  | 'awaiting_browser'
  | 'awaiting_code'
  | 'exchanging'
  | 'fetching_models'
  | 'success'
  | 'error';

interface OAuthState {
  phase: OAuthPhase;
  providerId?: string | undefined;
  authorizeUrl?: string | undefined;
  verificationUri?: string | undefined;
  userCode?: string | undefined;
  bound?: boolean | undefined;
  message?: string | undefined;
  callbackDraft?: string;
  callbackOpen?: boolean;
}

interface ProviderMeta {
  id: OAuthKind;
  providerId: string;
  label: string;
  description?: string | undefined;
  /** Extended guidance from the strategy registry, one entry per paragraph. */
  notes?: readonly string[] | undefined;
}

const ACTIVE_PHASES: OAuthPhase[] = [
  'starting',
  'awaiting_browser',
  'awaiting_code',
  'exchanging',
  'fetching_models',
];

/** A saved subscription provider profile as seen by the OAuth section. */
interface SavedProfileInfo {
  id: string;
  type?: string | undefined;
  family?: string | undefined;
  hasActiveKey: boolean;
}

interface OAuthLoginSectionProps {
  ws: WrongStackWebSocketClient;
  /** Existing saved provider profiles; strategy metadata determines the grouping. */
  savedProviders?: SavedProfileInfo[] | undefined;
  strategyId?: string;
  onConnected?: (providerId: string) => void;
}

/**
 * Registry-driven provider sign-in — shows existing accounts
 * and offers "Retry" (re-authenticate an existing profile) and "New account"
 * (log in with a different ChatGPT/Claude/Copilot account) actions per provider.
 */
export function OAuthLoginSection({
  ws,
  savedProviders = [],
  strategyId,
  onConnected,
}: OAuthLoginSectionProps) {
  const { t } = useAppTranslation();
  const hostname = typeof window === 'undefined' ? '' : window.location.hostname;
  const remoteAccess = hostname !== '' && !['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  const [states, setStates] = useState<Record<OAuthKind, OAuthState>>({});
  const activeKinds = useRef(
    new Map<OAuthKind, { id: string; timer: ReturnType<typeof setTimeout> }>(),
  );
  const [providers, setProviders] = useState<ProviderMeta[]>([]);
  // "New account" alias input state
  const [newAccountFor, setNewAccountFor] = useState<OAuthKind | null>(null);
  const [newAccountAlias, setNewAccountAlias] = useState('');
  // Expanded account list per kind
  const [expandedKind, setExpandedKind] = useState<OAuthKind | null>(null);

  useEffect(() => {
    const offProviders = ws.on('auth.oauth.providers', (msg: WSServerMessage) => {
      if (msg.type !== 'auth.oauth.providers') return;
      setProviders(
        msg.payload.providers.map(({ id, providerId, label, description, notes }) => ({
          id,
          providerId,
          label,
          ...(description ? { description } : {}),
          ...(notes?.length ? { notes } : {}),
        })),
      );
    });
    const off = ws.on('auth.oauth.status', (msg: WSServerMessage) => {
      if (msg.type !== 'auth.oauth.status') return;
      const p = msg.payload;
      if (strategyId && p.kind !== strategyId) return;
      const active = activeKinds.current.get(p.kind);
      if (!active || (p.attemptId !== undefined && p.attemptId !== active.id)) return;
      clearTimeout(active.timer);
      if (p.phase === 'success' || p.phase === 'error') activeKinds.current.delete(p.kind);
      setStates((prev) => ({
        ...prev,
        [p.kind]: p.phase === 'awaiting_browser' ? { ...prev[p.kind], ...p } : p,
      }));
      if (p.phase === 'success') {
        toast.success(
          p.message ?? i18n.t('settings:oauth.signedInToast', { provider: p.providerId ?? p.kind }),
        );
        setNewAccountFor((current) => (current === p.kind ? null : current));
        if (p.providerId) onConnected?.(p.providerId);
      } else if (p.phase === 'error') {
        toast.error(p.message ?? i18n.t('settings:oauth.signInFailed'));
      }
    });
    ws.listOAuthProviders();
    return () => {
      for (const [kind, { id, timer }] of activeKinds.current) {
        clearTimeout(timer);
        ws.cancelOAuth(kind, id);
      }
      activeKinds.current.clear();
      off?.();
      offProviders?.();
    };
  }, [ws, strategyId, onConnected]);

  const start = useCallback(
    (kind: OAuthKind, providerId?: string) => {
      if (activeKinds.current.has(kind)) return;
      const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
        byte.toString(16).padStart(2, '0'),
      ).join('');
      setStates((prev) => ({ ...prev, [kind]: { phase: 'starting' } }));
      const failedToStart = () => {
        if (activeKinds.current.get(kind)?.id !== id) return;
        clearTimeout(timer);
        activeKinds.current.delete(kind);
        ws.cancelOAuth(kind, id);
        setStates((prev) => ({
          ...prev,
          [kind]: { phase: 'error', message: t('settings:provider.operationTimeout') },
        }));
      };
      const timer = setTimeout(failedToStart, 30_000);
      activeKinds.current.set(kind, { id, timer });
      if (ws.startOAuth(kind, providerId, id) === false) failedToStart();
    },
    [ws, t],
  );

  /** Start a new-account sign-in with a custom alias. */
  const startNewAccount = useCallback(
    (kind: OAuthKind) => {
      const alias = newAccountAlias.trim();
      if (!alias) return;
      if (savedProviders.some((profile) => profile.id === alias)) {
        toast.error(t('settings:provider.profileExists', { alias }));
        return;
      }
      start(kind, alias);
      setNewAccountFor(null);
      setNewAccountAlias('');
    },
    [start, newAccountAlias, savedProviders, t],
  );

  const cancel = useCallback(
    (kind: OAuthKind) => {
      const active = activeKinds.current.get(kind);
      if (!active) return;
      clearTimeout(active.timer);
      activeKinds.current.delete(kind);
      ws.cancelOAuth(kind, active.id);
      setStates((prev) => ({ ...prev, [kind]: { phase: 'idle' } }));
    },
    [ws],
  );

  const submitPaste = useCallback(
    (kind: OAuthKind, draft: string) => {
      const input = draft.trim();
      const active = activeKinds.current.get(kind);
      if (!input || !active) return;
      if (ws.submitOAuthCode(kind, input, active.id) === false) {
        toast.error(t('settings:provider.operationTimeout'));
        return;
      }
      setStates((prev) => ({ ...prev, [kind]: { phase: 'exchanging' } }));
    },
    [t, ws],
  );
  const updateCallback = (
    kind: OAuthKind,
    patch: Pick<OAuthState, 'callbackDraft' | 'callbackOpen'>,
  ) => {
    setStates((prev) => {
      const current = prev[kind];
      return current?.phase === 'awaiting_browser'
        ? { ...prev, [kind]: { ...current, ...patch } }
        : prev;
    });
  };
  const visibleProviders = strategyId
    ? providers.filter((meta) => meta.id === strategyId)
    : providers;

  return (
    <div className="space-y-3">
      <div className={strategyId ? 'grid gap-2' : 'grid grid-cols-1 gap-2 lg:grid-cols-3'}>
        {visibleProviders.map((meta) => {
          const st = states[meta.id] ?? { phase: 'idle' };
          const busy = ACTIVE_PHASES.includes(st.phase);
          const needsCallbackPaste = remoteAccess || st.bound === false;
          const kindProfiles = savedProviders.filter(
            (profile) =>
              profile.type === meta.providerId ||
              profile.family === meta.providerId ||
              profile.id === meta.providerId ||
              profile.id.startsWith(`${meta.providerId}-`),
          );
          const accountCount = kindProfiles?.length ?? 0;
          const defaultAccount = kindProfiles.find((profile) => profile.id === meta.providerId);
          const expanded = expandedKind === meta.id;

          // Localized copy wins when present; the registry `notes` remain the
          // English fallback (untranslated locales, and every non-WebUI host).
          // An unresolved key echoes itself back, so treat that as "missing".
          const guidanceKey = `settings:oauth.guidance.${meta.id}`;
          const localized = t(guidanceKey, { default: '' });
          const guidance = localized && localized !== guidanceKey ? localized.split(/\n{2,}/) : [];
          const guidanceParagraphs = (guidance.length > 0 ? guidance : (meta.notes ?? [])).filter(
            Boolean,
          );

          return (
            <div key={meta.id} className="rounded-lg border border-border bg-background/70 p-3">
              <div className="flex items-center justify-between gap-3 lg:flex-col lg:items-stretch">
                <div className="flex min-w-0 items-center gap-3">
                  <ProviderLogo providerId={meta.providerId} providerType={meta.id} />
                  <div className="min-w-0">
                    <div className="font-medium">{meta.label}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {meta.description ?? `→ ${meta.providerId}`}
                    </div>
                  </div>
                </div>
                {!busy ? (
                  <Button size="sm" onClick={() => start(meta.id)} className="shrink-0 lg:w-full">
                    {t(defaultAccount ? 'settings:oauth.retryLogin' : 'settings:oauth.signIn')}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => cancel(meta.id)}
                    className="shrink-0 lg:w-full"
                  >
                    {t('common:action.cancel')}
                  </Button>
                )}
              </div>

              {/* Per-provider guidance — localized copy when translated, the
                  strategy registry's English `notes` otherwise. Wrapped, so it
                  may be several sentences. Shown above the flow detail so it is
                  read before the user starts a sign-in, not after. */}
              {['chatgpt', 'copilot'].includes(meta.id) && (
                <p className="mt-3 rounded-md border border-warning/30 bg-warning/5 p-3 text-xs leading-5 text-warning">
                  {t('settings:oauth.termsWarning')}
                </p>
              )}
              {guidanceParagraphs.length > 0 && (
                <div className="mt-3 space-y-1.5 border-t pt-3 text-xs leading-5 text-muted-foreground">
                  {guidanceParagraphs.map((note) => (
                    <p key={note}>{note}</p>
                  ))}
                </div>
              )}

              {/* Flow detail — same as before */}
              {st.phase === 'awaiting_browser' && (
                <div className="mt-3 space-y-2 border-t pt-3">
                  <div className="flex items-center gap-2 text-sm">
                    <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    <span>{t('settings:oauth.waitingBrowser')}</span>
                  </div>
                  {st.authorizeUrl && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => window.open(st.authorizeUrl, '_blank', 'noopener,noreferrer')}
                    >
                      <ExternalLink className="h-3.5 w-3.5 mr-1" />
                      {t('settings:oauth.openSignIn')}
                    </Button>
                  )}
                  <div>
                    {needsCallbackPaste ? (
                      <p className="text-xs text-muted-foreground">
                        {t('settings:oauth.pasteCallbackInstructions')}
                      </p>
                    ) : (
                      <button
                        type="button"
                        className="text-xs text-muted-foreground underline"
                        aria-expanded={st.callbackOpen === true}
                        onClick={() => updateCallback(meta.id, { callbackOpen: !st.callbackOpen })}
                      >
                        {t('settings:oauth.pasteCantReach')}
                      </button>
                    )}
                    {(needsCallbackPaste || st.callbackOpen) && (
                      <form
                        className="mt-2 flex gap-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          submitPaste(meta.id, st.callbackDraft ?? '');
                        }}
                      >
                        <Input
                          aria-label={t('settings:oauth.callbackUrl')}
                          placeholder={t('activity:oauth.httpLocalhostCallbackCode')}
                          autoComplete="off"
                          spellCheck={false}
                          value={st.callbackDraft ?? ''}
                          onChange={(e) =>
                            updateCallback(meta.id, { callbackDraft: e.target.value })
                          }
                          className="font-mono text-xs"
                        />
                        <Button type="submit" size="sm" disabled={!st.callbackDraft?.trim()}>
                          {t('settings:oauth.submit')}
                        </Button>
                      </form>
                    )}
                  </div>
                </div>
              )}

              {st.phase === 'awaiting_code' && (
                <div className="mt-3 space-y-2 border-t pt-3">
                  <p className="text-sm text-muted-foreground">{t('settings:oauth.enterCode')}</p>
                  <div className="flex flex-wrap items-center gap-3">
                    <code className="font-mono text-2xl font-bold tracking-widest">
                      {st.userCode ?? '…'}
                    </code>
                    {st.userCode && <CopyButton key={st.userCode} text={st.userCode} />}
                  </div>
                  {st.verificationUri && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        window.open(st.verificationUri, '_blank', 'noopener,noreferrer')
                      }
                    >
                      <ExternalLink className="h-3.5 w-3.5 mr-1" />
                      {t('settings:oauth.openVerification')}
                    </Button>
                  )}
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>{t('settings:oauth.waitingCode')}</span>
                  </div>
                </div>
              )}

              {(st.phase === 'starting' ||
                st.phase === 'exchanging' ||
                st.phase === 'fetching_models') && (
                <div className="mt-3 flex items-center gap-2 border-t pt-3 text-sm">
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                  <span>
                    {st.phase === 'starting'
                      ? t('common:action.loading')
                      : st.phase === 'exchanging'
                        ? t('settings:oauth.exchanging')
                        : t('settings:oauth.fetchingModels')}
                  </span>
                </div>
              )}

              {st.phase === 'success' && (
                <div className="mt-3 flex items-center gap-2 border-t pt-3 text-sm text-success">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{st.message ?? t('settings:oauth.signedIn')}</span>
                </div>
              )}

              {st.phase === 'error' && st.message && (
                <div className="mt-3 flex items-center gap-2 border-t pt-3 text-sm text-destructive">
                  <XCircle className="h-4 w-4" />
                  <span>{st.message}</span>
                </div>
              )}

              {/* Existing accounts — shown below the card when not busy */}
              {accountCount > 0 && !busy && (
                <div className="mt-3 border-t pt-3">
                  <button
                    type="button"
                    onClick={() => setExpandedKind(expanded ? null : meta.id)}
                    className="flex w-full items-center justify-between text-xs text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <User className="h-3.5 w-3.5" />
                      <span>{t('settings:oauth.accountCount', { count: accountCount })}</span>
                    </span>
                    <span className="text-[10px]">{expanded ? '▲' : '▼'}</span>
                  </button>

                  {expanded && kindProfiles && (
                    <div className="mt-2 space-y-1.5">
                      {kindProfiles.map((profile) => (
                        <div
                          key={profile.id}
                          className="flex items-center justify-between rounded-md border border-border/60 bg-muted/20 px-2.5 py-1.5"
                        >
                          <span className="min-w-0 truncate font-mono text-xs">{profile.id}</span>
                          <div className="flex shrink-0 items-center gap-1">
                            {profile.hasActiveKey ? (
                              <span className="inline-flex items-center gap-1 text-[11px] text-success">
                                <CheckCircle2 className="h-3 w-3" />
                                {t('settings:oauth.active')}
                              </span>
                            ) : (
                              <span className="text-[11px] text-muted-foreground">
                                {t('settings:oauth.inactive')}
                              </span>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => start(meta.id, profile.id)}
                              className="h-6 px-1.5 text-[11px]"
                              title={t('settings:oauth.retryLogin')}
                            >
                              <RefreshCw className="h-3 w-3 mr-0.5" />
                              {t('settings:oauth.retry')}
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {!busy && (
                <div className="mt-3 border-t pt-3">
                  {newAccountFor === meta.id ? (
                    <div className="flex gap-2">
                      <Input
                        autoFocus
                        placeholder={t('settings:oauth.aliasPlaceholder', {
                          default: `${meta.providerId}-2`,
                        })}
                        value={newAccountAlias}
                        onChange={(e) => setNewAccountAlias(e.target.value)}
                        className="text-xs font-mono"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') startNewAccount(meta.id);
                        }}
                      />
                      <Button
                        size="sm"
                        onClick={() => startNewAccount(meta.id)}
                        disabled={!newAccountAlias.trim()}
                      >
                        {t('settings:oauth.signIn')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setNewAccountFor(null);
                          setNewAccountAlias('');
                        }}
                      >
                        {t('common:action.cancel')}
                      </Button>
                    </div>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        let number = 2;
                        while (
                          savedProviders.some(({ id }) => id === `${meta.providerId}-${number}`)
                        )
                          number++;
                        setNewAccountAlias(`${meta.providerId}-${number}`);
                        setNewAccountFor(meta.id);
                      }}
                      className="w-full text-xs"
                    >
                      <Plus className="h-3.5 w-3.5 mr-1" />
                      {t('settings:oauth.newAccount')}
                    </Button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
