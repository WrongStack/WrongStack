import * as path from 'node:path';
import { LoomError } from '../errors.js';
import { hasTemplate } from '../expr/template.js';
import { contentHash, readTextOrNull, updateFileExclusive, writeFileAtomic } from '../fs-util.js';
import type { NodeDef } from '../types.js';
import type { ItemKind, LibraryItem, LoomLibrary } from './library.js';

/**
 * Project-tier library items come from the repository, so they are untrusted
 * (design §9): a project pipeline, profile or prompt runs only after the user
 * approved that exact content. Approvals are stored in the user's own state,
 * keyed by project and pinned to the item's content hash; any edit needs a new
 * approval.
 */

interface TrustFile {
  version: 1;
  projects: Record<string, Record<string, { hash: string; approvedAt: string }>>;
}

function projectKey(projectRoot: string): string {
  const resolved = path.resolve(projectRoot);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function itemKey(kind: ItemKind, id: string): string {
  return `${kind}:${id}`;
}

export class TrustStore {
  constructor(
    private readonly file: string,
    private readonly projectRoot: string,
  ) {}

  private async read(): Promise<TrustFile> {
    const text = await readTextOrNull(this.file);
    if (!text) return { version: 1, projects: {} };
    try {
      const parsed = JSON.parse(text) as TrustFile;
      return parsed && typeof parsed.projects === 'object' ? parsed : { version: 1, projects: {} };
    } catch {
      throw new LoomError('parse', `Trust store ${this.file} is not valid JSON; fix or remove it`);
    }
  }

  async isTrusted(item: LibraryItem): Promise<boolean> {
    if (item.ref.tier !== 'project') return true;
    const entry = (await this.read()).projects[projectKey(this.projectRoot)]?.[
      itemKey(item.kind, item.ref.id)
    ];
    return entry?.hash === item.hash;
  }

  approve(items: readonly LibraryItem[]): Promise<void> {
    return updateFileExclusive(this.file, () => this.approveNow(items));
  }

  private async approveNow(items: readonly LibraryItem[]): Promise<void> {
    const data = await this.read();
    const key = projectKey(this.projectRoot);
    const project = { ...(data.projects[key] ?? {}) };
    const approvedAt = new Date().toISOString();
    for (const item of items) {
      if (item.ref.tier !== 'project') continue;
      project[itemKey(item.kind, item.ref.id)] = { hash: item.hash, approvedAt };
    }
    data.projects[key] = project;
    await writeFileAtomic(this.file, `${JSON.stringify(data, null, 2)}\n`);
  }

  revoke(kind: ItemKind, id: string): Promise<boolean> {
    return updateFileExclusive(this.file, () => this.revokeNow(kind, id));
  }

  private async revokeNow(kind: ItemKind, id: string): Promise<boolean> {
    const data = await this.read();
    const project = data.projects[projectKey(this.projectRoot)];
    if (!project?.[itemKey(kind, id)]) return false;
    delete project[itemKey(kind, id)];
    await writeFileAtomic(this.file, `${JSON.stringify(data, null, 2)}\n`);
    return true;
  }

  async list(): Promise<{ kind: string; id: string; hash: string; approvedAt: string }[]> {
    const project = (await this.read()).projects[projectKey(this.projectRoot)] ?? {};
    return Object.entries(project).map(([key, entry]) => {
      const [kind = '', id = ''] = key.split(':');
      return { kind, id, ...entry };
    });
  }

  /** The library guard: refuse project items the user has not approved. */
  guard(): (item: LibraryItem) => Promise<void> {
    return async (item) => {
      if (await this.isTrusted(item)) return;
      throw new LoomError(
        'untrusted',
        `${item.kind} project:${item.ref.id} comes from the repository and is not approved (or changed since). Review it with: wstack loom trust ${item.kind === 'pipeline' ? '' : `--kind ${item.kind} `}project:${item.ref.id}`,
      );
    };
  }
}

export interface TrustReview {
  /** Project items this pipeline uses that can be known before it runs. */
  items: LibraryItem[];
  /** What running it can do, one line each. */
  capabilities: string[];
  /** References chosen at run time (templates); approve those items separately. */
  dynamic: string[];
  /** Pins an approval to this exact review: the items' hashes. */
  hash: string;
}

function literal(value: unknown): string | null {
  return typeof value === 'string' && value.trim() && !hasTemplate(value) ? value.trim() : null;
}

/** Collect the project-tier closure of a project pipeline and describe its reach. */
export async function reviewPipeline(
  library: LoomLibrary,
  item: LibraryItem,
): Promise<TrustReview> {
  const items = new Map<string, LibraryItem>();
  const capabilities: string[] = [];
  const dynamic: string[] = [];
  const seen = new Set<string>();

  const add = (found: LibraryItem): void => {
    if (found.ref.tier === 'project') items.set(`${found.kind}:${found.ref.id}`, found);
  };
  const resolve = async (kind: ItemKind, ref: string): Promise<LibraryItem | null> => {
    try {
      const found = await library.read(kind, ref, 'project');
      add(found);
      return found;
    } catch {
      capabilities.push(`missing ${kind} '${ref}' (the run would fail)`);
      return null;
    }
  };

  const visit = async (pipelineItem: LibraryItem): Promise<void> => {
    const key = `${pipelineItem.ref.tier}:${pipelineItem.ref.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    add(pipelineItem);
    const { pipeline } = library.parsePipelineText(pipelineItem.text, key);
    const label = pipeline.id;
    for (const trigger of pipeline.triggers) {
      if (trigger.kind !== 'manual')
        capabilities.push(`${label}: declares a ${trigger.kind} trigger (fires only once armed)`);
    }
    for (const [name, def] of Object.entries(pipeline.inputs)) {
      if (def.type === 'profile' && typeof def.default === 'string') {
        const profile = await resolve('profile', def.default);
        if (profile) await describeProfile(profile, `${label}.inputs.${name}`);
      }
    }
    for (const [id, node] of Object.entries(pipeline.nodes)) await visitNode(label, id, node);
  };

  const describeProfile = async (profileItem: LibraryItem, where: string): Promise<void> => {
    const { profile } = await library.loadProfile(
      `${profileItem.ref.tier}:${profileItem.ref.id}`,
      profileItem.ref.tier,
    );
    const tools = profile.tools ? profile.tools.join(', ') : "the user's default tool set";
    capabilities.push(
      `${where}: agent profile ${profileItem.ref.tier}:${profile.id} with tools ${tools}${profile.allowSubagents ? ', may spawn subagents' : ''}`,
    );
    if (profile.system) {
      const ref = literal(profile.system);
      if (ref?.includes('prompts/')) await resolve('prompt', ref);
    }
  };

  const visitNode = async (label: string, id: string, node: NodeDef): Promise<void> => {
    const where = `${label}.${id}`;
    switch (node.type) {
      case 'agent':
      case 'llm': {
        const ref = node.profile === undefined ? null : literal(node.profile);
        if (ref) {
          const profile = await resolve('profile', ref);
          if (profile) await describeProfile(profile, where);
        } else if (node.profile !== undefined) dynamic.push(`${where}.profile = ${node.profile}`);
        const prompt = literal(node.prompt);
        if (prompt?.includes('prompts/')) await resolve('prompt', prompt);
        if (node.type === 'llm') {
          const system = literal(node.system);
          if (system?.includes('prompts/')) await resolve('prompt', system);
          capabilities.push(`${where}: one model call without project tools`);
        }
        break;
      }
      case 'check':
        capabilities.push(`${where}: runs shell command: ${node.run}`);
        if (node.env?.length)
          capabilities.push(`${where}: reads environment variables: ${node.env.join(', ')}`);
        break;
      case 'http':
        capabilities.push(
          `${where}: ${node.method ?? 'GET'} requests to ${node.allowHosts.join(', ')}${node.allowPrivate ? ' (private addresses allowed)' : ''}`,
        );
        break;
      case 'script':
        capabilities.push(
          `${where}: script calling tools ${(node.tools ?? []).join(', ') || '(none)'}`,
        );
        break;
      case 'kanban':
        capabilities.push(`${where}: kanban ${node.op}`);
        break;
      case 'pipeline':
      case 'map': {
        const ref = literal(node.type === 'pipeline' ? node.ref : node.pipeline);
        if (!ref) {
          dynamic.push(
            `${where} child pipeline = ${node.type === 'pipeline' ? node.ref : node.pipeline}`,
          );
          break;
        }
        const child = await resolve('pipeline', ref);
        if (child) await visit(child);
        break;
      }
      default:
        break;
    }
  };

  await visit(item);
  const list = [...items.values()];
  const hash = contentHash(
    list
      .map((each) => `${each.kind}:${each.ref.id}:${each.hash}`)
      .sort()
      .join('\n'),
  );
  return { items: list, capabilities, dynamic, hash };
}
