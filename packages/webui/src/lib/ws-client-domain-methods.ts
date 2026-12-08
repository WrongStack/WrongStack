import type { WSClientMessage } from '../types';
import type { ProviderCustomModelWire } from '../types/client-message';
import type { ContextEditorMessage, ContextEditorRemoval } from '../types/runtime';
import { nextGitChangesRequest } from './git-changes-request';
import type { WSSendOptions } from './ws-client-contracts';
import {
  buildClearModelsMessage,
  buildProviderUpdateMessage,
  buildUndoClearMessage,
} from './ws-client-helpers';

interface WsClientDomainHost {
  send(message: WSClientMessage, options?: WSSendOptions): boolean;
  withSession<T extends Record<string, unknown>>(
    payload: T,
    sessionId?: string | undefined,
  ): T & { sessionId?: string };
}

const domainMethods = {
  getGitInfo(this: WsClientDomainHost) {
    this.send({ type: 'git.info' });
  },

  getGitChanges(this: WsClientDomainHost) {
    this.send({ type: 'git.changes', payload: { requestId: nextGitChangesRequest() } });
  },

  getGitHistory(
    this: WsClientDomainHost,
    options?: { ref?: string | undefined; limit?: number | undefined; skip?: number | undefined },
  ) {
    this.send({ type: 'git.history', payload: options });
  },

  getGitCommitDetail(this: WsClientDomainHost, hash: string) {
    this.send({ type: 'git.commit_detail', payload: { hash } });
  },

  getGitCommitFileDiff(
    this: WsClientDomainHost,
    hash: string,
    path: string,
    previousPath?: string,
  ) {
    this.send({
      type: 'git.commit_file_diff',
      payload: { hash, path, ...(previousPath ? { previousPath } : {}) },
    });
  },

  getGitDiff(this: WsClientDomainHost, path: string) {
    this.send({ type: 'git.diff', payload: { path } });
  },

  stageGit(this: WsClientDomainHost, paths: string | string[]) {
    const p = Array.isArray(paths) ? paths : [paths];
    this.send({ type: 'git.stage', payload: { paths: p } });
  },

  unstageGit(this: WsClientDomainHost, paths: string | string[]) {
    const p = Array.isArray(paths) ? paths : [paths];
    this.send({ type: 'git.unstage', payload: { paths: p } });
  },

  discardGit(this: WsClientDomainHost, paths: string | string[]) {
    const p = Array.isArray(paths) ? paths : [paths];
    this.send({ type: 'git.discard', payload: { paths: p } });
  },

  commitGit(this: WsClientDomainHost, message: string) {
    this.send({ type: 'git.commit', payload: { message } });
  },

  /**
   * Ask for the current plan-quota readings.
   *
   * Sent once per connection. Quota is pushed as it changes, so a tab that was
   * open all along needs nothing — but one that connects mid-session has missed
   * every push, and the server will not re-fetch from the provider (that costs
   * a request against the very budget being checked). This replays what the
   * server already holds.
   */
  getProviderQuota(this: WsClientDomainHost) {
    this.send({ type: 'provider.quota.get' });
  },

  getProviderStatus(this: WsClientDomainHost) {
    this.send({ type: 'provider.status.get' });
  },

  getProviderAuditHistory(this: WsClientDomainHost, count?: number | undefined) {
    this.send({ type: 'provider.audit.get', payload: { count } });
  },

  retryProviderModel(this: WsClientDomainHost, providerId: string, model: string) {
    this.send({ type: 'provider.status.retry', payload: { providerId, model } });
  },

  clearProviderStatus(this: WsClientDomainHost, providerId: string, model: string) {
    this.send({ type: 'provider.status.clear', payload: { providerId, model } });
  },

  /**
   * Open an ADDITIONAL session (a new WebUI tab).
   *
   * Deliberately does NOT go through `withSession()`: stamping the live
   * session id made the server read it as "the session being replaced", so
   * it aborted that session's in-flight run and closed its journal writer.
   * Retiring a session alongside the new one is opt-in via `replaceSessionId`.
   *
   * session-stamping: deliberately-unstamped
   */
  newSession(
    this: WsClientDomainHost,
    payload?: { systemPromptVariant?: string; replaceSessionId?: string },
  ) {
    this.send({ type: 'session.new', payload: { ...(payload ?? {}) } });
  },

  /**
   * Ask for the identity-prompt catalogue (variants, token estimates, current).
   *
   * Stamped with the asking tab: the catalogue is shared but `current` is that
   * session's own variant, and the reply comes back stamped so it lands on the
   * right tab instead of overwriting whichever one asked last.
   */
  getSystemPrompt(this: WsClientDomainHost) {
    this.send({ type: 'system_prompt.get', payload: this.withSession({}) });
  },

  /**
   * Switch the identity-prompt size. Rides `prefs.update` because the variant is
   * an ordinary persisted preference on the server; the server answers with a
   * fresh `system_prompt.info` broadcast once the live prompt is rebuilt.
   */
  setSystemPromptVariant(
    this: WsClientDomainHost,
    variant: 'lite' | 'default' | 'pro' | 'scout' | 'quick',
  ) {
    this.send({
      type: 'prefs.update',
      payload: this.withSession({ systemPromptVariant: variant }),
    });
  },

  listProviders(this: WsClientDomainHost) {
    this.send({ type: 'providers.list' });
  },

  listProviderModels(this: WsClientDomainHost, providerId: string) {
    this.send({ type: 'provider.models', payload: { providerId } });
  },

  listSavedProviders(this: WsClientDomainHost) {
    this.send({ type: 'providers.saved' });
  },

  /**
   * Ask for fallback profile suggestions built from the saved providers'
   * catalogs. Session-stamped so `mode: 'llm'` runs on THIS tab's model.
   */
  suggestFallbacks(
    this: WsClientDomainHost,
    payload: {
      requestId: string;
      mode: 'heuristic' | 'llm';
      chainLength?: number | undefined;
      disabledModels?: string[] | undefined;
      disabledProviders?: string[] | undefined;
    },
  ) {
    this.send({ type: 'fallback.suggest', payload: this.withSession({ ...payload }) });
  },

  searchProviderModels(this: WsClientDomainHost, query: string, limit?: number) {
    this.send({
      type: 'provider.models.search',
      payload: { query, ...(limit !== undefined ? { limit } : {}) },
    });
  },

  addKey(this: WsClientDomainHost, providerId: string, label: string, apiKey: string) {
    this.send({ type: 'key.add', payload: { providerId, label, apiKey } });
  },

  updateKey(this: WsClientDomainHost, providerId: string, label: string, apiKey: string) {
    this.send({ type: 'key.update', payload: { providerId, label, apiKey } });
  },

  deleteKey(this: WsClientDomainHost, providerId: string, label: string) {
    this.send({ type: 'key.delete', payload: { providerId, label } });
  },

  setActiveKey(this: WsClientDomainHost, providerId: string, label: string) {
    this.send({ type: 'key.set_active', payload: { providerId, label } });
  },

  addProvider(
    this: WsClientDomainHost,
    id: string,
    family: string,
    baseUrl?: string | undefined,
    apiKey?: string,
    models?: string[] | undefined,
    customModels?: Record<string, ProviderCustomModelWire> | undefined,
    providerType?: string | undefined,
  ) {
    this.send({
      type: 'provider.add',
      payload: {
        id,
        ...(providerType ? { type: providerType } : {}),
        family,
        baseUrl,
        apiKey,
        ...(models ? { models } : {}),
        ...(customModels ? { customModels } : {}),
      },
    });
  },

  removeProvider(this: WsClientDomainHost, providerId: string) {
    this.send({ type: 'provider.remove', payload: { providerId } });
  },

  listOAuthProviders(this: WsClientDomainHost) {
    this.send({ type: 'auth.oauth.list' });
  },

  startOAuth(this: WsClientDomainHost, kind: string, providerId?: string, attemptId?: string) {
    return this.send({
      type: 'auth.oauth.start',
      payload: { kind, ...(providerId ? { providerId } : {}), ...(attemptId ? { attemptId } : {}) },
    });
  },

  submitOAuthCode(this: WsClientDomainHost, kind: string, input: string, attemptId?: string) {
    return this.send({
      type: 'auth.oauth.code',
      payload: { kind, input, ...(attemptId ? { attemptId } : {}) },
    });
  },

  cancelOAuth(this: WsClientDomainHost, kind: string, attemptId?: string) {
    this.send({
      type: 'auth.oauth.cancel',
      payload: { kind, ...(attemptId ? { attemptId } : {}) },
    });
  },

  hqStatus(this: WsClientDomainHost) {
    this.send({ type: 'hq.status' });
  },

  hqEnroll(this: WsClientDomainHost, hqUrl: string, token: string) {
    this.send({ type: 'hq.enroll', payload: { hqUrl, token } });
  },

  hqImport(this: WsClientDomainHost, profileIds?: string[]) {
    this.send({ type: 'hq.import', payload: profileIds ? { profileIds } : {} });
  },

  hqSync(this: WsClientDomainHost) {
    this.send({ type: 'hq.sync' });
  },

  hqUnenroll(this: WsClientDomainHost, removeKeys: boolean) {
    this.send({ type: 'hq.unenroll', payload: { removeKeys } });
  },

  probeProvider(this: WsClientDomainHost, providerId: string, timeoutMs?: number) {
    this.send({
      type: 'provider.probe',
      payload: timeoutMs !== undefined ? { providerId, timeoutMs } : { providerId },
    });
  },

  clearProviderModels(this: WsClientDomainHost, providerId: string) {
    this.send(buildClearModelsMessage(providerId));
  },

  undoProviderClear(this: WsClientDomainHost, providerId: string, previousModels: string[]) {
    this.send(buildUndoClearMessage(providerId, previousModels));
  },

  setCustomModel(
    this: WsClientDomainHost,
    providerId: string,
    modelId: string,
    customModel: ProviderCustomModelWire,
  ) {
    this.send({
      type: 'provider.custom_models.set',
      payload: { providerId, modelId, customModel },
    });
  },

  removeCustomModel(this: WsClientDomainHost, providerId: string, modelId: string) {
    this.send({
      type: 'provider.custom_models.remove',
      payload: { providerId, modelId },
    });
  },

  updateProvider(
    this: WsClientDomainHost,
    payload: {
      id: string;
      family?: string | undefined;
      baseUrl?: string | undefined;
      envVars?: string[] | undefined;
      models?: string[] | undefined;
      customModels?: Record<string, ProviderCustomModelWire> | undefined;
    },
  ) {
    this.send(buildProviderUpdateMessage(payload));
  },

  clearContext(this: WsClientDomainHost) {
    this.send({ type: 'context.clear', payload: this.withSession({}) });
  },

  compactContext(this: WsClientDomainHost, aggressive = false) {
    this.send({ type: 'context.compact', payload: this.withSession({ aggressive }) });
  },

  repairContext(this: WsClientDomainHost) {
    this.send({ type: 'context.repair', payload: this.withSession({}) });
  },

  openContextEditor(this: WsClientDomainHost) {
    this.send({ type: 'context.editor.open', payload: this.withSession({}) });
  },

  validateContextEditor(
    this: WsClientDomainHost,
    baseRevision: string,
    messages: ContextEditorMessage[],
    removals: ContextEditorRemoval[],
    allowRepair: boolean,
  ) {
    this.send({
      type: 'context.editor.validate',
      payload: this.withSession({ baseRevision, messages, removals, allowRepair }),
    });
  },

  applyContextEditor(
    this: WsClientDomainHost,
    baseRevision: string,
    messages: ContextEditorMessage[],
    removals: ContextEditorRemoval[],
    allowRepair: boolean,
  ) {
    this.send({
      type: 'context.editor.apply',
      payload: this.withSession({ baseRevision, messages, removals, allowRepair }),
    });
  },

  debugContext(this: WsClientDomainHost, options?: WSSendOptions) {
    this.send({ type: 'context.debug', payload: this.withSession({}) }, options);
  },

  listContextModes(this: WsClientDomainHost) {
    this.send({ type: 'context.modes.list', payload: this.withSession({}) });
  },

  switchContextMode(this: WsClientDomainHost, id: string) {
    this.send({ type: 'context.mode.switch', payload: this.withSession({ id }) });
  },

  createContextMode(
    this: WsClientDomainHost,
    mode: {
      id: string;
      name: string;
      description: string;
      thresholds: { warn: number; soft: number; hard: number };
      preserveK: number;
      eliseThreshold: number;
    },
  ) {
    this.send({ type: 'context.mode.create', payload: this.withSession(mode) });
  },

  updateContextMode(
    this: WsClientDomainHost,
    id: string,
    patch: {
      name?: string | undefined;
      description?: string | undefined;
      thresholds?:
        | { warn?: number | undefined; soft?: number | undefined; hard?: number | undefined }
        | undefined;
      preserveK?: number | undefined;
      eliseThreshold?: number | undefined;
    },
  ) {
    this.send({ type: 'context.mode.update', payload: this.withSession({ id, ...patch }) });
  },

  deleteContextMode(this: WsClientDomainHost, id: string) {
    this.send({ type: 'context.mode.delete', payload: this.withSession({ id }) });
  },

  switchAutonomy(this: WsClientDomainHost, mode: string) {
    // Autonomy is per-tab — a tab left on `eternal` must not drag the others.
    this.send({ type: 'autonomy.switch', payload: this.withSession({ mode }) });
  },

  updatePrefs(this: WsClientDomainHost, prefs: Record<string, unknown>) {
    // The server routes session-scoped keys (autonomy, yolo, context strategy,
    // prompt variant, reasoning) to this tab and leaves the rest process-wide.
    this.send({ type: 'prefs.update', payload: this.withSession(prefs) });
  },

  /**
   * Re-read preferences for ONE tab. Called on connect and on every tab
   * switch: the session-scoped half of the snapshot belongs to whichever
   * session asked, so an untagged `prefs.get` answers about whatever session
   * the runtime happens to be on — a different tab from the asking one as
   * often as not once four are open.
   */
  getPrefs(this: WsClientDomainHost, sessionId?: string) {
    this.send({ type: 'prefs.get', payload: this.withSession({}, sessionId) });
  },
};

export function installWsClientDomainMethods(ctor: { prototype: object }): void {
  Object.assign(ctor.prototype, domainMethods);
}

export type WsClientDomainMethods = typeof domainMethods;
