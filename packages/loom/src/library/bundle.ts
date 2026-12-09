import { LoomError } from '../errors.js';
import { hasTemplate } from '../expr/template.js';
import { contentHash, stableStringify } from '../fs-util.js';
import { normalizeProfile, parseDocument } from '../schema/parse.js';
import type { NodeDef } from '../types.js';
import {
  formatRef,
  type ItemKind,
  type LibraryItem,
  type LoomLibrary,
  parseRef,
} from './library.js';

/**
 * A pipeline with every user or project item it uses, in one JSON file
 * (design §2.3). Bundled items are left out: every install has them.
 */
export interface LoomBundle {
  loom: 1;
  kind: 'bundle';
  /** The pipeline the bundle is for. */
  root: string;
  items: BundleItem[];
  /** Hash of the items; an import can be pinned to it. */
  hash: string;
}

export interface BundleItem {
  kind: ItemKind;
  id: string;
  text: string;
}

export interface ImportPlanItem extends BundleItem {
  /** The text it would replace, when an item with this id exists in the target tier. */
  current?: string | undefined;
  /** Identical to what is there already. */
  same: boolean;
}

function literal(value: unknown): string | null {
  return typeof value === 'string' && value.trim() && !hasTemplate(value) ? value.trim() : null;
}

function bundleHash(items: BundleItem[]): string {
  return contentHash(stableStringify(items));
}

/** Collect a pipeline and the user/project items it references, children included. */
export async function exportBundle(library: LoomLibrary, refText: string): Promise<LoomBundle> {
  const root = await library.read('pipeline', refText);
  if (root.ref.tier === 'bundled') {
    throw new LoomError(
      'validation',
      `${formatRef(root.ref)} is bundled; duplicate it to your library to export it`,
    );
  }
  const found = new Map<string, LibraryItem>();
  const add = (item: LibraryItem): boolean => {
    if (item.ref.tier === 'bundled') return false;
    const key = `${item.kind}:${item.ref.id}`;
    if (found.has(key)) return false;
    found.set(key, item);
    return true;
  };
  const tryRead = async (kind: ItemKind, ref: string, from: LibraryItem) => {
    try {
      return await library.read(kind, ref, from.ref.tier);
    } catch {
      return null;
    }
  };
  const visitPrompt = async (value: unknown, from: LibraryItem) => {
    const ref = literal(value);
    if (!ref?.includes('prompts/')) return;
    const prompt = await tryRead('prompt', ref, from);
    if (prompt) add(prompt);
  };
  const visitProfile = async (value: unknown, from: LibraryItem) => {
    const ref = literal(value);
    if (!ref) return;
    const profile = await tryRead('profile', ref, from);
    if (!profile || !add(profile)) return;
    const { profile: def } = await library.loadProfile(formatRef(profile.ref), profile.ref.tier);
    await visitPrompt(def.system, profile);
  };
  const visitNode = async (node: NodeDef, from: LibraryItem) => {
    if (node.type === 'agent' || node.type === 'llm') {
      await visitProfile(node.profile, from);
      await visitPrompt(node.prompt, from);
      if (node.type === 'llm') await visitPrompt(node.system, from);
    } else if (node.type === 'pipeline' || node.type === 'map') {
      const ref = literal(node.type === 'pipeline' ? node.ref : node.pipeline);
      const child = ref ? await tryRead('pipeline', ref, from) : null;
      if (child) await visitPipeline(child);
    }
  };
  const visitPipeline = async (item: LibraryItem) => {
    if (!add(item)) return;
    const { pipeline } = library.parsePipelineText(item.text, formatRef(item.ref));
    for (const def of Object.values(pipeline.inputs)) {
      if (def.type === 'profile') await visitProfile(def.default, item);
    }
    for (const node of Object.values(pipeline.nodes)) await visitNode(node, item);
  };
  await visitPipeline(root);

  const items = [...found.values()].map((item) => ({
    kind: item.kind,
    id: item.ref.id,
    text: item.text,
  }));
  return { loom: 1, kind: 'bundle', root: root.ref.id, items, hash: bundleHash(items) };
}

/** Parse and check a bundle file. */
export function readBundle(text: string): LoomBundle {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new LoomError('parse', `Not a Loom bundle: ${(err as Error).message}`);
  }
  const bundle = raw as Partial<LoomBundle>;
  if (
    bundle?.loom !== 1 ||
    bundle.kind !== 'bundle' ||
    typeof bundle.root !== 'string' ||
    !Array.isArray(bundle.items)
  ) {
    throw new LoomError('parse', 'Not a Loom bundle (loom: 1, kind: bundle, root, items)');
  }
  const items: BundleItem[] = [];
  for (const item of bundle.items as unknown[]) {
    const it = item as Partial<BundleItem>;
    if (
      !it ||
      (it.kind !== 'pipeline' && it.kind !== 'profile' && it.kind !== 'prompt') ||
      typeof it.id !== 'string' ||
      typeof it.text !== 'string'
    ) {
      throw new LoomError('parse', 'A bundle item needs kind, id and text');
    }
    items.push({ kind: it.kind, id: it.id, text: it.text });
  }
  if (!items.some((i) => i.kind === 'pipeline' && i.id === bundle.root)) {
    throw new LoomError('parse', `The bundle does not hold its pipeline '${bundle.root}'`);
  }
  const hash = bundleHash(items);
  if (typeof bundle.hash === 'string' && bundle.hash !== hash) {
    throw new LoomError(
      'validation',
      'The bundle was changed after it was exported (hash differs)',
    );
  }
  return { loom: 1, kind: 'bundle', root: bundle.root, items, hash };
}

/** Point `user:`/`project:` references to bundled items at the tier they land in. */
function retarget(text: string, ids: Set<string>, tier: 'user' | 'project'): string {
  return text.replace(
    /\b(user|project):((?:prompts\/)?)([a-z0-9][a-z0-9._-]*)/g,
    (whole, _tier: string, prefix: string, id: string) =>
      ids.has(id) ? `${tier}:${prefix}${id}` : whole,
  );
}

/** What importing would write into `tier`, with the text each item replaces. */
export async function planImport(
  library: LoomLibrary,
  bundle: LoomBundle,
  tier: 'user' | 'project',
): Promise<ImportPlanItem[]> {
  const ids = new Set(bundle.items.map((i) => i.id));
  const out: ImportPlanItem[] = [];
  for (const item of bundle.items) {
    const text = retarget(item.text, ids, tier);
    let current: string | undefined;
    try {
      const existing = await library.read(item.kind, `${tier}:${item.id}`);
      current = existing.text;
    } catch {
      current = undefined;
    }
    out.push({
      ...item,
      text,
      ...(current !== undefined ? { current } : {}),
      same: current === text,
    });
  }
  return out;
}

/**
 * Write a bundle into `tier`. Profiles and prompts go first so the pipelines
 * validate against them; every item must validate or nothing is written.
 */
export async function applyImport(
  library: LoomLibrary,
  bundle: LoomBundle,
  tier: 'user' | 'project',
): Promise<LibraryItem[]> {
  const plan = await planImport(library, bundle, tier);
  // Check every item the way save will, so a bad one refuses the whole import
  // before any item is written.
  for (const item of plan) {
    if (!item.same) library.validateForSave(item.kind, tier, item.id, item.text);
  }
  const order: ItemKind[] = ['prompt', 'profile', 'pipeline'];
  const written: LibraryItem[] = [];
  for (const kind of order) {
    for (const item of plan) {
      if (item.kind !== kind || item.same) continue;
      written.push(await library.save(kind, tier, item.id, item.text));
    }
  }
  return written;
}

/** What the pipelines in a bundle can do, one line each, read from the bundle itself. */
export function describeBundle(library: LoomLibrary, bundle: LoomBundle): string[] {
  const tools = new Map<string, string>();
  for (const item of bundle.items) {
    if (item.kind !== 'profile') continue;
    const { profile } = normalizeProfile(parseDocument(item.text, item.id), item.id);
    tools.set(item.id, profile?.tools?.join(', ') ?? "the user's default tool set");
  }
  const out: string[] = [];
  for (const item of bundle.items) {
    if (item.kind !== 'pipeline') continue;
    const { pipeline } = library.parsePipelineText(item.text, item.id);
    for (const trigger of pipeline.triggers) {
      if (trigger.kind !== 'manual')
        out.push(`${item.id}: declares a ${trigger.kind} trigger (fires only once armed)`);
    }
    for (const [id, node] of Object.entries(pipeline.nodes)) {
      const where = `${item.id}.${id}`;
      switch (node.type) {
        case 'agent':
        case 'llm': {
          const ref = literal(node.profile);
          const own = ref ? tools.get(parseRef(ref).id) : undefined;
          out.push(
            `${where}: ${node.type} step with profile ${node.profile ?? '(default)'}${own ? ` (tools ${own})` : ''}`,
          );
          break;
        }
        case 'check':
          out.push(`${where}: runs shell command: ${node.run}`);
          break;
        case 'http':
          out.push(`${where}: ${node.method ?? 'GET'} requests to ${node.allowHosts.join(', ')}`);
          break;
        case 'script':
          out.push(`${where}: script calling tools ${(node.tools ?? []).join(', ') || '(none)'}`);
          break;
        case 'kanban':
          out.push(`${where}: kanban ${node.op}`);
          break;
        default:
          break;
      }
    }
  }
  return out;
}
