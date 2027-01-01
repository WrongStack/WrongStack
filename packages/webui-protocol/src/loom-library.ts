/**
 * Loom library editing in the WebUI and desktop (design §2.3, §8.1).
 *
 * Reads run in the server (item text, revisions, validation, catalogs, trust
 * review, bundle preview, triggers). Every write (save, delete, duplicate,
 * restore, import, trust, arm, serve) is a `wstack loom` process, pinned to
 * what the person saw: `base` for a save, `expect` for delete, import and
 * trust.
 *
 * Requests may carry a `token`; the answer echoes it, so a surface can match
 * answers to the request it is waiting for.
 *
 * Client → server:
 * - `loom.item.get {kind, ref}` → `loom.item`
 * - `loom.item.history {kind, tier, id}` → `loom.history`
 * - `loom.validate {text, tier?}` → `loom.validation`
 * - `loom.catalog.get` → `loom.catalog`
 * - `loom.item.save {kind, tier, id, text, base}`, `loom.item.delete {kind, tier, id, expect}`,
 *   `loom.item.duplicate {kind, from, tier, id}`, `loom.item.restore {kind, tier, id, hash}`
 *   → `loom.result`
 * - `loom.bundle.export {ref}` → `loom.bundle`
 * - `loom.bundle.preview {json, tier}` → `loom.bundle.plan`
 * - `loom.bundle.import {json, tier, expect}` → `loom.result`
 * - `loom.trust.review {ref}` → `loom.trust`; `loom.trust.approve {ref, expect}` → `loom.result`
 * - `loom.triggers.get` → `loom.triggers`; `loom.trigger.arm|disarm {ref, trigger?}`,
 *   `loom.serve.start|stop` → `loom.result`
 * - `loom.run.skip {runId, node?, value}` → `loom.run.action`
 *
 * Browser-safe: no Node imports.
 */

export const CLIENT_LOOM_LIBRARY_MESSAGE_TYPES = [
  'loom.item.get',
  'loom.item.history',
  'loom.validate',
  'loom.catalog.get',
  'loom.item.save',
  'loom.item.delete',
  'loom.item.duplicate',
  'loom.item.restore',
  'loom.bundle.export',
  'loom.bundle.preview',
  'loom.bundle.import',
  'loom.trust.review',
  'loom.trust.approve',
  'loom.triggers.get',
  'loom.trigger.arm',
  'loom.trigger.disarm',
  'loom.serve.start',
  'loom.serve.stop',
  'loom.run.skip',
] as const;

export const SERVER_LOOM_LIBRARY_MESSAGE_TYPES = [
  'loom.item',
  'loom.history',
  'loom.validation',
  'loom.catalog',
  'loom.result',
  'loom.bundle',
  'loom.bundle.plan',
  'loom.trust',
  'loom.triggers',
] as const;

export type LoomItemKind = 'pipeline' | 'profile' | 'prompt';
export type LoomWritableTier = 'user' | 'project';

export interface LoomItemView {
  token?: string | undefined;
  kind: LoomItemKind;
  /** `tier:id`. */
  ref: string;
  tier: 'bundled' | 'user' | 'project';
  id: string;
  text: string;
  hash: string;
  /** Bundled items are read-only: duplicate them first. */
  editable: boolean;
}

export interface LoomRevisionView {
  hash: string;
  savedAt: string;
  text: string;
}

export interface LoomHistoryView {
  token?: string | undefined;
  kind: LoomItemKind;
  tier: LoomWritableTier;
  id: string;
  revisions: LoomRevisionView[];
}

export interface LoomIssueView {
  severity: 'error' | 'warning';
  path: string;
  message: string;
}

export interface LoomValidationView {
  token?: string | undefined;
  issues: LoomIssueView[];
  /** False when the text is not even YAML (the issues say why). */
  parsed: boolean;
}

export interface LoomCatalogProvider {
  id: string;
  models: string[];
}

export interface LoomCatalogView {
  token?: string | undefined;
  /** Tools a pipeline's agent steps get from this install's `wstack`. */
  tools: string[];
  skills: string[];
  providers: LoomCatalogProvider[];
  /** Set when part of the catalog could not be read (the rest is still served). */
  warning?: string | undefined;
}

export type LoomLibraryAction =
  | 'save'
  | 'delete'
  | 'duplicate'
  | 'restore'
  | 'import'
  | 'trust'
  | 'arm'
  | 'disarm'
  | 'serve.start'
  | 'serve.stop';

export interface LoomResultView {
  token?: string | undefined;
  action: LoomLibraryAction;
  ok: boolean;
  message: string;
  /** The item written, for save, duplicate and restore. */
  ref?: string | undefined;
  hash?: string | undefined;
}

export interface LoomBundleView {
  token?: string | undefined;
  ref: string;
  /** The bundle file's text. */
  json: string;
  hash: string;
}

export interface LoomBundlePlanItem {
  kind: LoomItemKind;
  id: string;
  state: 'new' | 'replaces' | 'unchanged';
  text: string;
  current?: string | undefined;
}

export interface LoomBundlePlanView {
  token?: string | undefined;
  tier: LoomWritableTier;
  root: string;
  hash: string;
  items: LoomBundlePlanItem[];
  capabilities: string[];
}

export interface LoomTrustView {
  token?: string | undefined;
  ref: string;
  /** Pin `loom.trust.approve` to this. */
  hash: string;
  capabilities: string[];
  dynamic: string[];
  items: { kind: LoomItemKind; ref: string; hash: string }[];
  trusted: boolean;
}

export interface LoomTriggerView {
  index: number;
  kind: string;
  /** One line: the cron expression, the board and column, the watched paths... */
  summary: string;
  armed: boolean;
  /** Armed for an earlier version of the pipeline: it fires only once armed again. */
  stale: boolean;
  /** Next fire time of an armed cron trigger. */
  next?: string | undefined;
}

export interface LoomTriggersView {
  token?: string | undefined;
  serve: { running: boolean; pid?: number | undefined; since?: string | undefined };
  pipelines: { ref: string; triggers: LoomTriggerView[] }[];
}

// ---------------------------------------------------------------------------
// Parsing

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function kindOf(value: unknown): LoomItemKind | undefined {
  return value === 'pipeline' || value === 'profile' || value === 'prompt' ? value : undefined;
}

function writableTier(value: unknown): LoomWritableTier | undefined {
  return value === 'user' || value === 'project' ? value : undefined;
}

export function parseLoomItem(payload: unknown): LoomItemView | null {
  if (!isRecord(payload)) return null;
  const kind = kindOf(payload['kind']);
  const tier = payload['tier'];
  const ref = str(payload['ref']);
  const id = str(payload['id']);
  const text = str(payload['text']);
  if (!kind || !ref || !id || text === undefined) return null;
  if (tier !== 'bundled' && tier !== 'user' && tier !== 'project') return null;
  return {
    token: str(payload['token']),
    kind,
    ref,
    tier,
    id,
    text,
    hash: str(payload['hash']) ?? '',
    editable: payload['editable'] === true,
  };
}

export function parseLoomHistory(payload: unknown): LoomHistoryView | null {
  if (!isRecord(payload)) return null;
  const kind = kindOf(payload['kind']);
  const tier = writableTier(payload['tier']);
  const id = str(payload['id']);
  if (!kind || !tier || !id) return null;
  const revisions: LoomRevisionView[] = [];
  for (const raw of Array.isArray(payload['revisions']) ? payload['revisions'] : []) {
    if (isRecord(raw) && str(raw['hash']) && typeof raw['text'] === 'string') {
      revisions.push({
        hash: raw['hash'] as string,
        savedAt: str(raw['savedAt']) ?? '',
        text: raw['text'],
      });
    }
  }
  return { token: str(payload['token']), kind, tier, id, revisions };
}

export function parseLoomValidation(payload: unknown): LoomValidationView | null {
  if (!isRecord(payload)) return null;
  const issues: LoomIssueView[] = [];
  for (const raw of Array.isArray(payload['issues']) ? payload['issues'] : []) {
    if (!isRecord(raw) || typeof raw['message'] !== 'string') continue;
    issues.push({
      severity: raw['severity'] === 'warning' ? 'warning' : 'error',
      path: str(raw['path']) ?? '',
      message: raw['message'],
    });
  }
  return { token: str(payload['token']), issues, parsed: payload['parsed'] !== false };
}

export function parseLoomCatalog(payload: unknown): LoomCatalogView | null {
  if (!isRecord(payload)) return null;
  const providers: LoomCatalogProvider[] = [];
  for (const raw of Array.isArray(payload['providers']) ? payload['providers'] : []) {
    if (isRecord(raw) && str(raw['id'])) {
      providers.push({ id: raw['id'] as string, models: strings(raw['models']) });
    }
  }
  return {
    token: str(payload['token']),
    tools: strings(payload['tools']),
    skills: strings(payload['skills']),
    providers,
    warning: str(payload['warning']),
  };
}

const LIBRARY_ACTIONS: ReadonlySet<string> = new Set([
  'save',
  'delete',
  'duplicate',
  'restore',
  'import',
  'trust',
  'arm',
  'disarm',
  'serve.start',
  'serve.stop',
]);

export function parseLoomResult(payload: unknown): LoomResultView | null {
  if (!isRecord(payload)) return null;
  const action = str(payload['action']);
  if (!action || !LIBRARY_ACTIONS.has(action)) return null;
  return {
    token: str(payload['token']),
    action: action as LoomLibraryAction,
    ok: payload['ok'] === true,
    message: str(payload['message']) ?? '',
    ref: str(payload['ref']),
    hash: str(payload['hash']),
  };
}

export function parseLoomBundle(payload: unknown): LoomBundleView | null {
  if (!isRecord(payload)) return null;
  const ref = str(payload['ref']);
  const json = str(payload['json']);
  if (!ref || json === undefined) return null;
  return { token: str(payload['token']), ref, json, hash: str(payload['hash']) ?? '' };
}

export function parseLoomBundlePlan(payload: unknown): LoomBundlePlanView | null {
  if (!isRecord(payload)) return null;
  const tier = writableTier(payload['tier']);
  const root = str(payload['root']);
  if (!tier || !root) return null;
  const items: LoomBundlePlanItem[] = [];
  for (const raw of Array.isArray(payload['items']) ? payload['items'] : []) {
    if (!isRecord(raw)) continue;
    const kind = kindOf(raw['kind']);
    const state = raw['state'];
    if (!kind || !str(raw['id']) || typeof raw['text'] !== 'string') continue;
    if (state !== 'new' && state !== 'replaces' && state !== 'unchanged') continue;
    items.push({
      kind,
      id: raw['id'] as string,
      state,
      text: raw['text'],
      current: str(raw['current']),
    });
  }
  return {
    token: str(payload['token']),
    tier,
    root,
    hash: str(payload['hash']) ?? '',
    items,
    capabilities: strings(payload['capabilities']),
  };
}

export function parseLoomTrust(payload: unknown): LoomTrustView | null {
  if (!isRecord(payload)) return null;
  const ref = str(payload['ref']);
  const hash = str(payload['hash']);
  if (!ref || !hash) return null;
  const items: LoomTrustView['items'] = [];
  for (const raw of Array.isArray(payload['items']) ? payload['items'] : []) {
    const kind = isRecord(raw) ? kindOf(raw['kind']) : undefined;
    if (isRecord(raw) && kind && str(raw['ref'])) {
      items.push({ kind, ref: raw['ref'] as string, hash: str(raw['hash']) ?? '' });
    }
  }
  return {
    token: str(payload['token']),
    ref,
    hash,
    capabilities: strings(payload['capabilities']),
    dynamic: strings(payload['dynamic']),
    items,
    trusted: payload['trusted'] === true,
  };
}

export function parseLoomTriggers(payload: unknown): LoomTriggersView | null {
  if (!isRecord(payload)) return null;
  const serveRaw = isRecord(payload['serve']) ? payload['serve'] : {};
  const pipelines: LoomTriggersView['pipelines'] = [];
  for (const raw of Array.isArray(payload['pipelines']) ? payload['pipelines'] : []) {
    if (!isRecord(raw) || !str(raw['ref'])) continue;
    const triggers: LoomTriggerView[] = [];
    for (const t of Array.isArray(raw['triggers']) ? raw['triggers'] : []) {
      if (
        !isRecord(t) ||
        typeof t['index'] !== 'number' ||
        !Number.isSafeInteger(t['index']) ||
        t['index'] < 0 ||
        !str(t['kind'])
      )
        continue;
      triggers.push({
        index: t['index'],
        kind: t['kind'] as string,
        summary: str(t['summary']) ?? '',
        armed: t['armed'] === true,
        stale: t['stale'] === true,
        next: str(t['next']),
      });
    }
    pipelines.push({ ref: raw['ref'] as string, triggers });
  }
  return {
    token: str(payload['token']),
    serve: {
      running: serveRaw['running'] === true,
      pid:
        typeof serveRaw['pid'] === 'number' &&
        Number.isSafeInteger(serveRaw['pid']) &&
        serveRaw['pid'] > 0
          ? serveRaw['pid']
          : undefined,
      since: str(serveRaw['since']),
    },
    pipelines,
  };
}
