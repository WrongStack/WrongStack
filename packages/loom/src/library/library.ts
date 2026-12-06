import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { LoomError } from '../errors.js';
import { contentHash, readTextOrNull, writeFileAtomic } from '../fs-util.js';
import { normalizePipeline, normalizeProfile, parseDocument } from '../schema/parse.js';
import { hasErrors, type ValidateOptions, validatePipeline } from '../schema/validate.js';
import type {
  LibraryRef,
  LibraryTier,
  PipelineDef,
  ProfileDef,
  ValidationIssue,
} from '../types.js';
import { BUNDLED_LIBRARY } from './bundled.js';

export type ItemKind = 'pipeline' | 'profile' | 'prompt';

const KIND_DIR: Record<ItemKind, string> = {
  pipeline: 'pipelines',
  profile: 'profiles',
  prompt: 'prompts',
};
const KIND_EXT: Record<ItemKind, string> = {
  pipeline: '.loom.yaml',
  profile: '.profile.yaml',
  prompt: '.md',
};
const ITEM_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const TIERS: readonly LibraryTier[] = ['project', 'user', 'bundled'];

export interface LibraryRoots {
  /** `<wstackGlobalRoot>/loom` */
  userRoot: string;
  /** `<project>/.wrongstack/loom`; null outside a project. */
  projectRoot: string | null;
  /** Where revisions of each tier are kept (project revisions never go into the repo). */
  revisionsRoot: { user: string; project: string | null };
}

export interface LibraryItem {
  ref: LibraryRef;
  kind: ItemKind;
  text: string;
  /** File path for user/project items; null for bundled. */
  file: string | null;
  hash: string;
}

export interface ListedItem {
  ref: LibraryRef;
  kind: ItemKind;
  title: string | undefined;
  description: string | undefined;
  tags: string[];
  file: string | null;
}

export interface LoadedPipeline {
  item: LibraryItem;
  pipeline: PipelineDef;
  issues: ValidationIssue[];
}

export interface Revision {
  hash: string;
  savedAt: string;
  text: string;
}

export function formatRef(ref: LibraryRef): string {
  return `${ref.tier}:${ref.id}`;
}

/** `tier:id` or bare `id`. Prompt refs may be written `prompts/<id>` (and `.md`). */
export function parseRef(text: string): { tier: LibraryTier | null; id: string } {
  const trimmed = text.trim();
  const colon = trimmed.indexOf(':');
  let tier: LibraryTier | null = null;
  let id = trimmed;
  if (colon > 0) {
    const head = trimmed.slice(0, colon);
    if (head !== 'bundled' && head !== 'user' && head !== 'project') {
      throw new LoomError('not-found', `Unknown library tier '${head}' in '${text}'`);
    }
    tier = head;
    id = trimmed.slice(colon + 1);
  }
  id = id
    .replace(/^(pipelines|profiles|prompts)\//, '')
    .replace(/(\.loom\.yaml|\.profile\.yaml|\.md)$/, '');
  if (!ITEM_ID.test(id)) throw new LoomError('not-found', `Invalid library id '${id}'`);
  return { tier, id };
}

/** A prompt field that names a library prompt rather than inline text. */
function isPromptRef(value: string): boolean {
  return /^((bundled|user|project):)?prompts\/[a-z0-9][a-z0-9._-]*(\.md)?$/.test(value.trim());
}

/** Options for reads that feed a run (as opposed to listing, showing or reviewing). */
export interface ReadOptions {
  /** Apply the run guard (project-tier trust) to what this read resolves to. */
  forRun?: boolean | undefined;
}

export class LoomLibrary {
  private guard: ((item: LibraryItem) => Promise<void>) | undefined;

  constructor(private readonly roots: LibraryRoots) {}

  /** Checked on every project-tier item a run loads (see library/trust.ts). */
  setRunGuard(guard: ((item: LibraryItem) => Promise<void>) | undefined): void {
    this.guard = guard;
  }

  private tierRoot(tier: LibraryTier): string | null {
    if (tier === 'user') return this.roots.userRoot;
    if (tier === 'project') return this.roots.projectRoot;
    return null;
  }

  private filePath(kind: ItemKind, tier: LibraryTier, id: string): string | null {
    const root = this.tierRoot(tier);
    return root ? path.join(root, KIND_DIR[kind], `${id}${KIND_EXT[kind]}`) : null;
  }

  private async readTier(
    kind: ItemKind,
    tier: LibraryTier,
    id: string,
  ): Promise<LibraryItem | null> {
    if (tier === 'bundled') {
      const text = BUNDLED_LIBRARY[`${KIND_DIR[kind]}/${id}${KIND_EXT[kind]}`];
      return text === undefined
        ? null
        : { ref: { tier, id }, kind, text, file: null, hash: contentHash(text) };
    }
    const file = this.filePath(kind, tier, id);
    if (!file) return null;
    const text = await readTextOrNull(file);
    return text === null ? null : { ref: { tier, id }, kind, text, file, hash: contentHash(text) };
  }

  /**
   * Resolve a reference. A bare id searches project → user → bundled, except
   * that items referenced from the bundled or user tier never resolve into the
   * (untrusted) project tier, so a project file cannot shadow them.
   */
  async read(
    kind: ItemKind,
    refText: string,
    fromTier?: LibraryTier,
    opts: ReadOptions = {},
  ): Promise<LibraryItem> {
    const { tier, id } = parseRef(refText);
    const order = tier
      ? [tier]
      : TIERS.filter((t) => !(t === 'project' && fromTier && fromTier !== 'project'));
    for (const candidate of order) {
      const item = await this.readTier(kind, candidate, id);
      if (!item) continue;
      if (opts.forRun && item.ref.tier === 'project') await this.guard?.(item);
      return item;
    }
    throw new LoomError('not-found', `No ${kind} '${refText}' in ${order.join(', ')} libraries`);
  }

  async loadPipeline(refText: string, opts: ValidateOptions = {}): Promise<LoadedPipeline> {
    const item = await this.read('pipeline', refText);
    return { item, ...this.parsePipelineText(item.text, formatRef(item.ref), opts) };
  }

  parsePipelineText(
    text: string,
    label: string,
    opts: ValidateOptions = {},
  ): { pipeline: PipelineDef; issues: ValidationIssue[] } {
    const { pipeline, issues } = normalizePipeline(parseDocument(text, label));
    if (!pipeline) throw new LoomError('validation', `${label} is not a pipeline`, issues);
    return { pipeline, issues: [...issues, ...validatePipeline(pipeline, opts)] };
  }

  async loadProfile(
    refText: string,
    fromTier: LibraryTier,
    opts: ReadOptions = {},
  ): Promise<{ item: LibraryItem; profile: ProfileDef }> {
    const item = await this.read('profile', refText, fromTier, opts);
    const { profile, issues } = normalizeProfile(
      parseDocument(item.text, formatRef(item.ref)),
      item.ref.id,
    );
    if (!profile || hasErrors(issues)) {
      throw new LoomError('validation', `Profile ${formatRef(item.ref)} is invalid`, issues);
    }
    return { item, profile };
  }

  /** Inline text is returned as-is; `prompts/<id>` loads from the library. */
  async resolvePrompt(
    value: string,
    fromTier: LibraryTier,
    opts: ReadOptions = {},
  ): Promise<string> {
    if (!isPromptRef(value)) return value;
    return (await this.read('prompt', value, fromTier, opts)).text;
  }

  async list(kind?: ItemKind): Promise<ListedItem[]> {
    const kinds: ItemKind[] = kind ? [kind] : ['pipeline', 'profile', 'prompt'];
    const out: ListedItem[] = [];
    for (const k of kinds) {
      for (const tier of TIERS) {
        for (const id of await this.idsIn(k, tier)) {
          const item = await this.readTier(k, tier, id);
          if (item) out.push(describe(item));
        }
      }
    }
    return out;
  }

  private async idsIn(kind: ItemKind, tier: LibraryTier): Promise<string[]> {
    const ext = KIND_EXT[kind];
    if (tier === 'bundled') {
      const prefix = `${KIND_DIR[kind]}/`;
      return Object.keys(BUNDLED_LIBRARY)
        .filter((key) => key.startsWith(prefix) && key.endsWith(ext))
        .map((key) => key.slice(prefix.length, -ext.length))
        .sort();
    }
    const root = this.tierRoot(tier);
    if (!root) return [];
    const entries = await fsp.readdir(path.join(root, KIND_DIR[kind])).catch(() => [] as string[]);
    return entries
      .filter((name) => name.endsWith(ext))
      .map((name) => name.slice(0, -ext.length))
      .filter((id) => ITEM_ID.test(id))
      .sort();
  }

  /** Save to the user or project tier. Pipelines and profiles must validate without errors. */
  async save(
    kind: ItemKind,
    tier: 'user' | 'project',
    id: string,
    text: string,
  ): Promise<LibraryItem> {
    const file = this.validateForSave(kind, tier, id, text);
    await writeFileAtomic(file, text);
    const item: LibraryItem = { ref: { tier, id }, kind, text, file, hash: contentHash(text) };
    await this.appendRevision(item);
    return item;
  }

  /** Every check `save` makes, without writing; returns the file it would write. */
  validateForSave(kind: ItemKind, tier: 'user' | 'project', id: string, text: string): string {
    if (!ITEM_ID.test(id)) throw new LoomError('validation', `Invalid library id '${id}'`);
    const file = this.filePath(kind, tier, id);
    if (!file) throw new LoomError('not-found', `No ${tier} library here (not inside a project)`);
    if (kind === 'pipeline') {
      const { pipeline, issues } = this.parsePipelineText(text, `${tier}:${id}`);
      if (pipeline.id !== id)
        throw new LoomError('validation', `Pipeline id '${pipeline.id}' does not match '${id}'`);
      if (hasErrors(issues))
        throw new LoomError('validation', `Pipeline ${tier}:${id} has errors`, issues);
    }
    if (kind === 'profile') {
      const { issues } = normalizeProfile(parseDocument(text, `${tier}:${id}`), id);
      if (hasErrors(issues))
        throw new LoomError('validation', `Profile ${tier}:${id} has errors`, issues);
    }
    return file;
  }

  /**
   * Delete a user or project item. Its revisions stay, so `restore` can bring
   * it back. `expectHash` refuses when the file changed since it was shown.
   */
  async remove(
    kind: ItemKind,
    tier: 'user' | 'project',
    id: string,
    expectHash?: string,
  ): Promise<void> {
    const current = await this.readTier(kind, tier, id);
    if (!current?.file) throw new LoomError('not-found', `No ${kind} ${tier}:${id}`);
    if (expectHash && current.hash !== expectHash) {
      throw new LoomError('validation', `${tier}:${id} changed since it was shown; reload it`);
    }
    await this.appendRevision(current);
    await fsp.rm(current.file, { force: true });
  }

  /** Copy an item (typically bundled) into the user or project tier under a new id. */
  async duplicate(
    kind: ItemKind,
    fromRef: string,
    tier: 'user' | 'project',
    newId: string,
  ): Promise<LibraryItem> {
    const source = await this.read(kind, fromRef);
    let text = source.text;
    if (kind === 'pipeline') text = text.replace(/^id:\s*.*$/m, `id: ${newId}`);
    if (kind === 'profile')
      text = /^id:/m.test(text) ? text.replace(/^id:\s*.*$/m, `id: ${newId}`) : text;
    return this.save(kind, tier, newId, text);
  }

  private revisionFile(kind: ItemKind, tier: 'user' | 'project', id: string): string | null {
    const root = tier === 'user' ? this.roots.revisionsRoot.user : this.roots.revisionsRoot.project;
    return root ? path.join(root, KIND_DIR[kind], `${id}.jsonl`) : null;
  }

  private async appendRevision(item: LibraryItem): Promise<void> {
    if (item.ref.tier === 'bundled') return;
    const file = this.revisionFile(item.kind, item.ref.tier, item.ref.id);
    if (!file) return;
    const history = await this.history(item.kind, item.ref.tier, item.ref.id);
    if (history.at(-1)?.hash === item.hash) return;
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const revision: Revision = {
      hash: item.hash,
      savedAt: new Date().toISOString(),
      text: item.text,
    };
    await fsp.appendFile(file, `${JSON.stringify(revision)}\n`, 'utf8');
  }

  async history(kind: ItemKind, tier: 'user' | 'project', id: string): Promise<Revision[]> {
    const file = this.revisionFile(kind, tier, id);
    const text = file ? await readTextOrNull(file) : null;
    if (!text) return [];
    const out: Revision[] = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        out.push(JSON.parse(line) as Revision);
      } catch {
        // A torn final line from a crash mid-append is skipped.
      }
    }
    return out;
  }

  async restore(
    kind: ItemKind,
    tier: 'user' | 'project',
    id: string,
    hash: string,
  ): Promise<LibraryItem> {
    const revision = (await this.history(kind, tier, id)).find((r) => r.hash === hash);
    if (!revision) throw new LoomError('not-found', `No revision ${hash} of ${tier}:${id}`);
    return this.save(kind, tier, id, revision.text);
  }
}

function describe(item: LibraryItem): ListedItem {
  let title: string | undefined;
  let description: string | undefined;
  let tags: string[] = [];
  if (item.kind !== 'prompt') {
    try {
      const doc = parseDocument(item.text, formatRef(item.ref)) as Record<string, unknown> | null;
      if (doc && typeof doc === 'object') {
        if (typeof doc['title'] === 'string') title = doc['title'];
        if (typeof doc['description'] === 'string') description = doc['description'];
        if (Array.isArray(doc['tags']))
          tags = doc['tags'].filter((t): t is string => typeof t === 'string');
      }
    } catch {
      description = '(unparseable)';
    }
  } else {
    title = item.text
      .split('\n')
      .find((line) => line.trim())
      ?.replace(/^#+\s*/, '')
      .slice(0, 80);
  }
  return { ref: item.ref, kind: item.kind, title, description, tags, file: item.file };
}
