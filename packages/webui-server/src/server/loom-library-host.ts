import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import type {
  LoomBundlePlanView,
  LoomBundleView,
  LoomCatalogProvider,
  LoomCatalogView,
  LoomHistoryView,
  LoomIssueView,
  LoomItemKind,
  LoomItemView,
  LoomTriggersView,
  LoomTrustView,
  LoomValidationView,
  LoomWritableTier,
} from '@wrongstack/webui-protocol';
import type { LoomHost } from './loom-host.js';

/**
 * The reads behind the Loom editor and library browser (design §2.3, §8.1):
 * item text, revisions, validation, catalogs, trust review, bundle preview and
 * triggers. Nothing here writes; writes are `wstack loom` processes
 * (`LoomHost.exec`).
 */

const CATALOG_TTL_MS = 60_000;
const MAX_REVISIONS = 50;

export type ListModels = () => Promise<LoomCatalogProvider[]>;

function triggerSummary(kind: string, config: Record<string, unknown>): string {
  const pick = (key: string) => (typeof config[key] === 'string' ? (config[key] as string) : '');
  switch (kind) {
    case 'cron':
      return [pick('expression'), pick('timezone')].filter(Boolean).join(' ');
    case 'kanban':
      return [pick('board'), pick('column') || pick('query')].filter(Boolean).join(' / ');
    case 'webhook':
      return config['github'] === true ? 'GitHub webhook' : 'webhook';
    case 'watch':
      return Array.isArray(config['paths']) ? (config['paths'] as unknown[]).join(', ') : '';
    default:
      return '';
  }
}

export class LoomLibraryService {
  private catalogCache: { at: number; view: LoomCatalogView } | null = null;

  constructor(
    private readonly host: LoomHost,
    private readonly listModels?: ListModels,
  ) {}

  async item(kind: LoomItemKind, ref: string): Promise<LoomItemView> {
    const { library, L } = await this.host.parts();
    const item = await library.read(kind, ref);
    return {
      kind,
      ref: L.formatRef(item.ref),
      tier: item.ref.tier,
      id: item.ref.id,
      text: item.text,
      hash: item.hash,
      editable: item.ref.tier !== 'bundled',
    };
  }

  async history(kind: LoomItemKind, tier: LoomWritableTier, id: string): Promise<LoomHistoryView> {
    const { library } = await this.host.parts();
    const revisions = (await library.history(kind, tier, id)).slice(-MAX_REVISIONS).reverse();
    return { kind, tier, id, revisions };
  }

  /** Validate pipeline or profile text without saving it. */
  async validate(kind: LoomItemKind, text: string): Promise<LoomValidationView> {
    const { L } = await this.host.parts();
    let raw: unknown;
    try {
      raw = L.parseDocument(text, 'editor');
    } catch (err) {
      return {
        parsed: false,
        issues: [{ severity: 'error', path: '$', message: (err as Error).message }],
      };
    }
    let issues: LoomIssueView[];
    if (kind === 'profile') {
      issues = L.normalizeProfile(raw, 'editor').issues;
    } else if (kind === 'pipeline') {
      const { pipeline, issues: shape } = L.normalizePipeline(raw);
      issues = pipeline ? [...shape, ...L.validatePipeline(pipeline)] : shape;
    } else {
      issues = [];
    }
    return { parsed: true, issues };
  }

  /**
   * What the inspector pickers offer. Tools and skills come from this
   * install's `wstack`, the program that runs a pipeline's agent steps, so the
   * list matches what those steps get. Models come from the saved providers.
   */
  async catalog(refresh = false): Promise<LoomCatalogView> {
    if (!refresh && this.catalogCache && Date.now() - this.catalogCache.at < CATALOG_TTL_MS) {
      return this.catalogCache.view;
    }
    const warnings: string[] = [];
    const [tools, skills, providers] = await Promise.all([
      this.host.execRaw(['tools', 'catalog']).then(({ code, output }) => {
        try {
          if (code !== 0 && code !== 1) throw new Error(output.split('\n').pop() ?? '');
          const parsed = JSON.parse(output.slice(output.indexOf('{'))) as {
            tools?: { name?: unknown }[];
          };
          return (parsed.tools ?? [])
            .map((t) => t.name)
            .filter((n): n is string => typeof n === 'string')
            .sort();
        } catch (err) {
          warnings.push(`tools: ${(err as Error).message || 'unreadable'}`);
          return [];
        }
      }),
      this.host.execRaw(['skills', '--json']).then(({ code, output }) => {
        try {
          if (code !== 0) throw new Error(output.split('\n').pop() ?? '');
          const parsed = JSON.parse(output.slice(output.search(/[[{]/))) as unknown;
          const list = Array.isArray(parsed)
            ? parsed
            : ((parsed as { skills?: unknown[] }).skills ?? []);
          return list
            .map((s) => (s && typeof s === 'object' ? (s as { name?: unknown }).name : s))
            .filter((n): n is string => typeof n === 'string')
            .sort();
        } catch (err) {
          warnings.push(`skills: ${(err as Error).message || 'unreadable'}`);
          return [];
        }
      }),
      (this.listModels?.() ?? Promise.resolve([])).catch((err: unknown) => {
        warnings.push(`models: ${(err as Error).message}`);
        return [] as LoomCatalogProvider[];
      }),
    ]);
    const view: LoomCatalogView = {
      tools,
      skills,
      providers,
      ...(warnings.length ? { warning: warnings.join('; ') } : {}),
    };
    if (!warnings.length) this.catalogCache = { at: Date.now(), view };
    return view;
  }

  async exportBundle(ref: string): Promise<LoomBundleView> {
    const { library, L } = await this.host.parts();
    const bundle = await L.exportBundle(library, ref);
    return { ref, json: `${JSON.stringify(bundle, null, 2)}\n`, hash: bundle.hash };
  }

  async previewBundle(json: string, tier: LoomWritableTier): Promise<LoomBundlePlanView> {
    const { library, L } = await this.host.parts();
    const bundle = L.readBundle(json);
    const plan = await L.planImport(library, bundle, tier);
    return {
      tier,
      root: bundle.root,
      hash: bundle.hash,
      items: plan.map((item) => ({
        kind: item.kind,
        id: item.id,
        state: item.same ? 'unchanged' : item.current === undefined ? 'new' : 'replaces',
        text: item.text,
        ...(item.current !== undefined ? { current: item.current } : {}),
      })),
      capabilities: L.describeBundle(library, bundle),
    };
  }

  async trustReview(ref: string): Promise<LoomTrustView> {
    const { library, trust, L } = await this.host.parts();
    const item = await library.read('pipeline', ref, 'project');
    const review = await L.reviewPipeline(library, item);
    const trusted = (
      await Promise.all(review.items.map((each) => trust.isTrusted(each).catch(() => false)))
    ).every(Boolean);
    return {
      ref: L.formatRef(item.ref),
      hash: review.hash,
      capabilities: review.capabilities,
      dynamic: review.dynamic,
      items: review.items.map((each) => ({
        kind: each.kind,
        ref: L.formatRef(each.ref),
        hash: each.hash,
      })),
      trusted,
    };
  }

  async triggers(): Promise<LoomTriggersView> {
    const { library, L } = await this.host.parts();
    const stateDir = this.host.stateDir();
    const owner = await L.readLeaseOwner(path.join(stateDir, '.scheduler.lock')).catch(() => null);
    const running = owner !== null && L.isProcessAlive(owner.pid);
    const armedStore = new L.ArmedStore(path.join(this.host.globalRootDir(), 'loom', 'armed.json'));
    const armed = await armedStore.list(this.host.projectRoot).catch(() => []);
    const runtime = await import('@wrongstack/runtime').catch(() => null);
    const pipelines: LoomTriggersView['pipelines'] = [];
    for (const listed of await library.list('pipeline')) {
      const ref = L.formatRef(listed.ref);
      let item: Awaited<ReturnType<typeof library.read>>;
      let parsed: ReturnType<typeof library.parsePipelineText>;
      try {
        item = await library.read('pipeline', ref);
        parsed = library.parsePipelineText(item.text, ref);
      } catch {
        continue;
      }
      const triggers = parsed.pipeline.triggers
        .map((trigger, index) => ({ trigger, index }))
        .filter(({ trigger }) => trigger.kind !== 'manual')
        .map(({ trigger, index }) => {
          const entry = armed.find((a) => a.ref === ref && a.trigger === index);
          const isArmed = entry !== undefined && entry.hash === item.hash;
          let next: string | undefined;
          const expression = trigger.config['expression'];
          if (isArmed && trigger.kind === 'cron' && runtime && typeof expression === 'string') {
            try {
              const timezone = trigger.config['timezone'];
              const at = runtime.nextCronTime(
                {
                  type: 'cron',
                  expression,
                  // The scheduler's default (scheduler.ts).
                  timezone: typeof timezone === 'string' ? timezone : 'UTC',
                },
                Date.now(),
              );
              if (Number.isFinite(at)) next = new Date(at).toISOString();
            } catch {
              next = undefined;
            }
          }
          return {
            index,
            kind: trigger.kind,
            summary: triggerSummary(trigger.kind, trigger.config),
            armed: isArmed,
            stale: entry !== undefined && !isArmed,
            ...(next ? { next } : {}),
          };
        });
      if (triggers.length) pipelines.push({ ref, triggers });
    }
    return { serve: { running, ...(running && owner ? { pid: owner.pid } : {}) }, pipelines };
  }

  /** A temp file for text a CLI write reads (`--file`), removed by the caller. */
  async tempFile(name: string, text: string): Promise<string> {
    const dir = path.join(this.host.driversDir(), 'edits');
    await fsp.mkdir(dir, { recursive: true });
    const file = path.join(dir, `${Date.now()}-${Math.random().toString(16).slice(2)}-${name}`);
    await fsp.writeFile(file, text, 'utf8');
    return file;
  }
}

/** Saved-provider models (provider catalog candidates) grouped for the pickers. */
export function modelsByProvider(
  candidates: readonly { provider: string; model: string }[],
): LoomCatalogProvider[] {
  const grouped = new Map<string, string[]>();
  for (const { provider, model } of candidates) {
    const list = grouped.get(provider) ?? [];
    if (!list.includes(model)) list.push(model);
    grouped.set(provider, list);
  }
  return [...grouped].map(([id, models]) => ({ id, models }));
}

/** The part of the provider service the model pickers read. */
export interface CatalogReader {
  collectFallbackCandidates(): Promise<{ provider: string; model: string }[]>;
}
